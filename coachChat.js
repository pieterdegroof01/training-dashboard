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

const nutritionPhase = require('./nutritionPhase');
const { addDaysISO } = require('./planOverview');
const aiBlock = require('./aiBlock');
const coachData = require('./coachData');
const { sessionCompliance } = require('./public/js/compliance.js');
const { judgedTsb } = require('./engine');

const ACTIONS = ['verplaatsen', 'inkorten', 'intensiteit_verlagen', 'schrappen', 'beschikbaarheid',
  'vaste_sessie_overslaan', 'vaste_sessie_wijzigen', 'omgeving'];
// WB5: binnen of buiten per geplande fietssessie. Alleen bij sessies met
// een omgeving in het weekplan (de planner zet die waar het format verschilt).
const ENVIRONMENTS = ['binnen', 'buiten'];
const ENV_LABEL = { binnen: 'binnen op de trainer', buiten: 'buiten' };
// Vaste sessies v2: alleen deze twee acties mogen een (vast)-sessie raken.
const FIXED_ACTIONS = new Set(['vaste_sessie_overslaan', 'vaste_sessie_wijzigen']);
const FIXED_ZONES = ['Z1', 'Z2', 'Z3', 'Z4', 'Z5'];
const FIXED_MAX_MIN = 360;
// Dag en tijd van een vaste sessie (vaste_sessie_wijzigen). Dagnamen zoals de
// atleet ze zegt; planner.normalizeFixedSession zet ze om.
const FIXED_DAYS_NL = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const NO_TIME = 'geen';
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
    'weekplan. Sessies met (gedaan) kun je niet wijzigen. Een sessie met (vast) is een terugkerende afspraak van de ' +
    'atleet (bijvoorbeeld een clubrit): die raak je alleen met vaste_sessie_overslaan (alleen die ene dag) of ' +
    'vaste_sessie_wijzigen (voortaan elke week anders: dag, tijd, zone en/of duur). Geef nooit TSS of watt op, en een ' +
    'zone, dag of tijd alleen bij vaste_sessie_wijzigen en alleen als de atleet die zelf noemde.',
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
            duur_min: { type: 'integer', description: 'Bij inkorten: nieuwe duur in minuten, korter dan nu. Bij beschikbaarheid: beschikbare minuten op die dag (0 = geen tijd). Bij vaste_sessie_wijzigen: nieuwe vaste duur.' },
            zone: { type: 'string', enum: FIXED_ZONES, description: 'Alleen bij vaste_sessie_wijzigen van een fiets- of loopsessie: nieuwe gemiddelde zone, zoals de atleet die noemde.' },
            dag: { type: 'string', enum: FIXED_DAYS_NL, description: 'Alleen bij vaste_sessie_wijzigen: nieuwe vaste weekdag, zoals de atleet die noemde.' },
            tijd: { type: 'string', description: 'Alleen bij vaste_sessie_wijzigen: nieuwe vaste begintijd HH:MM (24 uur), of "geen" om de vaste tijd weg te halen.' },
            intensiteit: { type: 'string', enum: INTENSITIES, description: 'Alleen bij intensiteit_verlagen: herstel (Z1) of duur (Z2).' },
            omgeving: { type: 'string', enum: ENVIRONMENTS, description: 'Alleen bij omgeving: binnen (op de trainer) of buiten, zoals de atleet het noemt. Kan alleen bij een sessie met (buiten) of (binnen) in het weekplan.' },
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

// Uitgevoerde sessies kan een voorstel niet wijzigen; vaste sessies (M4b) alleen
// met de twee vaste-sessieacties. Toepassen (coachApply.checkProposal) toetst hetzelfde.
const isDoneSession = s => !!s && (s.completionScore !== undefined || !!s.matchedActivityId || !!s.missed || !!s.unplanned);
const lockLabel = s => (isDoneSession(s) ? ' (gedaan)' : s?.source === 'fixed' ? ' (vast)' : ENVIRONMENTS.includes(s?.omgeving) ? ' (' + s.omgeving + ')' : '');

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

// Gepland tegenover gedaan (coach-gaten 3): de sessies van maandag t/m gisteren
// met de status uit compliance.js (zelfde banden als de Week-tab). "gemist"
// alleen als de server dat na de matchgrens heeft gezet; anders "niet
// gekoppeld". Vandaag en later staan in planForPrompt.
const COMPLIANCE_NL = { ok: 'op plan', warn: 'afwijking', bad: 'ver naast plan' };
function planVsDone(weekPlan, todayISO) {
  const dow = (new Date(todayISO + 'T12:00:00Z').getUTCDay() + 6) % 7;
  const monday = addDaysISO(todayISO, -dow);
  const rows = [];
  for (const [d, ss] of Object.entries(weekPlan || {}).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!DATE_RE.test(d) || d < monday || d >= todayISO) continue;
    for (const s of ss || []) {
      if (!s || s.type === 'rest') continue;
      const c = sessionCompliance(s);
      const plan = Number(s.targetTSS || s.tss) || null;
      const actual = Number(s.actualTSS) || null;
      const status = s.unplanned ? 'extra, niet gepland' : s.missed ? 'gemist'
        : c.tone === 'plan' ? 'niet gekoppeld aan een activiteit' : COMPLIANCE_NL[c.tone] || c.tone;
      rows.push({
        datum: d, dag: dayLabel(d), sessie: sessionLabel(s), status,
        ...(plan && !s.unplanned ? { plan_tss: plan } : {}),
        ...(actual && !s.missed ? { gedaan_tss: Math.round(actual) } : {}),
        ...(c.ratio != null ? { afwijking_pct: Math.round((c.ratio - 1) * 100) } : {}),
      });
    }
  }
  return rows;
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
    if (isDoneSession(s)) return reject('sessie is al uitgevoerd of afgesloten');
    if (FIXED_ACTIONS.has(actie) && !(s.source === 'fixed' && s.fixedId)) return reject(actie + ' kan alleen bij een vaste sessie');
    if (!FIXED_ACTIONS.has(actie) && s.source === 'fixed') return reject('vaste sessie; gebruik vaste_sessie_overslaan of vaste_sessie_wijzigen');
    const base = { id: 'w' + (changes.length + 1), actie, datum: w.datum, sessie: idx, momentopname: snapshot(s), van: sessionLabel(s), reden };
    if (FIXED_ACTIONS.has(actie)) base.fixedId = s.fixedId;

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
    } else if (actie === 'omgeving') {
      if (!ENVIRONMENTS.includes(s.omgeving) || s.type !== 'cycling') return reject('voor deze sessie maakt binnen of buiten geen verschil');
      if (!ENVIRONMENTS.includes(w.omgeving)) return reject('omgeving moet binnen of buiten zijn');
      if (w.omgeving === s.omgeving) return reject('sessie staat al op ' + w.omgeving);
      changes.push({ ...base, omgeving: w.omgeving, naar: ENV_LABEL[w.omgeving] });
    } else if (actie === 'vaste_sessie_overslaan') {
      changes.push({ ...base, naar: 'deze week overgeslagen' });
    } else if (actie === 'vaste_sessie_wijzigen') {
      const out = {};
      if (w.zone !== undefined) {
        if (!ENDURANCE.has(s.type)) return reject('een zone kan alleen bij een vaste fiets- of loopsessie');
        if (!FIXED_ZONES.includes(w.zone)) return reject('zone moet Z1 tot Z5 zijn');
        out.zone = w.zone;
      }
      if (w.duur_min !== undefined) {
        const min = Number(w.duur_min);
        if (!Number.isInteger(min) || min < MIN_SESSION_MIN || min > FIXED_MAX_MIN) return reject('vaste duur moet tussen ' + MIN_SESSION_MIN + ' en ' + FIXED_MAX_MIN + ' min liggen');
        out.duur_min = min;
      }
      if (w.dag !== undefined) {
        const dag = String(w.dag).trim().toLowerCase();
        if (!FIXED_DAYS_NL.includes(dag)) return reject('dag moet maandag tot en met zondag zijn');
        out.dag = dag;
      }
      if (w.tijd !== undefined) {
        const tijd = String(w.tijd).trim().toLowerCase();
        if (tijd !== NO_TIME && !TIME_RE.test(tijd)) return reject('tijd moet HH:MM zijn (24 uur) of "geen"');
        out.tijd = tijd;
      }
      if (!Object.keys(out).length) return reject('geef een nieuwe dag, tijd, zone of duur voor de vaste sessie');
      const when = out.dag ? 'op ' + out.dag : 'elke week';
      const time = out.tijd === NO_TIME ? 'zonder vaste tijd' : out.tijd ? 'om ' + out.tijd : null;
      const parts = [time, out.zone, out.duur_min ? out.duur_min + ' min' : null].filter(Boolean).join(' · ');
      changes.push({ ...base, ...out, naar: 'voortaan ' + when + (parts ? ' ' + parts : '') });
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
  const tsb = judgedTsb(state?.enduranceMetrics) ?? NaN; // geen vraag over lage vorm bij te weinig historie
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

// Tooltrace van één coachbeurt om te bewaren: de tool-rondes (assistant met
// tool_use, user met tool_result) zonder thinking-blokken. Die horen bij de
// systeemprompt van toen; de prompt verandert per beurt (engine-cijfers, datum),
// dus terugspelen in een latere beurt zou de history-check van het model breken.
function traceForStorage(trace) {
  const out = [];
  for (const m of trace || []) {
    if (!m || !Array.isArray(m.content)) continue;
    const content = m.content.map(b => {
      if (b?.type === 'text' && b.text) return { type: 'text', text: b.text };
      if (b?.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input || {} };
      if (b?.type === 'tool_result') return { type: 'tool_result', tool_use_id: b.tool_use_id, content: b.content, ...(b.is_error ? { is_error: true } : {}) };
      return null;
    }).filter(Boolean);
    if (content.length) out.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content });
  }
  // Een trace moet eindigen op tool_results die bij de tool_use ervoor horen.
  while (out.length && out[out.length - 1].role !== 'user') out.pop();
  return out.length ? out : null;
}

const TRACE_TURNS = 6;   // van de laatste 6 coachantwoorden gaan de toolrondes mee
const asBlocks = c => (typeof c === 'string' ? [{ type: 'text', text: c }] : c);
const isToolResultMsg = m => m.role === 'user' && Array.isArray(m.content) && m.content[0]?.type === 'tool_result';

// Gesprek uit de database naar Anthropic-berichten: alternerend, beginnend bij user.
// Voorstelkaarten gaan als korte tekst mee, zodat de coach weet wat er al is
// voorgesteld en wat de atleet ermee deed. Bij recente coachantwoorden gaan de
// bewaarde tool-rondes (tool_trace) mee vóór de tekst, zodat de coach in een
// volgende beurt ziet waar zijn getallen vandaan kwamen en niets opnieuw ophaalt.
function historyToMessages(rows, maxTurns = 20) {
  const list = (rows || []).slice(-maxTurns);
  const assistantIdx = list.map((r, i) => (r.role === 'assistant' ? i : -1)).filter(i => i >= 0);
  const withTrace = new Set(assistantIdx.slice(-TRACE_TURNS));
  const msgs = [];
  const push = (role, content) => {
    const last = msgs[msgs.length - 1];
    if (last && last.role === role) {
      if (typeof last.content === 'string' && typeof content === 'string') last.content += '\n\n' + content;
      else last.content = [...asBlocks(last.content), ...asBlocks(content)];
    } else msgs.push({ role, content });
  };
  list.forEach((r, i) => {
    const role = r.role === 'assistant' ? 'assistant' : 'user';
    let text = String(r.content || '').trim();
    if (role === 'assistant' && r.proposal) {
      const p = r.proposal;
      const st = { open: 'nog niet beslist', toegepast: 'toegepast', afgewezen: 'afgewezen door de atleet', teruggedraaid: 'toegepast en daarna ongedaan gemaakt' }[p.status] || p.status;
      text += (text ? '\n' : '') + '[Voorstel (' + st + '): ' + p.samenvatting + ' — ' +
        p.wijzigingen.map(w => w.actie + ' ' + w.datum + (w.van ? ' ' + w.van : '') + ' → ' + w.naar).join('; ') + ']';
    }
    if (role === 'assistant') {
      const note = coachData.historyNote(r);
      if (note) text += (text ? '\n' : '') + note;
    }
    if (role === 'user' && r.quote?.text) text = quoteForPrompt(r.quote) + '\n' + text;
    if (role === 'user' && r.activity_label) text = '[Over: ' + r.activity_label + ']\n' + text;
    if (role === 'assistant' && withTrace.has(i) && Array.isArray(r.tool_trace)) {
      for (const m of r.tool_trace) if (m && Array.isArray(m.content) && m.content.length) push(m.role === 'assistant' ? 'assistant' : 'user', m.content.map(b => ({ ...b })));
    }
    if (text) push(role, text);
  });
  // Begin bij een gewone vraag: geen losse coachtekst en geen tool_result zonder tool_use.
  while (msgs.length && (msgs[0].role !== 'user' || isToolResultMsg(msgs[0]))) msgs.shift();
  return msgs;
}

// Cijfercontrole op een chatantwoord, met de check van de AI-blokken
// (aiBlock.verifyText): elk getal, tussen [[ ]] of los, moet voorkomen in een
// van de bronnen (systeemprompt met engine-context, het gesprek met
// toolresultaten, het schemavoorstel). Een zin met een onbekend getal valt weg.
// Valt er niets weg, dan blijft de tekst ongewijzigd (met alinea's).
function verifyChatReply(text, sources) {
  const allowed = new Set();
  for (const src of sources || []) aiBlock.collectNumbers(src, allowed);
  const v = aiBlock.verifyText(text, allowed, new Set(), { checkBare: true });
  return v.dropped.length ? { text: v.text, dropped: v.dropped } : { text: String(text || '').trim(), dropped: [] };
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

// Hoe de coach praat. Lopende tekst met het waarom, omdat het model regels met
// een reden beter toepast dan een lijst verboden. De voorbeelden tonen toon en
// lengte; hun getallen tellen niet mee in de cijfercontrole (server haalt
// CHAT_EXAMPLES uit de bronnen).
const CHAT_EXAMPLES = `VOORBEELDEN VAN TOON EN LENGTE (verzonnen getallen, neem ze nooit over)

Atleet: Hoe gaat mijn bench eigenlijk?
Coach: Netjes, je zit nu op [[80 kg × 8]] tegen [[77,5 kg × 8]] twee weken terug. Blijft die laatste set onder RPE negen, dan mag er volgende keer een kleine stap bij.
Atleet: ok
Coach: Top. Log je de RPE van die laatste set er weer bij? Dan zie ik of die stap er echt in zit.

Atleet: Ik ben echt kapot vandaag
Coach: Dat zie ik terug, je vorm staat op [[TSB -22]] en je had twee korte nachten. Zal ik de intervallen van vanavond omzetten naar een rustige duurrit?
Atleet: ja doe maar
Coach: (stelt de wijziging voor met de tool) Staat klaar, tik op Toepassen als het goed is.

Atleet: Waarom moet ik zoveel rustig fietsen?
Coach: Omdat je aerobe basis vooral groeit van veel rustig volume, en dat zit je krachttraining nauwelijks in de weg. Harde ritten kosten veel herstel, en dat merk je bij je squats. Twee echt harde prikkels per week is genoeg.`;

// phase: nutritionPhase.nutritionPhase(settings), null = niet ingesteld (dan geen fase noemen).
// athlete: beschrijving uit athleteProfile.describeAthlete (MU4), zonder lidwoord.
function chatGuide(name, phase = null, athlete = 'atleet die nog weinig trainingsdata heeft') {
  return `Je bent de vaste personal trainer van ${name || 'de atleet'}, een ${athlete}${nutritionPhase.phaseClause(phase)}. Jullie appen met elkaar. Schrijf zoals een goede trainer appt: in je-vorm, warm en direct, in gewone Nederlandse zinnen. Geen kopjes, opsommingen, markdown, emoji of gedachtestreepjes, want dat leest als een rapport en niet als een gesprek.

Houd het kort, meestal twee tot vier zinnen. De atleet leest dit tussendoor, en een lang antwoord verstopt het ene punt dat ertoe doet. Begin met je antwoord of oordeel en geef daarna in één zin het waarom. Meer uitleg alleen als de atleet erom vraagt.

Het is een gesprek, geen rapport. Reageert de atleet kort (ok, ja, goed idee, voelde zwaar), reageer dan ook kort en precies daarop: bevestig, stel de ene vervolgvraag die ertoe doet, of zeg wat de volgende stap is. Herhaal niets wat je eerder in dit gesprek al zei, ook geen getallen of sets: de atleet heeft het net gelezen. Noem bij een krachtvraag alleen de set die je punt draagt, niet alle sets.

Je kent de data hieronder en je kunt meer ophalen met haal_krachtoefening, haal_activiteiten, haal_slaap, haal_voeding, haal_sessie_inhoud (blokken, wattdoelen, workout en uitvoering van een geplande sessie), haal_progressie (niveaus per energiesysteem en uitvoeringslog) haal_canon (de trainingscanon per sectie), haal_gewicht (metingen en weekgemiddelden), haal_krachtvolume (werksets per spiergroep per week), haal_e1rm_trend en haal_hrv_rusthartslag. HRV en rusthartslag zijn ruwe Garmin-waarden die niet in de readiness zitten: noem ze als wat Garmin meet, trek er geen eigen herstelconclusie of norm uit. Gebruik die tools stil: zeg nooit dat je iets opzoekt, ophaalt, bekijkt of niet direct kon zien, en verontschuldig je niet voor een eerder antwoord. Wat je in eerdere beurten ophaalde staat in het gesprek; haal het niet opnieuw op. Vraag de atleet alleen naar wat niet gemeten wordt: gevoel, pijn, tijd, plannen. Mis je zoiets en verandert het je antwoord, stel dan één gerichte vraag in plaats van te gokken.

Getallen komen alleen uit de context hieronder, uit een toolresultaat of uit wat de atleet zelf zei, want een atleet haakt af zodra een coach een getal verzint. Reken of schat niets zelf: geen TSS, watt, zones, CTL, gemiddelden, e1RM, tonnage of trends. Zet elk getal tussen [[ en ]], bijvoorbeeld [[TSB -14]] of [[100 kg × 8 @ RPE 8]]. De server controleert elk getal en schrapt een zin met een getal dat nergens vandaan komt. Schrijf daarom tellingen, dagen en datums in woorden (drie sets, dinsdag, overmorgen) en gebruik geen duizendtalpunt. Noem alleen de getallen die je punt dragen, meestal één of twee. Staat iets niet in de data, zeg dat eerlijk. Een RPE van null betekent dat die niet gelogd is.

Noemt de atleet een meting van zichzelf als feit (wat hij nu weegt, hoe lang hij sliep, wat hij at), leg die dan meteen vast met ${coachData.DATA_TOOL.name} en zeg kort dat het genoteerd is; hij ziet een bon met Ongedaan maken. Leg niets vast wat hij van plan is, schat of twijfelt, en vraag bij voeding naar het eetmoment als dat niet duidelijk is. Kent PeakForm het product niet, vraag hem het één keer toe te voegen in Voeding. Wil hij een instelling of doel anders (FTP, LTHR, drempeltempo, max hartslag, streefgewicht, hoofddoel, termijn), stel dat dan voor met ${coachData.SETTINGS_TOOL.name}; hij beslist met Toepassen. Neem daarbij alleen een waarde over die hij noemde of die in de context staat, want drempels rekent de engine en die schat jij niet.

Meldt de atleet pijn of een blessure, neem dat serieus: vraag waar en hoe erg, en verwijs bij scherpe of aanhoudende pijn naar een fysiotherapeut of arts.

Raakt de vraag het schema (minder tijd, moe, ziek, pijn, een sessie zwaarder of lichter), stel dan een concrete wijziging voor met de tool ${PROPOSAL_TOOL.name} en zeg in één zin wat je voorstelt. De atleet beslist zelf met Toepassen of Niet doen, dus doe niet alsof iets al is aangepast. Kies alleen uit verplaatsen, inkorten, intensiteit_verlagen, schrappen, beschikbaarheid en omgeving, en verwijs naar sessies met datum en het nummer tussen [ ] uit het weekplan. Een sessie met (vast) is een vaste afspraak, zoals een clubrit: sla die één week over met vaste_sessie_overslaan, of verander hem voor elke week met vaste_sessie_wijzigen (dag, tijd, zone of duur, alleen zoals de atleet het noemt). Een harde fietssessie met (buiten) of (binnen) kan de atleet binnen op de trainer of buiten doen: wil hij dat anders (regen, donker, geen tijd om naar buiten te gaan), stel dan omgeving voor; de planner kiest er zelf een passend format bij. In herstel- en taperweken en rond een doel verlaagt de planner de vaste rit zelf al. Plan niets zwaarders dan het fietsplafond na een beendag en zet kracht vóór duur op dezelfde dag.

ATL, CTL en TSB gaan alleen over duurtraining; kracht beoordeel je apart. Begint een bericht met [Citaat uit ...], dan reageert de atleet op die tekst uit de app: ga in op wat hij erover vraagt en neem getallen uit het citaat over zoals ze er staan.

${CHAT_EXAMPLES}`;
}

// ── Gesprekken (M6h) ────────────────────────────────────────────────────────
// Titel van een gesprek: het eerste bericht van de atleet, ingekort op een
// woordgrens. Geen extra AI-aanroep.
const TITLE_MAX = 60;
function conversationTitle(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (s.length <= TITLE_MAX) return s;
  const cut = s.slice(0, TITLE_MAX - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp >= 30 ? cut.slice(0, sp) : cut).replace(/[\s,.;:!?-]+$/, '') + '…';
}

// Maandag 00:00 in de tijdzone van de server: dezelfde weekgrens waarmee de
// Coach-tab vóór M6h het gesprek per week toonde.
function weekStartOf(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

// Berichten zonder gesprek → één groep per gebruiker per week, met grenzen
// [from, to) voor de UPDATE, titel uit het eerste atletenbericht en eerste en
// laatste tijdstip. Volgorde: oudste week eerst.
function groupLegacyByWeek(rows) {
  const sorted = [...(rows || [])].sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || Number(a.id) - Number(b.id));
  const groups = new Map();
  for (const r of sorted) {
    const from = weekStartOf(r.created_at);
    const key = r.user_id + '|' + from.getTime();
    let g = groups.get(key);
    if (!g) {
      const to = new Date(from);
      to.setDate(to.getDate() + 7);
      g = { user_id: Number(r.user_id), from, to, title: null, started_at: new Date(r.created_at), last_active_at: null, count: 0 };
      groups.set(key, g);
    }
    if (!g.title && r.role === 'user') g.title = conversationTitle(r.content);
    g.last_active_at = new Date(r.created_at);
    g.count++;
  }
  return [...groups.values()];
}

module.exports = {
  ACTIONS, INTENSITIES, HORIZON_DAYS, PROPOSAL_TOOL,
  sessionLabel, snapshot, planForPrompt, planVsDone, validateProposal, buildStarters, activityTopic,
  historyToMessages, parseChatResponse, normalizeQuote, quoteForPrompt,
  traceForStorage, verifyChatReply, chatGuide, CHAT_EXAMPLES, TRACE_TURNS,
  conversationTitle, weekStartOf, groupLegacyByWeek,
};
