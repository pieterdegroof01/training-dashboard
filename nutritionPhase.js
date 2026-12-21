'use strict';
// Voedingsfase (coach-gaten punt 1). Puur, geen I/O.
//
// settings.nutritionPhase      'cut' | 'onderhoud' | 'opbouw'
// settings.nutritionPhaseSince YYYY-MM-DD
// Zonder waarde is de fase onbekend: nergens wordt een cut aangenomen. De
// prompts van coachchat en weekrapport lezen de fase hier, de canon-sectie
// "Macrodoelen bij concurrent training" is de bron van de eiwitregels.

const PHASES = Object.freeze(['cut', 'onderhoud', 'opbouw']);
const LABEL = Object.freeze({ cut: 'cut', onderhoud: 'onderhoud', opbouw: 'opbouw' });
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parsePhase(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return PHASES.includes(s) ? s : null;
}

function parseSince(v) {
  const s = String(v ?? '').trim();
  if (!DATE_RE.test(s)) return null;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s ? s : null;
}

// { fase, sinds, wekenSinds } of null als er geen fase is ingesteld.
function nutritionPhase(settings, todayISO) {
  const fase = parsePhase(settings?.nutritionPhase);
  if (!fase) return null;
  const sinds = parseSince(settings?.nutritionPhaseSince);
  const wekenSinds = sinds && todayISO && sinds <= todayISO
    ? Math.floor((Date.parse(todayISO) - Date.parse(sinds)) / (7 * 864e5))
    : null;
  return { fase, sinds, wekenSinds };
}

const isCut = p => p?.fase === 'cut';

// Bijzin voor de rolomschrijving van chatcoach en rapport.
function phaseClause(p) {
  if (!p) return '';
  if (p.fase === 'cut') return ' en nu in een cut zit';
  if (p.fase === 'onderhoud') return ' en nu op onderhoud eet';
  return ' en nu in een opbouwfase zit';
}

// Eén regel voor het wetenschappelijk kader. Helms alleen tijdens een cut.
function phaseKader(p) {
  const base = 'Eiwitdoel van de engine is 2,0 g/kg lichaamsgewicht; boven 1,6 g/kg vond Morton (2018) geen meetbare extra winst in vetvrije massa.';
  if (isCut(p)) {
    return 'Voedingsfase cut: bij een energietekort 1,6–2,4 g eiwit per kg lichaamsgewicht (Hector & Phillips 2018) en 2,3–3,1 g per kg vetvrije massa voor krachtsporters (Helms 2014); toets het afvaltempo aan het doel van de atleet. ' + base;
  }
  if (p) {
    return `Voedingsfase ${LABEL[p.fase]}: geen energietekort, dus geen cut-eiwitrange en geen afvaltempo toetsen. ` + base;
  }
  return 'Voedingsfase niet ingesteld: neem geen cut of tekort aan en toets geen afvaltempo. ' + base;
}

// Regel voor het engine-blok van de chat.
function phaseLine(p) {
  if (!p) return 'niet ingesteld (neem geen fase aan; vraag ernaar als het je antwoord verandert)';
  const since = p.sinds ? ` sinds ${p.sinds}${p.wekenSinds != null ? ` (${p.wekenSinds} ${p.wekenSinds === 1 ? 'week' : 'weken'})` : ''}` : '';
  return LABEL[p.fase] + since;
}

module.exports = { PHASES, LABEL, parsePhase, parseSince, nutritionPhase, isCut, phaseClause, phaseKader, phaseLine };
