'use strict';
// MU4: AI-gebruik per gebruiker. Elke Anthropic-aanroep schrijft tokens en
// kosten weg in ai_usage; een gebruiker met een maandlimiet krijgt geen AI meer
// zodra de kosten van de lopende maand (Europe/Amsterdam) de limiet bereiken.
// De eigenaar is altijd onbegrensd. Kosten in USD, want zo rekent Anthropic af.

// Prijzen in USD per miljoen tokens (Anthropic-prijslijst, december 2026).
// cacheWrite = schrijven naar de 5-minutencache (1,25 x input).
const PRICES_USD_PER_MTOK = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.10 },
  'claude-opus-5-5':   { input: 4, output: 20, cacheWrite: 5,   cacheRead: 0.20 },
  'claude-haiku-5-5':  { input: 0.10, output: 0.50, cacheWrite: 0.125, cacheRead: 0.01 },
};
const FALLBACK_MODEL = 'claude-sonnet-5-5';

// Limiet voor een niet-eigenaar zonder eigen waarde in users.ai_monthly_limit_usd.
function defaultLimitUsd() {
  const v = Number(process.env.AI_DEFAULT_MONTHLY_LIMIT_USD);
  return Number.isFinite(v) && v >= 0 ? v : 20;   // Pieter 2026-12-21: $20
}

const _warned = new Set();
function priceFor(model) {
  const p = PRICES_USD_PER_MTOK[model];
  if (p) return p;
  if (!_warned.has(model)) {
    _warned.add(model);
    console.warn(`aiUsage: geen prijs voor model ${model}, reken met ${FALLBACK_MODEL}. Voeg hem toe aan PRICES_USD_PER_MTOK.`);
  }
  return PRICES_USD_PER_MTOK[FALLBACK_MODEL];
}

function tokensFrom(usage) {
  const u = usage || {};
  return {
    input: Number(u.input_tokens) || 0,
    output: Number(u.output_tokens) || 0,
    cacheWrite: Number(u.cache_creation_input_tokens) || 0,
    cacheRead: Number(u.cache_read_input_tokens) || 0,
  };
}

function costUsd(model, usage) {
  const t = tokensFrom(usage);
  const p = priceFor(model);
  return (t.input * p.input + t.output * p.output + t.cacheWrite * p.cacheWrite + t.cacheRead * p.cacheRead) / 1e6;
}

// 'YYYY-MM' van de kalendermaand in Nederland.
function monthKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit' }).formatToParts(date);
  const y = parts.find(p => p.type === 'year').value;
  const m = parts.find(p => p.type === 'month').value;
  return `${y}-${m}`;
}

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS ai_usage (
    id                  BIGSERIAL PRIMARY KEY,
    user_id             BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    month               TEXT NOT NULL,
    purpose             TEXT NOT NULL,
    model               TEXT NOT NULL,
    input_tokens        INTEGER NOT NULL DEFAULT 0,
    output_tokens       INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens  INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens   INTEGER NOT NULL DEFAULT 0,
    cost_usd            NUMERIC(12,6) NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS ai_usage_user_month ON ai_usage (user_id, month);
  -- NULL = standaardlimiet (AI_DEFAULT_MONTHLY_LIMIT_USD), geldt niet voor de eigenaar.
  ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_monthly_limit_usd NUMERIC(10,2);
`;

const usd = v => '$' + Number(v).toFixed(2).replace('.', ',');

class AiBudgetError extends Error {
  constructor(spent, limit) {
    super(`Je AI-budget voor deze maand is op (${usd(spent)} van ${usd(limit)}). Vanaf de eerste van de volgende maand kan het weer.`);
    this.code = 'AI_BUDGET';
    this.status = 429;
    this.spentUsd = spent;
    this.limitUsd = limit;
  }
}

// limitUsd: null = onbegrensd.
function effectiveLimit({ isOwner, storedLimit }) {
  if (isOwner) return null;
  if (storedLimit === null || storedLimit === undefined) return defaultLimitUsd();
  const v = Number(storedLimit);
  return Number.isFinite(v) && v >= 0 ? v : defaultLimitUsd();
}

function createAiUsage({ query }) {
  async function record(userId, purpose, model, usage, date = new Date()) {
    const t = tokensFrom(usage);
    const cost = costUsd(model, usage);
    await query(
      `INSERT INTO ai_usage (user_id, month, purpose, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_usd)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [userId, monthKey(date), purpose, model, t.input, t.output, t.cacheWrite, t.cacheRead, cost]
    );
    return cost;
  }

  async function monthTotals(userId, month = monthKey()) {
    const { rows } = await query(
      `SELECT COUNT(*) AS calls, COALESCE(SUM(input_tokens + cache_write_tokens + cache_read_tokens), 0) AS input_tokens,
              COALESCE(SUM(output_tokens), 0) AS output_tokens, COALESCE(SUM(cost_usd), 0) AS cost_usd
         FROM ai_usage WHERE user_id = $1 AND month = $2`,
      [userId, month]
    );
    const r = rows[0] || {};
    return {
      calls: Number(r.calls) || 0,
      inputTokens: Number(r.input_tokens) || 0,
      outputTokens: Number(r.output_tokens) || 0,
      costUsd: Number(r.cost_usd) || 0,
    };
  }

  async function storedLimit(userId) {
    const { rows } = await query('SELECT ai_monthly_limit_usd FROM users WHERE id = $1', [userId]);
    const v = rows[0]?.ai_monthly_limit_usd;
    return v === null || v === undefined ? null : Number(v);
  }

  // Gooit AiBudgetError als de limiet van deze maand bereikt is.
  async function assertBudget(userId, { isOwner }) {
    if (isOwner) return;
    const limit = effectiveLimit({ isOwner, storedLimit: await storedLimit(userId) });
    if (limit === null) return;
    const { costUsd: spent } = await monthTotals(userId);
    if (spent >= limit) throw new AiBudgetError(spent, limit);
  }

  async function setLimit(userId, limitUsd) {
    await query('UPDATE users SET ai_monthly_limit_usd = $2 WHERE id = $1', [userId, limitUsd]);
  }

  // Overzicht van deze maand per gebruiker, voor Instellingen.
  // isOwnerFn: async userId => boolean.
  async function overview(users, isOwnerFn, month = monthKey()) {
    const out = [];
    for (const u of users) {
      const isOwner = await isOwnerFn(u.id);
      const totals = await monthTotals(u.id, month);
      const stored = await storedLimit(u.id);
      out.push({
        userId: Number(u.id), username: u.username, isOwner, month,
        ...totals,
        limitUsd: effectiveLimit({ isOwner, storedLimit: stored }),
        limitIsDefault: !isOwner && stored === null,
      });
    }
    return out;
  }

  return { record, monthTotals, assertBudget, setLimit, storedLimit, overview };
}

module.exports = {
  PRICES_USD_PER_MTOK, SCHEMA_SQL, AiBudgetError,
  costUsd, tokensFrom, monthKey, effectiveLimit, defaultLimitUsd, createAiUsage,
};
