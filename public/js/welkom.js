// Welkomstappen (onboarding) voor een nieuwe gebruiker, route /start (/welkom is de publieke landingspagina).
// Geen eigen serverlogica: elke stap schrijft via de bestaande API's
// (account-wachtwoord, /api/data settings + weight, koppelingen, goal-events).
// Voortgang staat in settings.onboarding; settings.onboardingDone sluit af en
// is wat GET /api/account als onboardingKlaar teruggeeft. De eigenaar ziet de
// stappen nooit vanzelf. Verplicht: wachtwoord en uren per week (de planner
// heeft een urenbudget nodig); de rest is overslaanbaar en later in
// Instellingen of op de Doelen-tab aan te vullen.
// Gebruikt uit app.js: api, S, today, _plEsc, parsePaceToSec, formatSecToPace,
// renderKoppelingen, showTab; uit goal-form.js: PFGoalForm.

const WL_STAPPEN = [
  { id: 'wachtwoord', label: 'Account', verplicht: true },
  { id: 'over', label: 'Over jou' },
  { id: 'koppelingen', label: 'Apps' },
  { id: 'drempels', label: 'Drempels' },
  { id: 'beschikbaarheid', label: 'Tijd', verplicht: true },
  { id: 'doel', label: 'Doel' },
  { id: 'klaar', label: 'Klaar' },
];
let _wlStap = 0;
let _wlDoelen = null; // goal-events, geladen bij openen

function _wlSettings() { return (S.data && S.data.settings) || {}; }
function _wlOnb() { return _wlSettings().onboarding || {}; }
function _wlEl(id) { return document.getElementById(id); }
function _wlIdx(id) { return Math.max(0, WL_STAPPEN.findIndex(s => s.id === id)); }

function _wlMelding(soort, tekst) {
  const m = _wlEl('wlMsg');
  if (!m) return;
  m.className = soort ? 'alert alert-' + soort : 'hidden';
  m.textContent = tekst || '';
}

// Schrijft alleen de gewijzigde sleutels: de server merget settings ondiep
// met wat er al staat, dus andere instellingen blijven ongemoeid.
async function _wlBewaar(patch, extra) {
  await api('/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: patch, ...(extra || {}) }) });
  S.data = S.data || {};
  S.data.settings = { ..._wlSettings(), ...patch };
  if (extra && extra.weight) S.data.weight = { ...(S.data.weight || {}), ...extra.weight };
}

async function welkomNodig() {
  if (location.pathname === '/start') return;
  try {
    const acc = await api('/api/account');
    S.account = { ...(S.account || {}), ...acc };
    if (acc.onboardingKlaar === false) showTab('welkom');
  } catch (e) { /* geen account-info: niet blokkeren */ }
}

async function openWelkom() {
  const gevraagd = new URLSearchParams(location.search).get('stap');
  _wlMelding(null);
  if (!S.data || !S.data.settings) {
    try { S.data = { ...(S.data || {}), ...(await api('/api/data')) }; } catch (e) { _wlMelding('error', 'Gegevens niet geladen: ' + e.message); }
  }
  try { _wlDoelen = (await api('/api/goal-events')).goalEvents || []; } catch (e) { _wlDoelen = []; }
  if (!S.account) { try { S.account = await api('/api/account'); } catch (e) {} }
  const onb = _wlOnb();
  _wlStap = gevraagd && WL_STAPPEN.some(s => s.id === gevraagd) ? _wlIdx(gevraagd)
    : _wlSettings().onboardingDone ? 0
    : onb.stap ? _wlIdx(onb.stap) : 0;
  _wlVulIn();
  renderKoppelingen();
  renderWelkom();
}

function _wlVulIn() {
  const s = _wlSettings();
  const zet = (id, v) => { const el = _wlEl(id); if (el && !el.value && v != null && v !== '') el.value = v; };
  zet('wlAge', s.age);
  zet('wlHeight', s.height);
  const w = (S.data && S.data.weight) || {};
  const laatste = Object.keys(w).sort().pop();
  if (laatste) zet('wlWeight', String(w[laatste]).replace('.', ','));
  zet('wlLthrRun', s.lthrRun);
  zet('wlLthr', s.lthr);
  zet('wlPace', s.thresholdPace ? formatSecToPace(s.thresholdPace) : '');
  zet('wlHrMax', s.hrMax);
  if (Number.isFinite(s.ftp) && s.ftp !== 280) zet('wlFtp', s.ftp);
  const wc = s.weekCapacity || {};
  zet('wlHours', wc.hours);
  zet('wlStrength', wc.strengthSessions);
  document.querySelectorAll('.wl-day').forEach(b => {
    const aan = (wc.preferredDays || []).includes(b.dataset.day);
    b.classList.toggle('active', aan);
    b.setAttribute('aria-pressed', aan ? 'true' : 'false');
  });
  wlDoelSport();
}

function _wlAKomend() {
  const t = today();
  return (_wlDoelen || []).find(e => e.priority === 'A' && e.date >= t) || null;
}

function _wlStatus() {
  const s = _wlSettings();
  const k = S.koppelingen || {};
  const drempels = [s.lthrRun, s.lthr, s.thresholdPace].filter(v => v != null && v !== '').length;
  return {
    wachtwoord: !!_wlOnb().wachtwoord,
    strava: !!(k.strava && k.strava.gekoppeld),
    hevy: !!(k.hevy && k.hevy.gekoppeld),
    kookboek: !!(k.kookboek && k.kookboek.gekoppeld),
    drempels,
    uren: Number(s.weekCapacity && s.weekCapacity.hours) || null,
    doel: _wlAKomend(),
  };
}

// Oordeelkop per stap: zwaar = wat nu, licht = waarom of wat het kost.
function _wlKop(id, st) {
  switch (id) {
    case 'wachtwoord': return st.wachtwoord
      ? ['Je account staat.', 'Nog vijf korte stappen; alleen je beschikbaarheid is verder verplicht.']
      : ['Eerst je eigen inlog.', 'Daarna vijf korte stappen. Alleen je beschikbaarheid is verder verplicht, de rest kan later.'];
    case 'over': return ['Even voorstellen.', 'Leeftijd, lengte en gewicht. Alles mag leeg blijven.'];
    case 'koppelingen': return st.strava
      ? ['Strava is gekoppeld.', 'Je trainingen komen vanzelf binnen. Hevy en het kookboek kun je nu of later toevoegen.']
      : ['Koppel Strava.', 'Daar komen je ritten en loopjes vandaan; zonder Strava heeft PeakForm niets om mee te rekenen.'];
    case 'drempels': return ['Ken je je drempels?', 'Niet erg als je ze niet weet: PeakForm stelt ze later voor uit je eigen trainingen.'];
    case 'beschikbaarheid': return ['Hoeveel tijd heb je per week?', 'De planner verdeelt je trainingen binnen dit budget.'];
    case 'doel': return st.doel
      ? ['Je doel staat.', _plEsc(st.doel.name || 'A-doel') + ' op ' + new Date(st.doel.date + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }) + '.']
      : ['Waar train je naartoe?', 'Een wedstrijd of tocht op een datum geeft je schema richting. Geen doel mag ook.'];
    default: {
      const open = _wlOpen(st);
      return open.length
        ? ['Klaar om te beginnen.', 'Nog open: ' + open.join(', ') + '. Dat kan altijd later.']
        : ['Klaar om te beginnen.', 'Alles staat. Je eerste trainingen verschijnen zodra Strava ze aanlevert.'];
    }
  }
}

function _wlOpen(st) {
  const open = [];
  if (!st.strava) open.push('Strava koppelen');
  if (st.drempels === 0) open.push('drempels');
  if (!st.doel) open.push('een doel');
  return open;
}

function renderWelkom() {
  if (!_wlEl('tab-welkom')) return;
  const st = _wlStatus();
  const stap = WL_STAPPEN[_wlStap];
  const tel = WL_STAPPEN.length - 1; // klaar telt niet als stap
  _wlEl('wlKicker').textContent = stap.id === 'klaar' ? 'Welkom bij PeakForm' : 'Welkom · stap ' + (_wlStap + 1) + ' van ' + tel;
  const [zwaar, licht] = _wlKop(stap.id, st);
  _wlEl('wlTitle').innerHTML = _plEsc(zwaar) + ' <span class="pf-verdict__light">' + licht + '</span>';

  const klaarVan = { wachtwoord: st.wachtwoord, koppelingen: st.strava, drempels: st.drempels > 0, beschikbaarheid: !!st.uren, doel: !!st.doel };
  _wlEl('wlSteps').innerHTML = WL_STAPPEN.slice(0, tel).map((s, i) =>
    '<li class="wl-step' + (i === _wlStap ? ' is-nu' : '') + (klaarVan[s.id] ? ' is-gedaan' : '') + '"' + (i === _wlStap ? ' aria-current="step"' : '') + '>' +
    '<button type="button" onclick="wlNaar(' + i + ')"' + (i > _wlStap && !_wlMagNaar(i) ? ' disabled' : '') + '><span class="wl-step-n">' + (i + 1) + '</span><span class="wl-step-l">' + s.label + '</span></button></li>'
  ).join('');

  document.querySelectorAll('.wl-stap').forEach(el => el.classList.toggle('hidden', el.dataset.stap !== stap.id));

  _wlEl('wlPwGedaan').classList.toggle('hidden', !st.wachtwoord);
  _wlEl('wlPwForm').classList.toggle('hidden', st.wachtwoord);
  const dg = _wlEl('wlDoelGedaan');
  dg.classList.toggle('hidden', !st.doel);
  if (st.doel) dg.textContent = 'Je A-doel staat al: ' + (st.doel.name || 'zonder naam') + '. Een tweede doel of de details pas je aan op de Doelen-tab.';
  _wlEl('wlDoelForm').classList.toggle('hidden', !!st.doel);
  if (stap.id === 'klaar') _wlEl('wlSamenvatting').innerHTML = _wlSamenvatting(st);

  _wlEl('wlTerug').classList.toggle('invisible', _wlStap === 0);
  _wlEl('wlOverslaan').classList.toggle('hidden', !!stap.verplicht || stap.id === 'klaar' || stap.id === 'koppelingen' && st.strava);
  const verder = _wlEl('wlVerder');
  verder.textContent = stap.id === 'klaar' ? 'Naar PeakForm' : stap.id === 'koppelingen' || stap.id === 'wachtwoord' ? 'Volgende' : 'Opslaan en verder';
  verder.disabled = stap.id === 'wachtwoord' && !st.wachtwoord;
  verder.classList.toggle('hidden', stap.id === 'wachtwoord' && !st.wachtwoord); // het formulier heeft zijn eigen Opslaan
}

// Vooruit springen via de stappenbalk kan tot en met de eerste open verplichte stap.
function _wlMagNaar(i) {
  const st = _wlStatus();
  for (let j = 0; j < i; j++) {
    const s = WL_STAPPEN[j];
    if (s.id === 'wachtwoord' && !st.wachtwoord) return false;
    if (s.id === 'beschikbaarheid' && !st.uren) return false;
  }
  return true;
}

function _wlSamenvatting(st) {
  const chip = (ok, ja, nee) => '<span class="pf-chip pf-chip--sm' + (ok ? ' pf-chip--ok' : '') + '">' + (ok ? ja : nee) + '</span>';
  const s = _wlSettings();
  const rij = (l, v) => '<div class="pl-row"><span>' + l + '</span><b>' + v + '</b></div>';
  const doel = st.doel ? _plEsc(st.doel.name || 'A-doel') + ' · ' + st.doel.date.split('-').reverse().join('-') : chip(false, '', 'geen');
  return rij('Gebruikersnaam', st.wachtwoord ? _plEsc((S.account && S.account.username) || '') : chip(false, '', 'open')) +
    rij('Wachtwoord', chip(st.wachtwoord, 'gewijzigd', 'open')) +
    rij('Strava', chip(st.strava, 'gekoppeld', 'niet gekoppeld')) +
    rij('Hevy', chip(st.hevy, 'gekoppeld', 'niet gekoppeld')) +
    rij('Kookboek', chip(st.kookboek, 'gekoppeld', 'niet gekoppeld')) +
    rij('Drempels', st.drempels ? st.drempels + ' van 3 ingevuld' : chip(false, '', 'later voorgesteld')) +
    rij('Trainingstijd', st.uren ? String(st.uren).replace('.', ',') + ' uur per week' + (s.weekCapacity.strengthSessions ? ', ' + s.weekCapacity.strengthSessions + '× kracht' : '') : chip(false, '', 'open')) +
    rij('Doel', doel);
}

function wlNaar(i) {
  if (i < 0 || i >= WL_STAPPEN.length || (i > _wlStap && !_wlMagNaar(i))) return;
  _wlStap = i;
  _wlMelding(null);
  renderWelkom();
  window.scrollTo(0, 0);
}

function wlGa(d) { wlNaar(_wlStap + d); }

async function _wlVolgende() {
  const volgende = Math.min(_wlStap + 1, WL_STAPPEN.length - 1);
  try { await _wlBewaar({ onboarding: { ..._wlOnb(), stap: WL_STAPPEN[volgende].id } }); } catch (e) { /* voortgang is gemak, geen blokkade */ }
  wlNaar(volgende);
}

async function wlOverslaan() { await _wlVolgende(); }

async function wlVerder() {
  const stap = WL_STAPPEN[_wlStap].id;
  const btn = _wlEl('wlVerder');
  btn.disabled = true;
  _wlMelding(null);
  try {
    const ok = await (WL_BEWAAR[stap] || (async () => true))();
    if (ok === false) return;
    if (stap === 'klaar') { location.href = '/'; return; }
    await _wlVolgende();
  } catch (e) {
    _wlMelding('error', 'Opslaan mislukt: ' + e.message);
  } finally {
    btn.disabled = false;
    renderWelkom();
  }
}

const _wlFout = t => { _wlMelding('error', t); return false; };
const _wlInt = id => { const v = _wlEl(id).value.trim(); return v === '' ? null : Number(v); };

const WL_BEWAAR = {
  async over() {
    const age = _wlInt('wlAge'), height = _wlInt('wlHeight');
    const wRaw = _wlEl('wlWeight').value.trim().replace(',', '.');
    const kg = wRaw === '' ? null : Number(wRaw);
    if (age != null && !(Number.isInteger(age) && age >= 12 && age <= 99)) return _wlFout('Leeftijd moet een heel getal tussen 12 en 99 zijn.');
    if (height != null && !(Number.isInteger(height) && height >= 120 && height <= 230)) return _wlFout('Lengte moet tussen 120 en 230 cm liggen.');
    if (kg != null && !(Number.isFinite(kg) && kg >= 30 && kg <= 250)) return _wlFout('Gewicht moet tussen 30 en 250 kg liggen.');
    const extra = kg != null ? { weight: { [today()]: Math.round(kg * 10) / 10 } } : null;
    await _wlBewaar({ age, height }, extra);
    return true;
  },
  // Zelfde grenzen als het drempelpaneel in Instellingen (saveStDrempels) en de
  // servercontrole in POST /api/data. Lege velden blijven leeg: geen terugval
  // naar 280 W, die hoort bij de eigenaar.
  async drempels() {
    const sec = parsePaceToSec(_wlEl('wlPace').value);
    if (Number.isNaN(sec)) return _wlFout('Ongeldig tempo. Gebruik mm:ss per kilometer, bijvoorbeeld 5:15.');
    if (sec !== null && (sec < 150 || sec > 600)) return _wlFout('Drempeltempo moet tussen 2:30 en 10:00 per kilometer liggen.');
    const lthrRun = _wlInt('wlLthrRun'), lthr = _wlInt('wlLthr'), hrMax = _wlInt('wlHrMax'), ftp = _wlInt('wlFtp');
    for (const [v, naam] of [[lthrRun, 'LTHR hardlopen'], [lthr, 'LTHR fiets']]) {
      if (v != null && !(Number.isInteger(v) && v >= 100 && v <= 220)) return _wlFout(naam + ' moet een heel getal tussen 100 en 220 bpm zijn.');
    }
    if (hrMax != null && !(Number.isInteger(hrMax) && hrMax >= 120 && hrMax <= 230)) return _wlFout('Max hartslag moet tussen 120 en 230 bpm liggen.');
    if (ftp != null && !(Number.isInteger(ftp) && ftp >= 50 && ftp <= 600)) return _wlFout('FTP moet tussen 50 en 600 W liggen.');
    const patch = { lthrRun, lthr, thresholdPace: sec, hrMax };
    if (ftp != null) patch.ftp = ftp;
    await _wlBewaar(patch);
    return true;
  },
  async beschikbaarheid() {
    const hours = Number(String(_wlEl('wlHours').value).replace(',', '.'));
    if (!_wlEl('wlHours').value.trim() || !Number.isFinite(hours) || hours < 1 || hours > 25) return _wlFout('Vul in hoeveel uur per week je kunt trainen, tussen 1 en 25.');
    const ss = _wlInt('wlStrength');
    if (ss != null && !(Number.isInteger(ss) && ss >= 0 && ss <= 7)) return _wlFout('Krachtsessies: een heel getal van 0 tot 7.');
    const preferredDays = Array.from(document.querySelectorAll('.wl-day.active')).map(b => b.dataset.day);
    await _wlBewaar({ weekCapacity: { ...(_wlSettings().weekCapacity || {}), hours: Math.round(hours * 2) / 2, strengthSessions: ss ?? 0, preferredDays } });
    return true;
  },
  async doel() {
    if (_wlStatus().doel) return true;
    const naam = _wlEl('wlEvName').value.trim(), datum = _wlEl('wlEvDate').value;
    if (!naam && !datum) return true; // niets ingevuld: zelfde als overslaan
    if (!datum) return _wlFout('Kies een datum voor je doel, of laat beide velden leeg.');
    if (datum < today()) return _wlFout('De datum ligt in het verleden.');
    const sport = _wlEl('wlEvSport').value;
    let f = { ...PFGoalForm.formFromGoal(null), name: naam, date: datum, priority: 'A', sport };
    const preset = _wlEl('wlEvPreset').value;
    if (preset) f = PFGoalForm.applyPreset(f, preset);
    const out = await PFGoalForm.submitGoal(api, null, PFGoalForm.buildGoalBody(f));
    if (!out.ok) return _wlFout(out.message || 'Doel opslaan mislukt.');
    if (out.list) _wlDoelen = out.list;
    else { try { _wlDoelen = (await api('/api/goal-events')).goalEvents || []; } catch (e) {} }
    return true;
  },
  async klaar() {
    await _wlBewaar({ onboardingDone: new Date().toISOString(), onboarding: { ..._wlOnb(), stap: 'klaar' } });
    if (S.account) S.account.onboardingKlaar = true;
    return true;
  },
};

// Stap 1: eigen gebruikersnaam en wachtwoord (besluit Pieter 2026-12-21).
// Eerst de naam (PUT gebruikersnaam zet een nieuw sessiecookie met de nieuwe
// naam), dan het wachtwoord, dat het huidige wachtwoord onder die naam toetst.
// Mislukt het wachtwoord na een geslaagde naamwijziging, dan staat de naam al;
// opnieuw opslaan slaat de naam dan over.
async function wlWachtwoord(ev) {
  ev.preventDefault();
  const naam = _wlEl('wlNaam').value.trim();
  const huidig = _wlEl('wlPwHuidig').value;
  const nieuw = _wlEl('wlPwNieuw').value;
  if (nieuw !== _wlEl('wlPwHerhaal').value) { _wlMelding('error', 'De twee nieuwe wachtwoorden verschillen.'); return false; }
  const btn = ev.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    if (naam && naam !== (S.account && S.account.username)) {
      const r = await api('/api/account/gebruikersnaam', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nieuw: naam, wachtwoord: huidig }) });
      S.account = { ...(S.account || {}), username: r.username };
      const st = _wlEl('stAccNaam'); if (st) st.textContent = r.username;
    }
    await api('/api/account/wachtwoord', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ huidig, nieuw }) });
    ev.target.reset();
    await _wlBewaar({ onboarding: { ..._wlOnb(), wachtwoord: new Date().toISOString(), naam: true, stap: 'over' } });
    _wlMelding('success', 'Opgeslagen. Log voortaan in als ' + ((S.account && S.account.username) || naam) + ' met je nieuwe wachtwoord.');
    _wlStap = _wlIdx('over');
    renderWelkom();
  } catch (e) { _wlMelding('error', e.message); }
  btn.disabled = false;
  return false;
}

function wlToggleDay(btn) {
  const aan = !btn.classList.contains('active');
  btn.classList.toggle('active', aan);
  btn.setAttribute('aria-pressed', aan ? 'true' : 'false');
}

function wlDoelSport() {
  const sel = _wlEl('wlEvPreset');
  if (!sel || !window.PFGoalForm) return;
  const sport = _wlEl('wlEvSport').value;
  sel.innerHTML = '<option value="">Anders</option>' + PFGoalForm.PRESETS[sport].map(p => '<option value="' + p.key + '">' + _plEsc(p.label) + '</option>').join('');
}

// Start: welkom.js laadt na app.js. Op /start openen we hier (showTab kon dat
// nog niet), elders kijken we of een nieuwe gebruiker hierheen moet.
if (!/^\/(activity|workout)\//.test(location.pathname)) {
  if (currentTab === 'welkom') openWelkom();
  else welkomNodig();
}
