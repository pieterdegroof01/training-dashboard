'use strict';
// Pure helpers voor het coachgesprek (M6b): POST /api/coach/chat.
// Geen I/O en geen eigen klok: datum, weekplan en staat komen van de aanroeper.
//
// Het contract voor schemavoorstellen ligt hier vast. De AI kiest via één tool
// (stel_schemawijziging_voor) uit een vaste set acties en verwijst naar een
// bestaande sessie op datum + index. Hij levert nooit TSS, zones of plafonds:
// die rekent de planner door bij Toepassen (M6c). validateProposal toetst elk
// voorstel tegen het weekplan, legt een momentopname van de sessie vast (zodat
// M6c kan zien of het plan intussen veranderd is) en maakt de kaarttekst
// deterministisch, dus zonder getallen van de AI behalve de gevraagde duur.

const { addDaysISO } = require('./planOverview');

const ACTIONS = ['verplaatsen', 'inkorten', 'intensiteit_verlagen', 'schrappen', 'beschikbaarheid'];
const INTENSITIES = ['herstel', 'duur'];
const HORIZON_DAYS = 13;           // vandaag t/m 13 dagen vooruit: deze en volgende week
const MAX_CHANGES = 4;
const MIN_SESSION_MIN = 15;
const MAX_AVAILABILITY_MIN = 600;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const PROPOSAL_TOOL = {
  name: 'stel_schemawijziging_voor',
  description:
    'Stel een wijziging van het trainingsschema voor. Gebruik dit alleen als de atleet om een aanpassing vraagt ' +
    'of als zijn staat er duidelijk om vraagt en hij daarmee instemt. De atleet ziet een kaart met Toepassen en ' +
    'Niet doen; er verandert niets zonder zijn klik. Verwijs naar sessies met datum en het index-nummer uit het ' +
    'weekplan. Sessies met (vast) of (gedaan) kun je niet wijzigen. Geef nooit TSS, watt of zones op: die rekent ' +
    'de planner zelf door.',
  input_schema: {
    type: 'object',
    properties: {
      samenvatting: { type: 'string', description: 'Eén korte zin: wat verandert er en waarom.' },
      wijzigingen: {
        type: 'array', minItems: 1, maxItems: MAX_CHANGES,
        items: {
          type: 'object',
          properties: {
            actie: { type: 'string', enum: ACTIONS },
            datum: { type: 'string', description: 'YYYY-MM-DD van de sessie (of van de dag bij beschikbaarheid).' },
            sessie: { type: 'integer', description: 'Index van de sessie op die datum in het weekplan. Niet bij beschikbaarheid.' },
            naar_datum: { type: 'string', description: 'Alleen bij verplaatsen: YYYY-MM-DD van de nieuwe dag.' },
            duur_min: { type: 'integer', description: 'Bij inkorten: nieuwe duur in minuten, korter dan nu. Bij beschikbaarheid: beschikbare minuten op die dag (0 = geen tijd).' },
            intensiteit: { type: 'string', enum: INTENSITIES, description: 'Alleen bij intensiteit_verlagen: herstel (Z1) of duur (Z2).' },
            reden: { type: 'string', description: 'Korte reden in woorden, zonder verzonnen getallen.' },
          },
          required: ['actie', 'datum', 'reden'],
        },
      },
    },
    required: ['samenvatting', 'wijzigingen'],
  },
};

const TYPE_LABEL = { cycling: 'Fiets', running: 'Loop', strength: 'Kracht', gym: 'Kracht', swimming: 'Zwem', rest: 'Rust' };
const ENDURANCE = new Set(['cycling', 'running']);
const DAY = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const dayLabel = iso => DAY[new Date(iso + 'T12:00:00Z').getUTCDay()];

function sessionLabel(s) {
  if (!s) return '';
  const name = s.title || [TYPE_LABEL[s.type] || s.type, s.split].filter(Boolean).join(' ');
  return [name, Number(s.duration) > 0 ? Math.round(Number(s.duration)) + ' min' : null].filter(Boolean).join(' · ');
}

function snapshot(s) {
  return {
    type: s.type || null, split: s.split || null, title: s.title || null,
    duration: Number.isFinite(Number(s.duration)) ? Number(s.duration) : null,
    targetTSS: Number.isFinite(Number(s.targetTSS)) ? Number(s.targetTSS) : null,
  };
}

// Vaste sessies (M4b) en uitgevoerde sessies kan een voorstel niet wijzigen;
// Toepassen (coachApply.checkProposal) weigert ze ook.
const isLocked = s => !!s && (s.source === 'fixed' || s.completionScore !== undefined || !!s.matchedActivityId || !!s.missed || !!s.unplanned);
const lockLabel = s => (s?.source === 'fixed' ? ' (vast)' : isLocked(s) ? ' (gedaan)' : '');

// Het weekplan zoals de AI het ziet: per datum genummerde sessies, alleen in de horizon.
function planForPrompt(weekPlan, todayISO) {
  const end = addDaysISO(todayISO, HORIZON_DAYS);
  return Object.entries(weekPlan || {})
    .filter(([d]) => DATE_RE.test(d) && d >= todayISO && d <= end)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([d, ss]) => `${d} (${dayLabel(d)}): ` + ((ss || []).length
      ? ss.map((s, i) => `[${i}] ${sessionLabel(s)}${s.targetTSS ? ' · plan-TSS ' + s.targetTSS : ''}${lockLabel(s)}`).join(' | ')
      : 'rust'))
    .join('\n');
}

// Toetst het tool-voorstel van de AI. Retourneert { proposal, rejected }.
// proposal is null als er geen enkele geldige wijziging overblijft.
function validateProposal(input, { weekPlan, todayISO }) {
  const rejected = [];
  const end = addDaysISO(todayISO, HORIZON_DAYS);
  const inWindow = d => typeof d === 'string' && DATE_RE.test(d) && d >= todayISO && d <= end;
  const list = Array.isArray(input?.wijzigingen) ? input.wijzigingen : [];
  const changes = [];
  const used = new Set();

  list.forEach((w, n) => {
    const reject = why => rejected.push({ index: n, actie: w?.actie || null, reden: why });
    const actie = w?.actie;
    if (n >= MAX_CHANGES) return reject('meer dan ' + MAX_CHANGES + ' wijzigingen in één voorstel');
    if (!ACTIONS.includes(actie)) return reject('onbekende actie');
    if (!inWindow(w.datum)) return reject('datum ligt niet tussen vandaag en ' + end);
    const reden = String(w.reden || '').trim().slice(0, 200);

    if (actie === 'beschikbaarheid') {
      const min = Number(w.duur_min);
      if (!Number.isInteger(min) || min < 0 || min > MAX_AVAILABILITY_MIN) return reject('beschikbare minuten ontbreken of vallen buiten 0 tot ' + MAX_AVAILABILITY_MIN);
      changes.push({
        id: 'w' + (changes.length + 1), actie, datum: w.datum, minuten: min, reden,
        van: null, naar: min === 0 ? 'Geen tijd om te trainen' : min + ' min beschikbaar',
      });
      return;
    }

    const day = (weekPlan || {})[w.datum] || [];
    const idx = Number(w.sessie);
    if (!Number.isInteger(idx) || idx < 0 || idx >= day.length) return reject('geen sessie met dat nummer op ' + w.datum);
    const key = w.datum + '#' + idx;
    if (used.has(key)) return reject('sessie staat al in dit voorstel');
    const s = day[idx];
    if (isLocked(s)) return reject(s.source === 'fixed' ? 'vaste sessie; die wijzigt de atleet onder Planning' : 'sessie is al uitgevoerd of afgesloten');
    const base = { id: 'w' + (changes.length + 1), actie, datum: w.datum, sessie: idx, momentopname: snapshot(s), van: sessionLabel(s), reden };

    if (actie === 'verplaatsen') {
      if (!inWindow(w.naar_datum)) return reject('nieuwe datum ligt niet tussen vandaag en ' + end);
      if (w.naar_datum === w.datum) return reject('nieuwe datum is dezelfde dag');
      changes.push({ ...base, naar_datum: w.naar_datum, naar: 'naar ' + dayLabel(w.naar_datum) + ' ' + w.naar_datum.slice(8, 10).replace(/^0/, '') });
    } else if (actie === 'inkorten') {
      const min = Number(w.duur_min), cur = Number(s.duration);
      if (!Number.isInteger(min) || min < MIN_SESSION_MIN) return reject('nieuwe duur ontbreekt of is korter dan ' + MIN_SESSION_MIN + ' min');
      if (Number.isFinite(cur) && cur > 0 && min >= cur) return reject('nieuwe duur is niet korter dan de huidige');
      changes.push({ ...base, duur_min: min, naar: min + ' min' });
    } else if (actie === 'intensiteit_verlagen') {
      if (!ENDURANCE.has(s.type)) return reject('intensiteit verlagen kan alleen bij een fiets- of loopsessie');
      if (!INTENSITIES.includes(w.intensiteit)) return reject('doelintensiteit ontbreekt (herstel of duur)');
      changes.push({ ...base, intensiteit: w.intensiteit, naar: w.intensiteit === 'herstel' ? 'herstel (Z1)' : 'duur (Z2)' });
    } else if (actie === 'schrappen') {
      changes.push({ ...base, naar: 'geschrapt' });
    }
    used.add(key);
  });

  if (!changes.length) return { proposal: null, rejected };
  return {
    proposal: {
      samenvatting: String(input.samenvatting || '').trim().slice(0, 240) || 'Voorstel voor je schema',
      wijzigingen: changes,
      status: 'open',
    },
    rejected,
  };
}

// Startvragen die uit de signalen van de engine volgen, niet uit de AI.
function buildStarters({ state, adjustments, activity, acwrStatus } = {}) {
  const out = [];
  if (activity) out.push(activity.noun === 'krachtsessie' ? 'Wat zegt deze sessie over mijn herstel?' : 'Wat valt je op aan deze ' + activity.noun + '?');
  const or = state?.overreaching?.level;
  const tsb = Number(state?.enduranceMetrics?.tsb);
  const opt = state?.personalModel?.optimalTSB;
  if (or && or !== 'none') out.push('Moet ik deze week gas terugnemen?');
  else if (Number.isFinite(tsb) && opt && tsb < opt.min) out.push('Waarom is mijn vorm zo laag?');
  if (acwrStatus === 'verhoogd' || acwrStatus === 'spike') out.push('Bouw ik te snel op?');
  const plateau = (state?.plateaus || [])[0];
  if (plateau?.exercise) out.push('Hoe kom ik van het plateau op ' + plateau.exercise + ' af?');
  if ((adjustments || []).length) out.push('Waarom past de engine mijn week aan?');
  out.push('Ik heb minder tijd deze week');
  out.push('Hoe staat mijn week ervoor?');
  return [...new Set(out)].slice(0, 3);
}

const ACT_NOUN = { Ride: 'rit', VirtualRide: 'rit', GravelRide: 'rit', MountainBikeRide: 'rit', EBikeRide: 'rit', Run: 'loop', TrailRun: 'loop', VirtualRun: 'loop', WeightTraining: 'krachtsessie', Swim: 'zwemsessie', Walk: 'wandeling', Hike: 'wandeling' };
const MON = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

// Het onderwerp-label voor de chip: "Rit · zo 13 dec · 2:14 u".
function activityTopic(a) {
  if (!a) return null;
  const iso = String(a.start_date_local || a.start_date || '').slice(0, 10);
  const d = new Date(iso + 'T12:00:00Z');
  const noun = ACT_NOUN[a.type] || 'activiteit';
  const sec = Number(a.moving_time) || 0;
  const dur = sec ? Math.floor(sec / 3600) + ':' + String(Math.round((sec % 3600) / 60)).padStart(2, '0') + ' u' : null;
  const date = DAY[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()];
  return {
    id: Number(a.id), noun, date: iso, name: a.name || null,
    label: [noun.charAt(0).toUpperCase() + noun.slice(1), date, dur].filter(Boolean).join(' · '),
  };
}

// Gesprek uit de database naar Anthropic-berichten: alternerend, beginnend bij user.
// Voorstelkaarten gaan als korte tekst mee, zodat de coach weet wat er al is
// voorgesteld en wat de atleet ermee deed.
function historyToMessages(rows, maxTurns = 20) {
  const msgs = [];
  for (const r of (rows || []).slice(-maxTurns)) {
    const role = r.role === 'assistant' ? 'assistant' : 'user';
    let text = String(r.content || '').trim();
    if (role === 'assistant' && r.proposal) {
      const p = r.proposal;
      const st = { open: 'nog niet beslist', toegepast: 'toegepast', afgewezen: 'afgewezen door de atleet', teruggedraaid: 'toegepast en daarna ongedaan gemaakt' }[p.status] || p.status;
      text += (text ? '\n' : '') + '[Voorstel (' + st + '): ' + p.samenvatting + ' — ' +
        p.wijzigingen.map(w => w.actie + ' ' + w.datum + (w.van ? ' ' + w.van : '') + ' → ' + w.naar).join('; ') + ']';
    }
    if (role === 'user' && r.quote?.text) text = quoteForPrompt(r.quote) + '\n' + text;
    if (role === 'user' && r.activity_label) text = '[Over: ' + r.activity_label + ']\n' + text;
    if (!text) continue;
    if (msgs.length && msgs[msgs.length - 1].role === role) msgs[msgs.length - 1].content += '\n\n' + text;
    else msgs.push({ role, content: text });
  }
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  return msgs;
}

// "Reageer op coach": geselecteerde paginatekst als { text, source }, of null.
const QUOTE_MAX = 1500;
function normalizeQuote(q) {
  if (!q || typeof q !== 'object') return null;
  const text = String(q.text || '').replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, QUOTE_MAX);
  if (text.length < 3) return null;
  const source = String(q.source || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'PeakForm';
  return { text, source };
}

// Het citaat als losse context in het bericht naar het model.
function quoteForPrompt(q) {
  return '[Citaat uit ' + q.source + ' waarop de atleet reageert]\n"' + q.text + '"';
}

// Antwoord van het model: tekst plus hoogstens één tool-aanroep.
function parseChatResponse(data) {
  const blocks = data?.content || [];
  const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('').trim();
  const tool = blocks.find(b => b.type === 'tool_use' && b.name === PROPOSAL_TOOL.name);
  return { text, toolInput: tool ? tool.input : null };
}

module.exports = {
  ACTIONS, INTENSITIES, HORIZON_DAYS, PROPOSAL_TOOL,
  sessionLabel, snapshot, planForPrompt, validateProposal, buildStarters, activityTopic,
  historyToMessages, parseChatResponse, normalizeQuote, quoteForPrompt,
};
