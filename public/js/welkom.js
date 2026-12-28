// Welkomstappen (onboarding) voor een nieuwe gebruiker, route /start (/welkom is de publieke landingspagina).
// Geen eigen serverlogica: elke stap schrijft via de bestaande API's
// (account-wachtwoord, /api/data settings + weight, koppelingen).
// Voortgang staat in settings.onboarding. Na de apps gaat het verder in de route
// "Maak je plan" (/plan, plan-maken.js); die zet settings.onboardingDone, wat
// GET /api/account als onboardingKlaar teruggeeft. De eigenaar ziet de stappen
// nooit vanzelf. Alleen het wachtwoord is verplicht.
// Gebruikt uit app.js: api, S, today, _plEsc, renderKoppelingen, showTab, mailMelding.

const WL_STAPPEN = [
  { id: 'wachtwoord', label: 'Account', verplicht: true },
  { id: 'over', label: 'Over jou' },
  { id: 'koppelingen', label: 'Apps' },
  { id: 'plan', label: 'Je plan' }, // eigen route /plan (plan-maken.js)
];
let _wlStap = 0;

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
  if (['/start', '/plan'].includes(location.pathname)) return;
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
  if (!S.account) { try { S.account = await api('/api/account'); } catch (e) {} }
  const onb = _wlOnb();
  _wlStap = gevraagd && WL_STAPPEN.some(s => s.id === gevraagd) ? _wlIdx(gevraagd)
    : _wlSettings().onboardingDone ? 0
    : onb.stap ? _wlIdx(onb.stap) : 0;
  // Wie de apps al gehad heeft, was bij zijn plan gebleven (ook oude stapnamen).
  if (!gevraagd && !_wlSettings().onboardingDone && onb.stap && !['wachtwoord', 'over', 'koppelingen'].includes(onb.stap)) { showTab('planmaken'); return; }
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
}

function _wlStatus() {
  const k = S.koppelingen || {};
  return {
    wachtwoord: !!_wlOnb().wachtwoord,
    strava: !!(k.strava && k.strava.gekoppeld),
    hevy: !!(k.hevy && k.hevy.gekoppeld),
    kookboek: !!(k.kookboek && k.kookboek.gekoppeld),
  };
}

// Oordeelkop per stap: zwaar = wat nu, licht = waarom of wat het kost.
function _wlKop(id, st) {
  switch (id) {
    case 'wachtwoord': return st.wachtwoord
      ? ['Je account staat.', 'Nog twee korte stappen, daarna maak je je plan.']
      : ['Eerst je eigen inlog.', 'Daarna twee korte stappen en je maakt je eerste plan.'];
    case 'over': return ['Even voorstellen.', 'Leeftijd, lengte en gewicht. Alles mag leeg blijven.'];
    default: return st.strava
      ? ['Strava is gekoppeld.', 'Je trainingen komen vanzelf binnen. Hevy en het kookboek kun je nu of later toevoegen.']
      : ['Koppel Strava.', 'Dan weet je plan wat je al doet. Zonder Strava vul je dat zelf in.'];
  }
}

function renderWelkom() {
  if (!_wlEl('tab-welkom')) return;
  const st = _wlStatus();
  const stap = WL_STAPPEN[_wlStap];
  _wlEl('wlKicker').textContent = 'Welkom · stap ' + (_wlStap + 1) + ' van ' + WL_STAPPEN.length;
  const [zwaar, licht] = _wlKop(stap.id, st);
  _wlEl('wlTitle').innerHTML = _plEsc(zwaar) + ' <span class="pf-verdict__light">' + licht + '</span>';

  const klaarVan = { wachtwoord: st.wachtwoord, koppelingen: st.strava };
  _wlEl('wlSteps').innerHTML = WL_STAPPEN.map((s, i) =>
    '<li class="wl-step' + (i === _wlStap ? ' is-nu' : '') + (klaarVan[s.id] ? ' is-gedaan' : '') + '"' + (i === _wlStap ? ' aria-current="step"' : '') + '>' +
    '<button type="button" onclick="wlNaar(' + i + ')"' + (i > _wlStap && !_wlMagNaar(i) ? ' disabled' : '') + '><span class="wl-step-n">' + (i + 1) + '</span><span class="wl-step-l">' + s.label + '</span></button></li>'
  ).join('');

  document.querySelectorAll('.wl-stap').forEach(el => el.classList.toggle('hidden', el.dataset.stap !== stap.id));

  _wlEl('wlPwGedaan').classList.toggle('hidden', !st.wachtwoord);
  _wlEl('wlPwForm').classList.toggle('hidden', st.wachtwoord);

  _wlEl('wlTerug').classList.toggle('invisible', _wlStap === 0);
  _wlEl('wlOverslaan').classList.toggle('hidden', !!stap.verplicht || stap.id === 'koppelingen');
  const verder = _wlEl('wlVerder');
  verder.textContent = stap.id === 'koppelingen' ? 'Maak mijn plan' : stap.id === 'wachtwoord' ? 'Volgende' : 'Opslaan en verder';
  verder.disabled = stap.id === 'wachtwoord' && !st.wachtwoord;
  verder.classList.toggle('hidden', stap.id === 'wachtwoord' && !st.wachtwoord); // het formulier heeft zijn eigen Opslaan
}

// Vooruit springen via de stappenbalk kan tot en met de eerste open verplichte stap.
function _wlMagNaar(i) {
  const st = _wlStatus();
  for (let j = 0; j < i; j++) {
    const s = WL_STAPPEN[j];
    if (s.id === 'wachtwoord' && !st.wachtwoord) return false;
  }
  return true;
}

function wlNaar(i) {
  if (i < 0 || i >= WL_STAPPEN.length || (i > _wlStap && !_wlMagNaar(i))) return;
  if (WL_STAPPEN[i].id === 'plan') { showTab('planmaken'); return; }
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
  const email = _wlEl('wlMail').value.trim();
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
    // Het adres is een extraatje: mislukt het, dan staan naam en wachtwoord toch al.
    let mail = ['success', ''];
    if (email) {
      try { mail = mailMelding(await api('/api/account/email', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, wachtwoord: nieuw }) })); }
      catch (e) { mail = ['error', 'Je e-mailadres is niet bewaard: ' + e.message + '. Voeg het later toe in Instellingen.']; }
    }
    ev.target.reset();
    await _wlBewaar({ onboarding: { ..._wlOnb(), wachtwoord: new Date().toISOString(), naam: true, stap: 'over' } });
    _wlMelding(mail[0], 'Opgeslagen. Log voortaan in als ' + ((S.account && S.account.username) || naam) + ' met je nieuwe wachtwoord. ' + mail[1]);
    _wlStap = _wlIdx('over');
    renderWelkom();
  } catch (e) { _wlMelding('error', e.message); }
  btn.disabled = false;
  return false;
}

// Start: welkom.js laadt na app.js. Op /start openen we hier (showTab kon dat
// nog niet), elders kijken we of een nieuwe gebruiker hierheen moet.
if (!/^\/(activity|workout)\//.test(location.pathname)) {
  if (currentTab === 'welkom') openWelkom();
  else welkomNodig();
}
