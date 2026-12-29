// ── State ─────────────────────────────────────────────────────────────────────
let S = {
  athlete: null, recentActs: [], hevyWorkouts: [],
  data: { goals:{}, patterns:[], nutrition:{}, weight:{}, weekPlan:{}, settings:{} },
  currentWeekOffset: 0,
  pendingSession: null, histSummary: null,
  insightLoaded: {},
  availabilitySlots: {},
  editingAiSession: null,
};

let _coachReturnContext = null;

const DAYS_NL = ['Maandag','Dinsdag','Woensdag','Donderdag','Vrijdag','Zaterdag','Zondag'];
const TYPES = ['Wielrennen (buiten)','Wielrennen (trainer)','Hardlopen','Krachttraining (Push)','Krachttraining (Pull)','Krachttraining (Legs)','Zwemmen','Overig'];

function today() { return new Date().toISOString().split('T')[0]; }
function fmtT(sec) { if(!sec) return '–'; const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60); return h>0?`${h}u${String(m).padStart(2,'0')}`:`${m}m`; }
function fmtD(iso,long=false) {
  if(!iso) return '';
  return new Date(iso).toLocaleDateString('nl-NL', long ? {weekday:'long',day:'numeric',month:'long'} : {weekday:'short',day:'numeric',month:'short'});
}

async function api(path, opts={}) {
  const r = await fetch(path, opts);
  if(!r.ok) { const e = await r.json().catch(()=>({error:r.statusText})); const err = new Error(e.error||r.statusText); err.body = e; err.status = r.status; throw err; }
  return r.json();
}

// ── Load ──────────────────────────────────────────────────────────────────────
async function syncAll() {
  const btns = document.querySelectorAll('[onclick="syncAll()"]');
  // Laadstaat binnen dezelfde maat: draaiend icoon, tekst blijft staan (.pf-sync-btn in style.css).
  btns.forEach(b => { b.classList.add('is-syncing'); b.setAttribute('aria-busy', 'true'); b.disabled = true; });
  const brandMark = document.querySelector('.pf-brand .pf-mark');
  if (brandMark && window.PFMark) PFMark.loop(brandMark);
  try {
    let linked = null;
    // Hevy en Strava eerst ophalen, daarna het plan koppelen aan wat gedaan is en pas de engine-staat rekenen (public/js/load-order.js).
    await PFLoadOrder.loadSources({
      others: [loadAthlete, loadUserData, loadHistSummary, loadLiterature, loadAvailabilitySlots],
      first: [loadHevy, loadRecentActs],
      state: async () => {
        try { linked = (await api('/api/weekplan/koppelen', { method: 'POST' })).weekPlan; }
        catch (e) { console.warn('Koppelen mislukt:', e.message); }
        return loadFullState();
      },
    });
    applyLinkedPlan(linked); // pas nu: loadUserData kan het oude plan nog hebben gezet
    loadBronnen(); // na de bronnen, zodat hun ophaling in de synclog staat
    renderGreeting();
    renderWeekGrid(); // re-render now that availabilitySlots is guaranteed loaded
    renderActivitiesTab();
    PFPlanDoel.load(); // na de sync kan het plan zijn bijgestuurd
  } finally {
    btns.forEach(b => { b.classList.remove('is-syncing'); b.removeAttribute('aria-busy'); b.disabled = false; });
    if (brandMark && window.PFMark) PFMark.stop(brandMark);
  }
}

// Het weekplan nadat de server gedane trainingen aan geplande sessies koppelde.
function applyLinkedPlan(weekPlan) {
  if (!weekPlan || !S.data) return;
  S.data.weekPlan = weekPlan;
  renderWeekGrid();
  if (S.fullState) vdRenderSession(S.fullState);
}

// Paginalading (LT4): alles uit de database en parallel, Strava- en Hevy-sync
// daarna op de achtergrond; bij nieuwe data ververst de pagina zich
// (public/js/load-order.js). De Sync-knop blijft syncAll: eerst ophalen, dan rekenen.
async function loadPage() {
  const { loaded } = PFLoadOrder.loadThenSync({
    loaders: [loadAthlete, loadUserData, loadHistSummary, loadLiterature, loadAvailabilitySlots,
      () => loadHevy({ sync: false }), () => loadRecentActs({ sync: false }), loadFullState, loadBronnen],
    sync: syncSourcesInBackground,
    onNew: refreshAfterSync,
  });
  await loaded;
  renderGreeting();
  renderWeekGrid();
  renderActivitiesTab();
}

// Haalt nieuwe Strava- en Hevy-data op zonder de pagina te blokkeren. De Sync-knop
// draait mee zolang dit loopt. Geeft het aantal nieuwe items terug.
async function syncSourcesInBackground() {
  const btns = document.querySelectorAll('[onclick="syncAll()"]');
  btns.forEach(b => { b.classList.add('is-syncing'); b.setAttribute('aria-busy', 'true'); b.disabled = true; });
  try {
    const r = await api('/api/bronnen/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    S.bronnen = { bronnen: r.bronnen, gebeurtenissen: r.gebeurtenissen, berekendOp: r.berekendOp };
    applyLinkedPlan(r.weekPlan);
    PFPlanDoel.load(); // de sync kan het plan hebben bijgestuurd
    renderBronnen();
    renderVdBron();
    return Object.values(r.resultaat || {}).reduce((n, v) => n + (v.ok ? (v.nieuw || 0) : 0), 0);
  } finally {
    btns.forEach(b => { b.classList.remove('is-syncing'); b.removeAttribute('aria-busy'); b.disabled = false; });
  }
}

// Na een achtergrondsync met nieuwe data: feed, Hevy, engine-staat en historie opnieuw
// uit de database (de servercache is door de schrijfactie al ongeldig).
async function refreshAfterSync() {
  await Promise.allSettled([loadRecentActs({ sync: false }), loadHevy({ sync: false }), loadFullState(), loadHistSummary()]);
  renderGreeting();
  renderWeekGrid();
  renderActivitiesTab();
}

async function loadAthlete() {
  try {
    const a = await api('/api/strava/athlete');
    S.athlete = a;
    document.getElementById('athName').textContent = `${a.firstname} ${a.lastname}`;
    document.getElementById('athSub').textContent = `${a.city||'Strava'} · ${a.country||''}`;
    document.getElementById('sideAvatar').textContent = (a.firstname?.[0] || '').toUpperCase();
    renderGreeting();
  } catch {
    // Tijdelijke fout (bv. Strava rate-limit tijdens sync): bestaande naam behouden.
    // Alleen tonen als er nog nooit een profiel is geladen.
    if (!S.athlete || !S.athlete.firstname) {
      if (!S.account) { try { S.account = await api('/api/account'); } catch {} }
      const naam = S.account?.username || 'PeakForm';
      document.getElementById('athName').textContent = naam;
      document.getElementById('athSub').textContent = 'Strava niet verbonden';
      document.getElementById('sideAvatar').textContent = naam[0].toUpperCase();
    }
  }
}

async function loadRecentActs({ sync = true } = {}) {
  try {
    S.recentActs = await api('/api/strava/activities' + (sync ? '' : '?sync=0'));
    renderRecentActs();
  } catch(e) {
    const el = document.getElementById('recentActs');
    if (el) el.innerHTML = '<div class="pl-empty">' + _plEsc(e.message) + '</div>';
  }
}

async function loadHevy({ sync = true } = {}) {
  try {
    S.hevyWorkouts = await api('/api/hevy/workouts' + (sync ? '' : '?sync=0'));
    _vd.hevyKlaar = true;
  } catch {
    const el = document.getElementById('hevyList'); if (el) el.innerHTML = '<div class="alert alert-info">Hevy niet verbonden</div>';
    _vd.hevyKlaar = true;
    if (S.fullState) vdRenderSession(S.fullState);
    return;
  }
  renderHevy();
  vdRenderRecent(); // Hevy kan na Strava binnenkomen: tegel Recent opnieuw opbouwen
  if (S.fullState) vdRenderSession(S.fullState); // krachtdag toont de vorige workout
  if (S.data) renderWeekGrid(); // ongeplande kracht in de dagcellen
  try { renderHevyProgression(); } catch(e) {
    const el = document.getElementById('hevyProgression'); if (el) el.innerHTML = '<div class="alert alert-info">Progressieanalyse niet beschikbaar.</div>';
  }
  if (typeof renderActivitiesTab === 'function') renderActivitiesTab();
}

// Doelen leest instellingen en beschikbaarheid uit S. Bij een directe link of refresh
// tekent die tab vóór deze twee binnen zijn; hij wacht daarom op de eerste laadronde.
let _userDataLoaded, _slotsLoaded, _fullStateLoaded;
const _fullStateReady = new Promise(r => { _fullStateLoaded = r; }); // Coach leest het vormoordeel hieruit
const _planInputsReady = Promise.all([new Promise(r => { _userDataLoaded = r; }), new Promise(r => { _slotsLoaded = r; })]);

async function loadUserData() {
  try {
    S.data = await api('/api/data');
    renderFixedSessions(); renderWeekGrid();
    // Fill forms
    const g = S.data.goals||{};
    document.getElementById('gPrimary').value = g.primary||'';
    document.getElementById('gMode').value = g.mode || 'auto';
    document.getElementById('gWeight').value = g.weightTarget||'';
    if (document.getElementById('gWeightDate')) document.getElementById('gWeightDate').value = g.weightTargetDate||'';
    document.getElementById('gTimeline').value = g.timeline||'';
    document.getElementById('gNotes').value = g.notes||'';
    const cfg = S.data.settings||{};
    window._admSettings = cfg;
    document.getElementById('sPwrStart').value = cfg.unreliablePowerStart||'2020-01-01';
    document.getElementById('sPwrEnd').value = cfg.unreliablePowerEnd||'2020-12-31';
    document.getElementById('sFtp').value = cfg.ftp||'';
    if (document.getElementById('setting-lthr')) document.getElementById('setting-lthr').value = cfg.lthr ?? '';
    if (document.getElementById('setting-lthr-run')) document.getElementById('setting-lthr-run').value = cfg.lthrRun ?? '';
    if (document.getElementById('sThresholdPace')) document.getElementById('sThresholdPace').value = formatSecToPace(cfg.thresholdPace);
    const z = powerZonePct(cfg);
    ['sZ1','sZ2','sZ3','sZ4'].forEach((id, i) => { const el = document.getElementById(id); if (el) el.value = z[i]; });
    if (document.getElementById('sHrMax')) document.getElementById('sHrMax').value = cfg.hrMax||'';
    if (document.getElementById('sWeightLoss')) document.getElementById('sWeightLoss').value = cfg.targetWeightLossPerWeek||'';
    if (document.getElementById('gKcal')) document.getElementById('gKcal').value = cfg.targetKcalPerDay||'';
    if (document.getElementById('gPhase')) document.getElementById('gPhase').value = cfg.nutritionPhase||'';
    if (document.getElementById('gPhaseSince')) document.getElementById('gPhaseSince').value = cfg.nutritionPhaseSince||'';
    if (document.getElementById('sDefaultRPE')) document.getElementById('sDefaultRPE').value = cfg.defaultRPE||7.5;
    const al = cfg.alerts||{};
    if (document.getElementById('sTsbWarn')) document.getElementById('sTsbWarn').value = al.tsbWarn ?? -20;
    if (document.getElementById('sTsbCrit')) document.getElementById('sTsbCrit').value = al.tsbCrit ?? -30;
    if (document.getElementById('sAcwrWarn')) document.getElementById('sAcwrWarn').value = al.acwrWarn ?? 1.3;
    if (document.getElementById('sAcwrCrit')) document.getElementById('sAcwrCrit').value = al.acwrCrit ?? 1.5;
    if (document.getElementById('sMonoWarn')) document.getElementById('sMonoWarn').value = al.monotonyWarn ?? 2.0;
    if (S.data.weight?.[today()] && document.getElementById('qWeight')) document.getElementById('qWeight').value = S.data.weight[today()];
    // Meal times
    const mt = cfg.mealTimes || {};
    const setMt = (id, val) => { const el = document.getElementById(id); if (el && val) el.value = val; };
    setMt('mtWdBreakfast', mt.weekdayBreakfast);
    setMt('mtWdSnack',     mt.weekdaySnack);
    setMt('mtWdLunch',     mt.weekdayLunch);
    setMt('mtWdDinner',    mt.weekdayDinner);
    setMt('mtWdBedtime',   mt.weekdayBedtime);
    setMt('mtWeBreakfast', mt.weekendBreakfast);
    setMt('mtWeSnack',     mt.weekendSnack);
    setMt('mtWeLunch',     mt.weekendLunch);
    setMt('mtWeDinner',    mt.weekendDinner);
    setMt('mtWeBedtime',   mt.weekendBedtime);
    renderMealTimes();
  } catch(e) { console.error('[loadUserData]', e); }
  finally { _userDataLoaded(); }
}

async function loadHistSummary() {
  try {
    const h = await api('/api/strava/history-summary');
    S.histSummary = h;
    updateSyncBanner(h);
    renderHistSummary(h);
  } catch {}
}

async function syncFullHistory() {
  const btn = document.getElementById('btnSyncAll');
  btn.textContent = 'Bezig...'; btn.disabled = true;
  document.getElementById('syncInfo').textContent = 'Alle activiteiten ophalen, even geduld...';
  try {
    const r = await api('/api/strava/sync-all', { method: 'POST' });
    document.getElementById('syncInfo').textContent = `${r.total} activiteiten gesynchroniseerd, ${r.new} nieuw`;
    await loadHistSummary();
  } catch(e) {
    document.getElementById('syncInfo').textContent = 'Sync mislukt: ' + e.message;
  }
  btn.textContent = 'Sync alle activiteiten'; btn.disabled = false;
}

function updateSyncBanner(h) {
  if (h.total > 0) {
    S.lastSync = h.lastSync || null;
    const d = h.lastSync ? new Date(h.lastSync).toLocaleDateString('nl-NL') : '–';
    document.getElementById('syncInfo').textContent = `${h.total} activiteiten gesynchroniseerd · Laatste sync: ${d}`;
    document.getElementById('btnSyncAll').textContent = 'Sync nieuw';
  }
}

async function loadFullState() {
  try {
    const s = await api('/api/state/full');
    S.fullState = s;

    // Kalibratie
    if (s.calibration) renderCalibrationInfo(s.calibration);
    if (currentTab === 'instellingen') renderInstellingenTab();

    // Vandaag-tab (M1)
    renderVandaag();
    if (currentTab === 'voortgang' && S._chartsLoaded) { vgRenderHead(); switchTrendSeg(VG.seg); }
  } catch(e) {
    console.warn('loadFullState failed', e);
  } finally { _fullStateLoaded(); }
}

function _todayISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}

// Lucide bike-icoon (stroke 1.9, currentColor) + varianten voor run/strength/rest
function _sessionIconSvg(type) {
  const a = 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
  if (type === 'Run' || type === 'Running' || type === 'TrailRun')
    return '<svg viewBox="0 0 24 24"><circle cx="13" cy="4" r="1" '+a+'/><path '+a+' d="M4 17l5-1 1.5-3.5L7 11l-1 3M10 12.5l3 1.5 1 5M13.5 14l3.5-1 1-3"/></svg>';
  if (type === 'WeightTraining' || type === 'Gym')
    return '<svg viewBox="0 0 24 24"><path '+a+' d="M14.4 14.4 9.6 9.6M18.657 21.485l1.414-1.414M3.929 3.929 2.515 5.343M6.343 6.343 4.93 7.757l2.828 2.829M17.657 13.657l-2.828-2.829M21.485 18.657l-1.414 1.414"/></svg>';
  if (type === 'Rest' || type === 'rust')
    return '<svg viewBox="0 0 24 24"><path '+a+' d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/></svg>';
  // Lucide "bike" (default cycling)
  return '<svg viewBox="0 0 24 24"><circle cx="18.5" cy="17.5" r="3.5" '+a+'/><circle cx="5.5" cy="17.5" r="3.5" '+a+'/><circle cx="15" cy="5" r="1" '+a+'/><path '+a+' d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>';
}

function _phaseLabel(p) {
  return { base:'Basis', build:'Opbouw', peak:'Piek', taper:'Taper', race_week:'Raceweek' }[p] || (p || '–');
}

// ── Vandaag-tab (M1) ──────────────────────────────────────────────────────────
// Elk cijfer komt uit de engine (/api/state/full, /api/state/load-series) of uit
// het weekplan; de frontend telt alleen op en tekent. Elk cijfer staat op één
// plek: readiness in de kop, de onderdelen in de ring, belasting in de tegels.
const VD_PARTS = [['tsb', 'Vorm', 28, 'tsb'], ['sleep', 'Slaap', 20, null], ['acwr', 'ACWR', 16, 'acwr'], ['monotony', 'Monotonie', 12, 'mono'],
  ['loadSlope', 'Opbouw', 8, 'load_slope'], ['nutrition', 'Voeding', 8, null], ['strengthFatigue', 'Kracht', 8, null]];
const VD_SUGG = {
  'recovery ride': 'herstelrit van hooguit 60 minuten',
  'reduce volume to MEV': 'volume terug naar MEV',
  'recovery ride <45min Z1': 'herstelrit onder 45 minuten in Z1',
  'skip or move to next week': 'overslaan of naar volgende week',
};
const VD_PSQI = [
  ['Slecht', 'meerdere keren wakker, meer dan 45 minuten om in slaap te vallen, vermoeid wakker'],
  ['Matig', 'een of twee keer wakker, 30 tot 45 minuten inslapen, niet uitgerust'],
  ['Normaal', 'een keer kort wakker, 15 tot 30 minuten inslapen, redelijk uitgerust'],
  ['Goed', 'nauwelijks wakker, binnen 15 minuten in slaap, uitgerust wakker'],
  ['Uitstekend', 'ononderbroken geslapen, binnen 10 minuten in slaap, fris wakker'],
];
const VD_WD = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const _vd = { series: null, obs: null, quality: 0, opener: null };

const vdNl = (v, dec = 0) => (v == null || !Number.isFinite(Number(v))) ? '–'
  : Number(v).toLocaleString('nl-NL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const vdSigned = v => v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + vdNl(Math.abs(v));
const vdIsEndurance = ses => ses && (ses.type === 'cycling' || ses.type === 'running');
const vdIsStrength = ses => ses && (ses.type === 'gym' || ses.type === 'strength' || !!ses.split);
const vdSesTSS = ses => Number(ses.targetTSS ?? ses.tss) || 0;
const vdSesDur = ses => Number(ses.duration ?? ses.duur_min) || 0;
const vdDayLbl = iso => { const d = new Date(iso + 'T12:00:00'); return VD_WD[d.getDay()] + ' ' + d.getDate() + ' ' + PL_MON[d.getMonth()]; };

// Naam van een training op elk scherm: session-name.js. sesNameHtml is al ge-escaped.
const sesName = ses => PFSessionName.name(ses);
const sesNameHtml = ses => PFSessionName.glue(_plEsc(sesName(ses)));
const vdSesLower = ses => PFSessionName.glue(_plEsc(PFSessionName.lower(sesName(ses))));
function vdSesKind(ses) { return vdIsStrength(ses) ? 'kracht' : ses.type === 'running' ? 'loop' : 'fiets'; }

function renderVandaag() {
  const s = S.fullState;
  if (!s || !document.getElementById('vdTitle')) return;
  vdRenderHead(s);
  vdRenderSession(s);
  vdRenderSleep(s);
  vdRenderReady(s);
  vdRenderStrength(s);
  vdRenderGoal(s);
  vdRenderRecent();
  api('/api/state/load-series?days=56').then(d => { _vd.series = d; vdRenderLoadParts(); })
    .catch(e => { console.warn('[vandaag] load-series', e); _vd.series = null; vdRenderLoadParts(); });
}

// Nog niets gelogd: de readiness-score rekent dan met standaardwaarden en zegt niets.
function vdNoHistory(s) {
  const m = s.enduranceMetrics || {}, d = s.strengthMetrics?.daysSinceLastSession;
  return !m.ctl && !m.atl && (d == null || d >= 999);
}

// Leesteken na een uitlegterm hoort bij de term: anders begint de volgende regel met een komma.
function pfGlueTerm(html) {
  return html.replace(/\(?<button type="button" class="pf-term"(?:(?!<\/button>).)*<\/button>[).,:]*/g, '<span class="pf-nb">$&</span>');
}

function vdRenderHead(s) {
  const t = _todayISO();
  const d = new Date(t + 'T12:00:00');
  document.getElementById('vdDate').textContent = 'Vandaag · ' + vdDayLbl(t) + ' ' + d.getFullYear();
  const { s: ses, i: at } = PFTijd.inOrder((S.data?.weekPlan || {})[t])[0] || {};
  // Oordeelkop (G2): één zin, zwaar het oordeel, licht de toelichting. Alles
  // deterministisch uit readiness, overreaching en adaptivePlan van de engine.
  const r = s.readiness || {};
  const ovl = (s.overreaching || {}).level;
  const adj = ((s.adaptivePlan || {})[t] || [])[at];
  const heavy = ovl === 'severe' || ovl === 'moderate' ? 'Je lichaam vraagt om herstel.'
    : ({ uitgerust: 'Je bent uitgerust.', goed: 'Herstel ligt op schema.', matig: 'Herstel loopt wat achter.',
         vermoeid: 'Je bent vermoeid.', overbelast: 'Je bent overbelast.' })[r.interpretation] || 'Vandaag.';
  let light = PFTip.term('readiness', 'Readiness', r.total, r.interpretation) + ' is ' + _plEsc(r.interpretation || 'nog niet berekend');
  if (!ses) light += ' en er staat geen sessie gepland.';
  else if (adj && adj.suggestion) light += '. De engine adviseert voor je ' + vdSesLower(ses) + ': <span title="' + _plEsc(adj.reason || '') + '">' + _plEsc(VD_SUGG[adj.suggestion] || adj.suggestion) + '</span>.';
  else light += ' en je ' + vdSesLower(ses) + ' gaat ongewijzigd door.';
  if (vdNoHistory(s)) {
    document.getElementById('vdTitle').innerHTML = 'Nog geen trainingen. <span class="pf-verdict__light">Koppel Strava of Hevy, dan verschijnt hier na de eerste sync je oordeel van de dag.</span>';
    document.getElementById('vdChips').innerHTML = '<button type="button" class="pf-btn-soft pf-btn-soft--primary" onclick="showTab(\'instellingen\')">Koppelen in Instellingen</button>';
    return;
  }
  // Onder 28 dagen historie vult de engine vorm en ACWR neutraal in: "uitgerust" is dan
  // geen meting. Een lagere uitkomst (slaap, voeding) blijft wel gewoon staan.
  const pril = PFLoadVerdict.tooShort(s.enduranceMetrics) && ['uitgerust', 'goed'].includes(r.interpretation);
  if (pril) light = 'Na 28 dagen training kan PeakForm je vorm beoordelen.' + (ses ? ' Vandaag: ' + vdSesLower(ses) + '.' : ' Er staat vandaag geen sessie gepland.');
  document.getElementById('vdTitle').innerHTML = _plEsc(pril ? 'Je bent net begonnen.' : heavy) + ' <span class="pf-verdict__light">' + pfGlueTerm(light) + '</span>';

  // Chips alleen bij een waarschuwing
  const chips = [];
  const ov = s.overreaching || { level: 'none', flags: [] };
  const ovLbl = { severe: ['Zwaar overreached', 'bad'], moderate: ['Matig overreached', 'warn'], mild: ['Lichte overbelasting', 'warn'] }[ov.level];
  if (ovLbl) chips.push('<span class="pf-chip pf-chip--' + ovLbl[1] + '" title="' + _plEsc((ov.flags || []).join(', ')) + '"><i></i>' + ovLbl[0] + '</span>');
  const m = s.enduranceMetrics || {};
  const crit = s.alertThresholds?.acwrCrit ?? 1.5;
  const covered = ov.level !== 'none' && (ov.flags || []).some(f => f.toLowerCase().includes('acwr'));
  if (m.acwr > crit && !covered) chips.push('<span class="pf-chip pf-chip--bad"><i></i>ACWR boven ' + vdNl(crit, 1) + '</span>');
  (s.plateaus || []).slice(0, 2).forEach(p => chips.push('<span class="pf-chip pf-chip--warn" title="' + _plEsc(p.detail || '') + '"><i></i>Plateau · ' +
    _plEsc(p.exercise || (p.domain === 'cycling' ? 'fietsen' : p.domain === 'strength' ? 'kracht' : p.domain)) + '</span>'));
  document.getElementById('vdChips').innerHTML = chips.join('');
}

// Een blok herhaald: werkblok, dan herstelblok. Hoogte in % FTP uit de wattband
// van de planner; zonder watt (loop) de zone als trede.
function vdExpandBlocks(ses) {
  const out = [];
  (ses.blokken || []).forEach(b => {
    const reps = b.herhalingen > 1 ? b.herhalingen : 1;
    for (let i = 0; i < reps; i++) {
      out.push({ ...b, work: b.type === 'work' });
      if (b.herstelBlok) out.push({ ...b.herstelBlok, work: false });
    }
  });
  return out;
}
const VD_ZONE_PCT = { Z1: 50, Z2: 68, Z3: 83, Z4: 95, Z5: 112, Z6: 130 };

// Krachtdag: de sessie heeft geen blokken, dus tonen we per oefening de beste werkset van
// de vorige training van dezelfde split. Leeg zolang Hevy nog laadt.
function vdStrengthHtml(ses) {
  if (!_vd.hevyKlaar) return '';
  const prev = PFStrengthSession.previous(ses, S.hevyWorkouts, new Date(_todayISO() + 'T00:00:00').getTime());
  if (!prev) return '';
  if (!prev.exercises.length) return '<div class="pl-empty">Nog geen eerdere ' + prev.label + ' in Hevy. Daarna staat hier per oefening je beste werkset.</div>';
  const show = prev.exercises.slice(0, 6), rest = prev.exercises.length - show.length;
  return '<h3 class="vd-ses-sub">Beste werkset van je vorige ' + prev.label + (prev.via ? ' (' + _plEsc(prev.via) + ')' : '') + ', ' + vdDayLbl(prev.date) + '</h3><ul class="vd-ex">' +
    show.map(e => '<li><b>' + _plEsc(e.name) + '</b><span>' + e.sets + (e.sets === 1 ? ' werkset' : ' werksets') + '</span><strong>' + _plEsc(e.best) + '</strong></li>').join('') + '</ul>' +
    (rest > 0 ? '<p class="pl-note">En nog ' + rest + (rest === 1 ? ' oefening.' : ' oefeningen.') + '</p>' : '');
}

// Knop die het paneel voor de begintijd opent (start-time.js); leeg als er niets te kiezen is.
function _tijdKnop(ses, date, idx, tekst) {
  if (!PFTijd.canChange(ses, date, _todayISO())) return '';
  const sleutel = date + '-' + idx;
  return '<button type="button" class="' + (tekst === PFTijd.time(ses) ? 'pf-btn-text td-t' : 'pf-btn-soft') + '" data-tijd="' + sleutel + '" aria-label="Begintijd ' + PFTijd.time(ses) + ' van ' + _plEsc(PFSessionName.lower(sesName(ses))) + ' wijzigen"' +
    ' onclick="PFTijd.open(\'' + date + '\',' + idx + ',\'[data-tijd=&quot;' + sleutel + '&quot;]\')">' + tekst + '</button>';
}

function vdRenderSession(s) {
  const t = _todayISO();
  const plan = S.data?.weekPlan || {};
  const sessions = PFTijd.inOrder(plan[t]);
  const { s: ses, i: at } = sessions[0] || {};
  const box = document.getElementById('vdSession');
  const nameEl = document.getElementById('vdSesName');
  const ftp = Number(S.data?.settings?.ftp) || null;
  if (!ses) {
    // Getraind zonder plan is geen rustdag
    const done = [...(S.hevyWorkouts || []).filter(w => _hevyDay(w) === t).map(_acGymName),
      ...(S.recentActs || []).filter(a => String(a.start_date_local || a.start_date || '').slice(0, 10) === t).map(a => a.name)];
    nameEl.textContent = done.length ? 'Getraind zonder plan' : 'Rustdag';
    box.innerHTML = '<div class="pl-empty">' + (done.length ? _plEsc(done.join(' en ')) + (done.length === 1 ? ' is' : ' zijn') + ' gedaan. Er is vandaag niets meer gepland.'
      : 'Geen sessie gepland. Herstel telt ook als training.') + '</div>';
  } else {
    const meta = [PFTijd.time(ses), vdSesKind(ses), vdSesDur(ses) ? vdSesDur(ses) + ' min' : null, PFSessionName.effort(ses)].filter(Boolean).join(' · ');
    nameEl.innerHTML = sesNameHtml(ses) + ' <span>· ' + _plEsc(meta) + '</span>';
    const blocks = vdExpandBlocks(ses);
    const tiles = [];
    const main = (ses.blokken || []).find(b => b.type === 'work' && b.wattMin && _zoneIdx(b.zone) >= 2) || null;
    if (main) tiles.push(['Doel', Math.round((main.wattMin + main.wattMax) / 2), 'W']);
    if (vdSesTSS(ses)) tiles.push(['TSS', vdSesTSS(ses), '']);
    const workMin = blocks.filter(b => b.work && _zoneIdx(b.zone) >= 2).reduce((a, b) => a + (b.duration || 0), 0);
    if (workMin) tiles.push(['Werk', workMin, 'min']);
    box.innerHTML = (blocks.length ? '<svg class="pl-chart" id="vdProf" role="img" aria-label="Opbouw van de sessie per blok"></svg>' : '') +
      (tiles.length ? '<div class="vd-tiles">' + tiles.map(([l, v, u]) => '<div class="vd-tile pf-inset"><span>' + l + '</span><b>' + v + (u ? '<small>' + u + '</small>' : '') + '</b></div>').join('') + '</div>' : '') +
      (ses.strengthSource || PFTijd.canChange(ses, t, t) ? '<p class="kr-los">' + (ses.strengthSource ? '<button type="button" class="pf-btn-soft" onclick="openKracht(\'' + t + '\',' + at + ')">Oefeningen bekijken</button> ' : '') + _tijdKnop(ses, t, at, 'Andere begintijd') + '</p>' : '') +
      (vdIsStrength(ses) ? vdStrengthHtml(ses) : '');
    _vd.prof = { blocks, ftp: ses.type === 'cycling' ? ftp : null, running: ses.type === 'running' };
  }
  // Hierna: overige sessies van vandaag en de eerstvolgende twee dagen met een sessie
  const next = sessions.slice(1).map(x => ({ date: t, ses: x.s, i: x.i }));
  for (let i = 1; i <= 7 && next.length < 2; i++) {
    const date = _shiftISO(t, i);
    PFTijd.inOrder(plan[date]).forEach(x => { if (next.length < 2) next.push({ date, ses: x.s, i: x.i }); });
  }
  document.getElementById('vdNext').innerHTML = (next.length ? '<h3 class="vd-ses-sub">Hierna</h3>' : '') + next.map(({ date, ses: x, i }) => {
    const diff = Math.round((Date.parse(date + 'T12:00:00') - Date.parse(t + 'T12:00:00')) / 86400000);
    const when = diff === 0 ? 'vandaag' : diff === 1 ? 'morgen' : 'over ' + diff + ' d';
    const meta = [vdSesDur(x) ? vdSesDur(x) + ' min' : null, PFSessionName.effort(x), vdSesTSS(x) ? 'TSS ' + vdSesTSS(x) : null, vdIsStrength(x) ? 'Hevy' : null].filter(Boolean).join(' · ');
    const wd = VD_WD[new Date(date + 'T12:00:00').getDay()];
    return '<div class="pl-fix"><span class="pl-fix-d">' + wd.charAt(0).toUpperCase() + wd.slice(1) + '</span><div><b>' + sesNameHtml(x) + '</b><small>' + meta + '</small></div><div class="td-rij"><span class="pf-chip pf-chip--sm">' + when + '</span>' + _tijdKnop(x, date, i, PFTijd.time(x)) + '</div></div>';
  }).join('');
  vdDrawProf();
}

function vdDrawProf() {
  const svg = document.getElementById('vdProf');
  const p = _vd.prof;
  if (!svg || !p || !svg.clientWidth) return;
  const W = svg.clientWidth, narrow = W < 520, H = narrow ? 150 : 190;
  const top = 26, ch = H - top - 20;
  const total = p.blocks.reduce((a, b) => a + (b.duration || 0), 0) || 1;
  const pctOf = b => p.ftp && b.wattMin ? ((b.wattMin + b.wattMax) / 2) / p.ftp * 100 : (VD_ZONE_PCT[b.zone] || 60);
  const ymax = Math.max(110, ...p.blocks.map(pctOf)) * 1.08;
  const y = v => top + ch - v / ymax * ch;
  let s = '', x = 0;
  const tips = [];
  [50, 100].forEach(g => { s += '<line x1="0" x2="' + W + '" y1="' + y(g) + '" y2="' + y(g) + '" style="stroke:var(--divider)" stroke-dasharray="2 4"/>'; });
  p.blocks.forEach(b => {
    const w = (b.duration || 0) / total * W, v = pctOf(b), yt = y(v), r = Math.min(5, Math.max(0, w / 2 - 1.5));
    if (w > 0) tips.push({ x: x + w / 2, w, title: b.duration + ' min' + (b.zone ? ', ' + b.zone : ''),
      rows: [b.wattMin ? { label: 'Vermogen', value: b.wattMin + ' tot ' + b.wattMax + ' W', color: '--z' + Math.max(1, Math.min(5, _zoneIdx(b.zone) + 1)) } : null,
             b.label || b.name ? { label: 'Blok', value: b.label || b.name } : null] });
    const zi = Math.max(1, Math.min(5, _zoneIdx(b.zone) + 1));
    const x0 = x + 1.5, x1 = x + w - 1.5;
    if (x1 > x0) s += '<path d="M' + x0 + ',' + (top + ch) + 'V' + (yt + r) + 'Q' + x0 + ',' + yt + ' ' + (x0 + r) + ',' + yt + 'H' + (x1 - r) + 'Q' + x1 + ',' + yt + ' ' + x1 + ',' + (yt + r) + 'V' + (top + ch) + 'Z" style="fill:var(--z' + zi + ')" opacity="' + (b.work && zi >= 3 ? 1 : 0.45) + '"><title>' +
      b.duration + ' min ' + (b.zone || '') + (b.wattMin ? ', ' + b.wattMin + ' tot ' + b.wattMax + ' W' : '') + '</title></path>';
    if (b.work && zi >= 3 && b.wattMin && w > 40) s += '<text x="' + (x + w / 2) + '" y="' + (yt - 7) + '" text-anchor="middle" style="fill:var(--text);font-weight:600">' + Math.round((b.wattMin + b.wattMax) / 2) + ' W</text>';
    x += w;
  });
  if (p.ftp) s += '<line x1="0" x2="' + W + '" y1="' + y(100) + '" y2="' + y(100) + '" style="stroke:var(--text)" opacity=".4" stroke-dasharray="4 4"/><text x="' + W + '" y="' + (y(100) - 6) + '" text-anchor="end">FTP ' + p.ftp + ' W</text>';
  s += '<line x1="0" x2="' + W + '" y1="' + (top + ch) + '" y2="' + (top + ch) + '" style="stroke:var(--divider)"/>';
  const step = total > 120 ? 30 : 15;
  for (let m = 0; m <= total; m += step) {
    if (narrow && m % (step * 2) && m !== 0) continue;
    if (m === total || (total - m < step / 2 && m !== 0)) continue;
    s += '<text x="' + (m / total * W) + '" y="' + (H - 4) + '" text-anchor="' + (m === 0 ? 'start' : 'middle') + '">' + m + '′</text>';
  }
  s += '<text x="' + W + '" y="' + (H - 4) + '" text-anchor="end">' + total + '′</text>';
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.innerHTML = s;
  if (window.PFChartTip) PFChartTip.attach(svg, { y0: top - 4, y1: top + ch, points: tips });
}

// KPI's, belasting en de weekstrook delen één engine-reeks
function vdRenderLoadParts() {
  const s = S.fullState || {};
  const series = (_vd.series && _vd.series.series) || [];
  const cur = (_vd.series && _vd.series.current) || s.enduranceMetrics || {};
  const t = _todayISO();
  const dow = (new Date(t + 'T12:00:00').getDay() + 6) % 7;
  const monday = _shiftISO(t, -dow);
  const loadOf = {};
  series.forEach(p => { loadOf[p.date] = p.load || 0; });
  const done = Math.round(Object.entries(loadOf).filter(([d]) => d >= monday && d <= t).reduce((a, [, v]) => a + v, 0));
  const target = s.trainingPlan?.weeklyTSSTarget || null;
  const thr = s.alertThresholds || {};
  const tsbWarn = thr.tsbWarn ?? -20, acwrWarn = thr.acwrWarn ?? 1.3, acwrCrit = thr.acwrCrit ?? 1.5;
  const pct = target ? Math.round(done / target * 100) : null;
  const tsb = cur.tsb, ctl = cur.ctl, atl = cur.atl, acwr = cur.acwr;
  const c28 = series.length > 28 ? series[series.length - 29].ctl : null;
  // load-series geeft alleen de getallen; of er een oordeel mag, staat in de engine-staat.
  const judge = s.enduranceMetrics || cur;
  const tsbLbl = PFLoadVerdict.tsbLabel(judge, tsbWarn);
  const acwrLbl = PFLoadVerdict.acwrLabel(judge, acwrWarn, acwrCrit);
  // Kerncijfers als legenda van de grafiek (G2): de kleur van het getal is de lijn.
  const k = (tip, lbl, val, col, note, sub) => '<span class="vd-k"><span class="vd-k-l">' + PFTip.term(tip, lbl, val, note) + '</span><b' + (col ? ' style="color:var(' + col + ')"' : '') + '>' + val + '</b>' +
    (sub ? '<small>' + sub + '</small>' : '') + '</span>';
  const leeg = !ctl && !atl;
  document.getElementById('vdKpis').innerHTML = leeg ? '' : [
    k('ctl', 'Fitness', vdNl(ctl), '--accent', null, c28 != null ? vdSigned(Math.round(ctl - c28)) + ' in 28 d' : ''),
    k('atl', 'Vermoeidheid', vdNl(atl), '--chart-hr', null, ''),
    k('tsb', 'Vorm', vdSigned(tsb), '--green', tsbLbl, tsbLbl),
    k('acwr', 'ACWR', acwr != null ? vdNl(acwr, 2) : '–', null, acwrLbl, acwrLbl),
  ].join('');
  document.getElementById('vdWeekTss').innerHTML = '<b class="vd-wk-n">' + vdNl(done) + '</b> ' +
    PFTip.term('weekly_tss_target', target ? 'van ' + vdNl(target) + ' TSS' : 'TSS, geen weekdoel', vdNl(done), pct != null ? pct + '%' : null) +
    (pct != null ? ' · ' + pct + '%' : '');
  vdDrawLoad();
  vdRenderDays(loadOf, monday, t);
  if (!_vd.obs) {
    _vd.obs = new ResizeObserver(() => { vdDrawProf(); vdDrawLoad(); });
    ['vdLoad', 'vdSession'].forEach(id => { const el = document.getElementById(id); if (el) _vd.obs.observe(el); });
  }
}

function vdDrawLoad() {
  const svg = document.getElementById('vdLoad');
  const series = (_vd.series && _vd.series.series) || [];
  if (!svg || !svg.clientWidth) return;
  if (series.length < 2 || !series.some(p => p.ctl || p.atl)) {
    _vgEmpty(svg, 'Je belasting verschijnt na je eerste rit of loop.', 160);
    return;
  }
  const W = svg.clientWidth, narrow = W < 520, H = narrow ? 230 : 250;
  const left = 28, cw = W - left - 6, h1 = narrow ? 125 : 140, gap = 14, h2 = H - h1 - gap - 22;
  const ctl = series.map(p => p.ctl), atl = series.map(p => p.atl), tsb = series.map(p => p.tsb);
  const vmax = Math.max(...ctl, ...atl), vmin = Math.min(...ctl, ...atl);
  const st = vmax - vmin > 60 ? 20 : 10;
  const top1 = Math.ceil((vmax + 2) / st) * st, bot1 = Math.max(0, Math.floor((vmin - 2) / st) * st);
  const y1 = v => h1 - (v - bot1) / (top1 - bot1) * h1;
  const lo = Math.min(-30, Math.floor(Math.min(...tsb) / 10) * 10), hi = Math.max(20, Math.ceil(Math.max(...tsb) / 10) * 10);
  const y2 = v => h1 + gap + h2 - (v - lo) / (hi - lo) * h2;
  const X = i => left + i * cw / (series.length - 1);
  const P = (d, y) => d.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + y(v).toFixed(1)).join('');
  const warn = S.fullState?.alertThresholds?.tsbWarn ?? -20;
  let s = '';
  for (let g = bot1 + st; g < top1; g += st) s += '<line x1="' + left + '" x2="' + (left + cw) + '" y1="' + y1(g) + '" y2="' + y1(g) + '" style="stroke:var(--divider)" stroke-dasharray="2 4"/><text x="' + (left - 6) + '" y="' + (y1(g) + 4) + '" text-anchor="end">' + g + '</text>';
  s += '<defs><linearGradient id="vdLoadGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent)" stop-opacity=".22"/><stop offset="1" style="stop-color:var(--accent)" stop-opacity="0"/></linearGradient></defs>';
  s += '<path d="' + P(ctl, y1) + 'L' + (left + cw) + ',' + h1 + 'L' + left + ',' + h1 + 'Z" fill="url(#vdLoadGrad)"/><path d="' + P(ctl, y1) + '" fill="none" style="stroke:var(--accent)" stroke-width="2.25" stroke-linejoin="round"/>' +
    '<path d="' + P(atl, y1) + '" fill="none" style="stroke:var(--chart-hr)" stroke-width="1.5" stroke-dasharray="5 4"/>';
  s += '<rect x="' + left + '" y="' + y2(warn) + '" width="' + cw + '" height="' + Math.max(0, y2(lo) - y2(warn)) + '" rx="6" style="fill:var(--bad-soft)"/><line x1="' + left + '" x2="' + (left + cw) + '" y1="' + y2(0) + '" y2="' + y2(0) + '" style="stroke:var(--divider)"/>' +
    '<text x="' + (left - 6) + '" y="' + (y2(0) + 4) + '" text-anchor="end">0</text><text x="' + (left - 6) + '" y="' + (y2(warn) + 4) + '" text-anchor="end">' + vdSigned(warn) + '</text>';
  s += '<path d="' + P(tsb, y2) + 'L' + (left + cw) + ',' + y2(0) + 'L' + left + ',' + y2(0) + 'Z" style="fill:var(--green)" opacity=".14"/><path d="' + P(tsb, y2) + '" fill="none" style="stroke:var(--green)" stroke-width="1.75"/>';
  [[ctl, y1, '--accent'], [atl, y1, '--chart-hr'], [tsb, y2, '--green']].forEach(([d, y, c]) => { s += '<circle cx="' + (left + cw) + '" cy="' + y(d[d.length - 1]) + '" r="3.5" style="fill:var(' + c + ')"/>'; });
  const n = narrow ? 3 : 5;
  for (let i = 0; i < n; i++) {
    const idx = Math.round(i * (series.length - 1) / (n - 1)), last = i === n - 1;
    const [, mm, dd] = series[idx].date.split('-').map(Number);
    s += '<text x="' + X(idx) + '" y="' + (H - 4) + '" text-anchor="' + (i === 0 ? 'start' : last ? 'end' : 'middle') + '"' + (last ? ' style="fill:var(--text);font-weight:700"' : '') + '>' + (last ? 'nu' : dd + ' ' + PL_MON[mm - 1]) + '</text>';
  }
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.innerHTML = s;
  if (window.PFChartTip) PFChartTip.attach(svg, { y0: 0, y1: h1 + gap + h2, points: series.map((p, i) => ({ x: X(i), title: _plDate(p.date, true), rows: [
    { label: 'Fitness (CTL)', value: vdNl(p.ctl, 1), color: '--accent', y: y1(p.ctl) },
    { label: 'Vermoeidheid (ATL)', value: vdNl(p.atl, 1), color: '--chart-hr', y: y1(p.atl) },
    { label: 'Vorm (TSB)', value: vdNl(p.tsb, 1), color: '--green', y: y2(p.tsb) },
  ] })) });
}

function vdRenderDays(loadOf, monday, t) {
  const plan = S.data?.weekPlan || {};
  document.getElementById('vdDays').innerHTML = PL_DAYS.map(([, l], i) => {
    const date = _shiftISO(monday, i);
    const sess = plan[date] || [];
    const planned = sess.filter(vdIsEndurance).reduce((a, x) => a + vdSesTSS(x), 0);
    const strength = sess.some(vdIsStrength);
    const got = Math.round(loadOf[date] || 0);
    const past = date < t, now = date === t;
    const ok = planned > 0 && got > 0 && Math.abs(got - planned) <= planned * 0.2;
    const big = planned || '–';
    const small = planned ? (got ? String(got) : now ? 'nu' : past ? 'gemist' : 'plan')
      : got ? String(got) : strength ? 'kracht' : past ? 'rust' : now ? 'nu' : 'vrij';
    return '<div class="pl-day' + (!planned && !got ? ' is-off' : '') + (ok && !now ? ' is-ok' : '') + (now ? ' is-today' : '') + '"' +
      ' title="' + _plEsc(vdDayLbl(date) + ': gepland ' + planned + ' TSS, gereden ' + got + ' TSS' + (strength ? ', kracht' : '')) + '">' + l + '<b>' + big + '</b>' + small + '</div>';
  }).join('');
}

function vdRenderSleep(s) {
  const el = document.getElementById('vdSleep');
  const nights = (s.sleepData || []).slice(-7);
  const sm = s.sleepMetrics;
  if (!nights.some(n => n && n.hours != null)) {
    el.innerHTML = '<div class="pl-empty">Nog geen slaap gelogd deze week.</div><div class="pl-acts"><button type="button" class="pf-btn-soft" onclick="openVdLog(this)">Slaap loggen</button></div>';
    return;
  }
  const need = sm?.sleepNeed || 8;
  const last = nights[nights.length - 1];
  const debtLbl = { optimal: 'optimaal', low: 'laag', moderate: 'matig', high: 'hoog' };
  const debtCol = sm && (sm.debtCategory === 'moderate' || sm.debtCategory === 'high') ? ' style="color:var(--warn-ink)"' : '';
  const lastTxt = last && last.hours != null ? '<b>' + vdNl(last.hours, last.hours % 1 ? 1 : 0) + '</b><span> u vannacht' + (last.quality ? ' · kwaliteit ' + last.quality + '/5' : '') + '</span>' : '<span>Vannacht niet gelogd</span>';
  document.getElementById('vdSleepSub').textContent = 'behoefte ' + vdNl(need, need % 1 ? 1 : 0) + ' u';
  el.innerHTML = '<div class="vd-sleep-n">' + lastTxt + '</div>' +
    '<svg class="pl-chart" id="vdSleepChart" role="img" aria-label="Slaap per nacht, laatste 7 nachten, behoefte ' + vdNl(need, 1) + ' uur"></svg>' +
    (sm ? '<div class="pl-row"><span>' + PFTip.term('sleep_debt', 'Slaapschuld 14 d', vdNl(sm.sleepDebt, 1) + ' u', debtLbl[sm.debtCategory]) + '</span><b' + debtCol + '>' +
      vdNl(sm.sleepDebt, 1) + ' u · ' + debtLbl[sm.debtCategory] + '</b></div>' + (sm.reliable ? '' : '<p class="pl-note">Behoefte staat op 8 uur tot er tien nachten gelogd zijn.</p>') : '');
  const svg = document.getElementById('vdSleepChart');
  const draw = () => {
    const W = svg.clientWidth; if (!W) return;
    const H = 120, top = 14, ch = H - top - 18, ymax = Math.max(10, need + 1, ...nights.map(n => (n && n.hours) || 0));
    const y = h => top + ch - h / ymax * ch, slot = W / 7, bw = slot * 0.6;
    let s = '';
    nights.forEach((n, i) => {
      const x = i * slot + (slot - bw) / 2;
      const date = _shiftISO(_todayISO(), i - 6);
      if (n && n.hours != null) {
        const yt = y(n.hours), r = Math.min(4, (top + ch - yt) / 2);
        s += '<path d="M' + x + ',' + (top + ch) + 'V' + (yt + r) + 'Q' + x + ',' + yt + ' ' + (x + r) + ',' + yt + 'H' + (x + bw - r) + 'Q' + (x + bw) + ',' + yt + ' ' + (x + bw) + ',' + (yt + r) + 'V' + (top + ch) + 'Z" style="fill:var(' +
          (n.hours < need - 1 ? '--warn-ink' : '--accent') + ')" opacity="' + (i === 6 ? 1 : 0.5) + '"><title>' + vdDayLbl(date) + ': ' + vdNl(n.hours, 1) + ' u' + (n.quality ? ', kwaliteit ' + n.quality + '/5' : '') + '</title></path>';
      } else {
        s += '<rect x="' + x + '" y="' + (top + ch - 3) + '" width="' + bw + '" height="3" rx="1.5" style="fill:var(--divider)"/>';
      }
      s += '<text x="' + (x + bw / 2) + '" y="' + (H - 3) + '" text-anchor="middle">' + VD_WD[new Date(date + 'T12:00:00').getDay()] + '</text>';
    });
    s += '<line x1="0" x2="' + W + '" y1="' + y(need) + '" y2="' + y(need) + '" style="stroke:var(--text)" opacity=".4" stroke-dasharray="4 4"/>';
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.innerHTML = s;
    if (window.PFChartTip) PFChartTip.attach(svg, { slot, y0: top - 4, y1: top + ch, points: nights.map((n, i) => {
      const has = n && n.hours != null;
      return { x: i * slot + slot / 2, title: vdDayLbl(_shiftISO(_todayISO(), i - 6)), rows: [
        { label: 'Slaap', value: has ? vdNl(n.hours, 1) + ' u' : 'niet gelogd', color: has ? (n.hours < need - 1 ? '--warn-ink' : '--accent') : null },
        has && n.quality ? { label: 'Kwaliteit', value: n.quality + '/5' } : null,
      ], note: 'Behoefte ' + vdNl(need, need % 1 ? 1 : 0) + ' u' };
    }) });
  };
  draw();
  if (!_vd.sleepObs) { _vd.sleepObs = new ResizeObserver(() => { const sv = document.getElementById('vdSleepChart'); if (sv && sv._draw) sv._draw(); }); _vd.sleepObs.observe(el); }
  svg._draw = draw;
}

function vdRenderReady(s) {
  const el = document.getElementById('vdReady');
  const b = s.readiness?.breakdown;
  if (!b) { el.innerHTML = '<div class="pl-empty">Sync je data om readiness te berekenen.</div>'; return; }
  if (vdNoHistory(s)) { el.innerHTML = '<div class="pl-empty">Readiness heeft trainingen of slaap nodig om iets te kunnen zeggen.</div>'; return; }
  const parts = VD_PARTS.map(([k, n, m, g]) => ({ k, n, m, g, v: Math.max(0, Math.min(m, b[k] || 0)) }));
  const worst = parts.reduce((a, p) => (p.m - p.v) > (a.m - a.v) ? p : a, parts[0]);
  const flag = p => p === worst && (p.m - p.v) / p.m > 0.25;
  // Eén doorlopende boog voor het totaal (G2: ring als held van de kaart, getal
  // erin; de oordeelkop noemt alleen het woord); de verdeling in de staven.
  const total = parts.reduce((a, p) => a + p.v, 0);
  const size = 168, r = size / 2 - 14, C = 2 * Math.PI * r;
  const ring = '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" class="vd-ring-track" stroke-width="12"/>' +
    '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" style="stroke:var(--accent)" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + (C * Math.min(100, total) / 100) + ' ' + C + '"/>';
  const lost = worst.m - worst.v;
  el.innerHTML = '<div class="vd-ring"><svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' + ring + '</svg>' +
    '<div class="vd-ring-c" role="img" aria-label="Readiness ' + total + ' van 100, ' + _plEsc(s.readiness?.interpretation || '') + '"><b>' + total + '</b><span>' + _plEsc(s.readiness?.interpretation || '') + '</span></div></div>' +
    '<div class="vd-bars">' + parts.map(p => '<span>' + (p.g ? PFTip.term(p.g, p.n) : p.n) + '</span><span class="vd-t"><i style="width:' + (p.v / p.m * 100) + '%' + (flag(p) ? ';background:var(--warn-ink)' : '') + '"></i></span><span class="vd-v">' + p.v + '/' + p.m + '</span>').join('') + '</div>' +
    '<p class="vd-ready-note">' + (lost > 0 ? _plEsc(worst.n) + ' kost de meeste punten: ' + lost + ' van de ' + worst.m + '.' : 'Alle onderdelen op maximaal.') +
    (PFLoadVerdict.tooShort(s.enduranceMetrics) ? ' Vorm en ACWR staan op vol tot er 28 dagen historie is.' : '') + '</p>';
}

// Werksets per spiergroep deze week (engine.weeklyMuscleRegionVolume): op de
// Hevy-spier van het oefeningstemplate, primair 1, secundair 0,5. Uitklapbaar
// naar de oefeningen.
function vdRenderStrength(s) {
  const tileEl = document.getElementById('vdStrengthTile');
  const sr = s.strengthRegions;
  if (!sr && !s.strengthMetrics) { tileEl.hidden = true; return; }
  tileEl.hidden = false;
  const d = s.strengthMetrics?.daysSinceLastSession;
  document.getElementById('vdStrengthSub').textContent = d == null || d >= 999 ? '' : 'laatste sessie ' + (d === 0 ? 'vandaag' : d === 1 ? 'gisteren' : d + ' d geleden');
  const el = document.getElementById('vdStrength');
  if (!sr || !sr.sessions) { el.innerHTML = '<div class="pl-empty">Nog geen krachtsessie deze week.</div>'; return; }
  const fmt = v => vdNl(v, v % 1 ? 1 : 0);
  const max = Math.max(...sr.regions.map(r => r.sets), 1);
  el.innerHTML = '<div class="vd-regs">' + sr.regions.map(r => {
    const row = '<span class="vd-reg-l">' + r.label + '</span><span class="vd-t"><i style="width:' + (r.sets / max * 100) + '%"></i></span><span class="vd-v">' + (r.sets ? fmt(r.sets) : '–') + '</span>';
    if (!r.exercises.length) return '<div class="vd-reg vd-reg--empty" data-region="' + r.key + '">' + row + '</div>';
    return '<details class="vd-reg" data-region="' + r.key + '"><summary>' + row + '</summary><ul>' + r.exercises.map(e =>
      '<li><span>' + _plEsc(e.title) + (e.role === 'secondary' ? ' <small>secundair</small>' : '') + '</span><b>' + e.workingSets + (e.workingSets === 1 ? ' set' : ' sets') +
      (e.role === 'secondary' ? ' <small>telt ' + fmt(e.contribution) + '</small>' : '') + '</b></li>').join('') + '</ul></details>';
  }).join('') + '</div>' + vdBodyMap(sr) +
    '<p class="pl-note">Werksets deze week op de spiergroep van de oefening in Hevy; primair telt 1, secundair 0,5. Warming-ups tellen niet.' +
    (sr.unmapped.length ? ' Nog zonder spiergroep: ' + _plEsc(sr.unmapped.join(', ')) + '.' : '') + ' Kaart: hoe voller het blauw, hoe meer werksets op die spier.</p>';
  vdLinkBodyMap(el);
}

// Spierkaart onder de balken: één kleur (accent), donkerder naarmate de spier
// deze week meer werksets kreeg (strengthRegions.muscles, engine). Regio per
// spier (zelfde indeling als engine.MUSCLE_REGIONS) voor de koppeling met de
// balken. Niet getrainde spieren neutraal.
const VD_SLUG_REGION = {
  chest: 'chest', trapezius: 'back', 'upper-back': 'back', 'lower-back': 'back', deltoids: 'shoulders',
  biceps: 'arms', triceps: 'arms', forearm: 'arms', quadriceps: 'legs', adductors: 'legs', gluteal: 'legs',
  hamstring: 'legs', calves: 'legs', abs: 'core', obliques: 'core',
};
function vdBodyMap(sr) {
  const front = window.BODY_FRONT || [], back = window.BODY_BACK || [];
  if (!front.length || !sr.muscles || !Object.keys(sr.muscles).length) return '';
  const slugLoad = {};
  for (const [m, v] of Object.entries(sr.muscles)) (_WS_HEVY_TO_SLUG[m] || []).forEach(sl => { slugLoad[sl] = (slugLoad[sl] || 0) + v; });
  const max = Math.max(0.001, ...Object.values(slugLoad));
  let paths = '';
  [...front, ...back].forEach(m => {
    const reg = VD_SLUG_REGION[m.slug], f = (slugLoad[m.slug] || 0) / max;
    const a = !reg ? 'class="vd-bm-base"'
      : 'data-region="' + reg + '" class="vd-bm-m' + (f > 0 ? ' is-on" style="fill-opacity:' + (0.2 + f * 0.8).toFixed(2) + '"' : '"');
    m.paths.forEach(d => { paths += '<path ' + a + ' d="' + d + '"/>'; });
  });
  const on = Object.entries(VD_SLUG_REGION).filter(([sl]) => slugLoad[sl] > 0).map(([, r]) => r);
  const names = (sr.regions || []).filter(r => on.includes(r.key)).map(r => r.label.toLowerCase());
  return '<div class="vd-bodymap"><svg viewBox="0 40 1448 1408" role="img" aria-label="Spierkaart deze week, voor- en achterkant' + (names.length ? '. Getraind: ' + names.join(', ') : '') + '">' +
    '<text x="362" y="80" text-anchor="middle">Voor</text><text x="1086" y="80" text-anchor="middle">Achter</text>' + paths + '</svg></div>';
}
// Aanwijzen van een balk of spier licht die spiergroep op in kaart en balken.
// Tik op een spier zet vast, nog een tik of ernaast laat los.
function vdLinkBodyMap(el) {
  if (el._bmLinked) return;
  el._bmLinked = true;
  let pinned = null;
  const clear = () => { el.classList.remove('vd-linking'); el.querySelectorAll('.is-lit').forEach(n => n.classList.remove('is-lit')); };
  const light = k => { clear(); el.classList.add('vd-linking'); el.querySelectorAll('[data-region="' + k + '"]').forEach(n => n.classList.add('is-lit')); };
  const regionOf = t => t.closest('path.is-on[data-region], .vd-reg[data-region]')?.dataset.region;
  el.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse' || pinned) return; const k = regionOf(e.target); if (k) light(k); });
  el.addEventListener('pointerout', e => { if (e.pointerType !== 'mouse' || pinned) return; if (!e.relatedTarget || !el.contains(e.relatedTarget) || !regionOf(e.relatedTarget)) clear(); });
  el.addEventListener('click', e => {
    if (e.target.closest('summary')) return; // uitklappen houdt zijn eigen gedrag
    const k = e.target.closest('path.is-on[data-region]')?.dataset.region;
    if (!k || k === pinned) { pinned = null; clear(); return; }
    pinned = k; light(k);
  });
}

function vdRenderGoal(s) {
  const tp = s.trainingPlan || {};
  const t = _todayISO();
  const w = S.data?.goals?.weightTarget;
  let html = '';
  if (tp.eventDate && tp.eventDate >= t) {
    const days = Math.round((Date.parse(tp.eventDate + 'T12:00:00') - Date.parse(t + 'T12:00:00')) / 86400000);
    html += '<div class="pl-row"><span>' + _plEsc(tp.eventName || 'Event') + ' · ' + _plEsc(_plDate(tp.eventDate)) + '</span><b>' + days + ' dagen</b></div>';
  }
  if (w || s.currentWeight != null) html += '<div class="pl-row"><span>Gewicht</span><b>' + (s.currentWeight != null ? 'nu ' + vdNl(s.currentWeight, 1) + ' kg' : 'niet gelogd') + (w ? ' · doel ' + _plEsc(String(w).replace('.', ',')) : '') + '</b></div>';
  document.getElementById('vdGoal').innerHTML = html || '<div class="pl-empty">Geen event of doelgewicht ingesteld.</div>';
}

// Tegel Recent: bovenaan de laatste activiteit groot, de rest compact eronder.
// Route als sticker naast de titel (M1c): eerst de Strava summary_polyline,
// gladgestreken, met verloop van start naar finish in de sportkleur. Daarna
// vervangt de zonelijn van /api/activity/:id/route-zones die (vermogenszones bij
// gemeten vermogen, anders hartslagzones), met de tijd per zone eronder. Zonder
// zones blijft de verlooplijn staan. Is de laatste een Hevy-workout, dan staan
// de laatste rit of loop én de workout groot. Alle cijfers komen uit de feed en
// de engine; hier niets rekenen.
const VD_ROUTE_S = 118, VD_ROUTE_PAD = 12;
let _vdUid = 0;
const _vdZones = {};
function vdRouteSvg(lines, colors, glowCol) {
  // lines: lijsten [x, y]; colors: kleur per lijn. Gloed is één wazige kopie.
  const L = window.PFLastActivity, id = 'vdg' + (++_vdUid), all = [].concat(...lines.map((l, i) => i ? l.slice(1) : l));
  const s = all[0], e = all[all.length - 1];
  return '<svg class="vd-last-map" viewBox="0 0 ' + VD_ROUTE_S + ' ' + VD_ROUTE_S + '" aria-hidden="true">' +
    '<defs><filter id="' + id + '" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter></defs>' +
    '<path class="vd-route-glow" filter="url(#' + id + ')" stroke="' + glowCol + '" d="' + L.smoothPath(all) + '"/>' +
    lines.map((l, i) => '<path class="vd-route" stroke="' + colors[i] + '" d="' + L.smoothPath(l) + '"/>').join('') +
    '<circle class="vd-route-start" cx="' + s[0] + '" cy="' + s[1] + '" r="5.5" stroke="' + colors[0] + '"/>' +
    '<circle class="vd-route-end" cx="' + e[0] + '" cy="' + e[1] + '" r="3" fill="' + colors[colors.length - 1] + '"/></svg>';
}
function vdRouteFallback(a, col) {
  const L = window.PFLastActivity, g = L && L.routeGeometry(a.map && a.map.summary_polyline, VD_ROUTE_S, VD_ROUTE_S, VD_ROUTE_PAD);
  if (!g) return '';
  const parts = L.splitLine(g.xy, 24);
  const colors = parts.map((_, k) => 'color-mix(in oklab, color-mix(in srgb, var(' + col + ') 45%, var(--surface)), var(' + col + ') ' + Math.round(k / Math.max(1, parts.length - 1) * 100) + '%)');
  return vdRouteSvg(parts, colors, 'var(' + col + ')');
}
function vdRouteZones(z) {
  const L = window.PFLastActivity, f = L && L.fitLines(z.segments.map(sg => sg.pts), VD_ROUTE_S, VD_ROUTE_S, VD_ROUTE_PAD);
  if (!f) return '';
  return vdRouteSvg(f, z.segments.map(sg => 'var(--route-z' + sg.zone + ')'), 'var(--accent)');
}
function vdZoneBlock(z) {
  const m = z.minutes.map(v => v || 0), tot = m.reduce((a, b) => a + b, 0);
  if (!(tot > 0)) return '';
  const fmt = v => v >= 59.5 ? Math.floor(Math.round(v) / 60) + 'u' + String(Math.round(v) % 60).padStart(2, '0') : Math.round(v) + 'm';
  return '<span class="vd-zones"><span class="vd-zcap">' + (z.basis === 'power' ? 'Tijd per vermogenszone' : 'Tijd per hartslagzone') + '</span>' +
    '<span class="vd-zbar">' + m.map((v, i) => v > 0 ? '<span style="flex:' + v + ';background:var(--route-z' + (i + 1) + ')"></span>' : '').join('') + '</span>' +
    '<span class="vd-zl">' + m.map((v, i) => '<span><i style="background:var(--route-z' + (i + 1) + ')"></i>Z' + (i + 1) + ' <b>' + fmt(v) + '</b></span>').join('') + '</span></span>';
}
function vdBig(v, l) { return '<span><b>' + v + '</b><small>' + l + '</small></span>'; }
function vdLastStrava(it) {
  const a = it.a, sport = _acSportOf(it), col = AC_SPORT[sport][1];
  const run = _acIsRun(a), ride = _acIsRide(a);
  const big = [vdBig(_acDur(a.moving_time), 'duur')];
  if (a.distance > 0) big.push(vdBig(vdNl(a.distance / 1000, 1) + '<i>km</i>', 'afstand'));
  big.push(vdBig(a.etl != null ? String(a.etl) : '–', a.tssSource === 'rtss' ? 'rTSS' : 'TSS' + (a.etl != null && AC_SRC[a.tssSource] ? ', ' + AC_SRC[a.tssSource] : '')));
  const sub = [];
  if (run && a.distance > 0 && a.moving_time) {
    const sec = a.moving_time / (a.distance / 1000);
    sub.push(Math.floor(sec / 60) + ':' + String(Math.round(sec % 60)).padStart(2, '0') + ' /km');
  }
  if (ride && a.device_watts && a.weighted_average_watts) sub.push('NP ' + Math.round(a.weighted_average_watts) + ' W');
  if (a.has_heartrate !== false && a.average_heartrate) sub.push('gem. ' + Math.round(a.average_heartrate) + ' bpm');
  if (a.total_elevation_gain > 0) sub.push(vdNl(a.total_elevation_gain) + ' hm');
  const z = _vdZones[a.id];
  const route = (z && z.segments && vdRouteZones(z)) || vdRouteFallback(a, col);
  const src = (a.device_name ? _plEsc(a.device_name) + ' via ' : '') + 'Strava';
  const lbl = ride ? 'Laatste rit' : run ? 'Laatste loop' : 'Laatste activiteit';
  const href = AC_LINK_TYPES.has(a.type) ? '/activity/' + a.id : null;
  return vdLastBlock(href, lbl, route, sport, col, a.name || 'Activiteit', vdDayLbl((a.start_date_local || a.start_date || '').slice(0, 10)) + ' · ' + src, big, sub,
    z && z.segments ? vdZoneBlock(z) : '');
}
function vdLastGym(it) {
  const w = it.w, f = w.feed || {}, col = AC_SPORT.gym[1];
  const dur = _hevyDurMin(w), n = (w.exercises || []).length, sets = f.workingSets ?? _hevySetCount(w);
  const big = [vdBig(dur ? _acDur(dur * 60) : '–', 'duur'), vdBig(sets || '–', 'werksets'),
    vdBig(f.tonnage ? Math.round(f.tonnage).toLocaleString('nl-NL') + '<i>kg</i>' : '–', 'volume')];
  const href = w.id ? '/workout/' + encodeURIComponent(w.id) : null;
  return vdLastBlock(href, 'Laatste krachttraining', '', 'gym', col, _acGymName(w), vdDayLbl((w.start_time || '').slice(0, 10)) + ' · Hevy', big, n ? [n + ' oefeningen'] : [], '');
}
function vdLastBlock(href, lbl, route, sport, col, name, meta, big, sub, zones) {
  const tag = href ? 'a' : 'div';
  const ico = '<span class="vd-last-ico" style="color:var(' + col + ');background:color-mix(in srgb,var(' + col + ') 14%,transparent)">' + PF_SPORT_ICONS[sport] + '</span>';
  return '<' + tag + ' class="vd-last"' + (href ? ' href="' + href + '"' : '') + '>' +
    '<span class="vd-last-h">' + ico +
    '<span><span class="vd-last-l">' + lbl + '</span><b>' + _plEsc(name) + '</b><small>' + meta + '</small></span>' +
    (route ? '<span class="vd-last-media">' + route + '</span>' : '') + '</span>' +
    '<span class="vd-big">' + big.join('') + '</span>' +
    (sub.length ? '<span class="vd-sub">' + sub.map(t => '<span>' + t + '</span>').join('') + '</span>' : '') +
    zones + '</' + tag + '>';
}
// Zones van de uitgelichte activiteit één keer per sessie ophalen; daarna
// opnieuw tekenen. Mislukt of leeg: de verlooplijn blijft staan.
function vdLoadZones(a) {
  if (!a || !a.id || !(a.map && a.map.summary_polyline) || a.id in _vdZones) return;
  _vdZones[a.id] = null;
  api('/api/activity/' + encodeURIComponent(a.id) + '/route-zones').then(d => {
    if (!d || !d.zones || !Array.isArray(d.zones.segments) || !d.zones.segments.length) return;
    _vdZones[a.id] = d.zones;
    vdRenderRecent();
  }).catch(() => {});
}
function vdRecentRow(it) {
  if (it.kind === 'gym') {
    const w = it.w, dur = _hevyDurMin(w), n = (w.exercises || []).length;
    return '<a class="pl-fix vd-recent" href="/workout/' + encodeURIComponent(w.id || '') + '"><span class="pl-fix-d">' + PF_SPORT_ICONS.gym + '</span><div><b>' + _plEsc(_acGymName(w)) + '</b><small>' +
      vdDayLbl((w.start_time || '').slice(0, 10)) + ' · Hevy</small></div><span class="vd-r">' + (dur ? _acDur(dur * 60) : '–') + (n ? '<small>' + n + ' oef.</small>' : '') + '</span></a>';
  }
  const a = it.a, km = a.distance > 0 ? vdNl(a.distance / 1000, 1) + ' km' : _acDur(a.moving_time);
  return '<a class="pl-fix vd-recent" href="/activity/' + a.id + '"><span class="pl-fix-d">' + PF_SPORT_ICONS[_acSportOf(it)] + '</span><div><b>' + _plEsc(a.name || 'Activiteit') + '</b><small>' +
    vdDayLbl((a.start_date_local || a.start_date || '').slice(0, 10)) + ' · Strava</small></div><span class="vd-r">' + km + (a.distance > 0 ? '<small>' + _acDur(a.moving_time) + '</small>' : '') + '</span></a>';
}
function vdRenderRecent() {
  const el = document.getElementById('recentActs');
  if (!el || typeof _unifiedFeed !== 'function' || !window.PFLastActivity) return;
  // Zonder routeblok is de tegel lager: dan een rij extra, passend bij de liggende Kracht-tegel ernaast.
  let rows = PFLastActivity.pickLatest(_unifiedFeed(), 2);
  if (!rows.some(r => r.big && r.it.kind === 'strava')) rows = PFLastActivity.pickLatest(_unifiedFeed(), 3);
  if (!rows.length) { el.innerHTML = '<div class="pl-empty">Nog geen activiteiten.</div>'; return; }
  // Rijen in feedvolgorde; opeenvolgende compacte rijen delen één lijstblok.
  let html = '', run = [];
  const flush = () => { if (run.length) html += '<div class="vd-recent-more">' + run.map(vdRecentRow).join('') + '</div>'; run = []; };
  rows.forEach(r => {
    if (!r.big) { run.push(r.it); return; }
    flush();
    html += r.it.kind === 'gym' ? vdLastGym(r.it) : vdLastStrava(r.it);
  });
  flush();
  el.innerHTML = html;
  const strava = rows.find(r => r.big && r.it.kind === 'strava');
  if (strava) vdLoadZones(strava.it.a);
}

// ── Loggen (sheet): slaap, gewicht, notitie ──
function vdRenderPsqi() {
  const el = document.getElementById('vdPsqi');
  if (!el) return;
  el.innerHTML = VD_PSQI.map(([l], i) => '<button type="button" role="radio" aria-checked="' + (_vd.quality === i + 1) + '" class="vd-q" onclick="vdSetQuality(' + (i + 1) + ')"><b>' + (i + 1) + '</b>' + l + '</button>').join('');
  document.getElementById('vdPsqiHint').textContent = _vd.quality ? VD_PSQI[_vd.quality - 1][0] + ': ' + VD_PSQI[_vd.quality - 1][1] + '.'
    : 'Kies 1 tot 5. Schaal naar PSQI en de USOPC-slaaprichtlijnen voor atleten.';
}
function vdSetQuality(q) { _vd.quality = q; vdRenderPsqi(); }

function openVdLog(btn) {
  _vd.opener = btn || document.getElementById('vdLogBtn');
  document.getElementById('vdLogMsg').textContent = '';
  const wt = S.data?.weight?.[today()];
  document.getElementById('qWeight').value = wt || '';
  vdRenderPsqi();
  api('/api/sleep/today').then(d => {
    if (!d) return;
    document.getElementById('sleepHours').value = d.hours ?? '';
    _vd.quality = d.quality || 0; vdRenderPsqi();
  }).catch(() => {});
  document.getElementById('vdSheet').classList.add('is-open');
  document.getElementById('vdScrim').classList.add('is-open');
  document.getElementById('sleepHours').focus({ preventScroll: true });
}
function closeVdLog() {
  const sheet = document.getElementById('vdSheet');
  if (!sheet || !sheet.classList.contains('is-open')) return;
  sheet.classList.remove('is-open');
  document.getElementById('vdScrim').classList.remove('is-open');
  if (_vd.opener) { _vd.opener.focus({ preventScroll: true }); _vd.opener = null; }
}
// Escape in een open keuzelijst (select.css) sluit alleen die lijst, niet ook het
// paneel eromheen. De browser sluit de lijst zelf; hier stopt alleen de doorgifte.
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !CSS.supports('selector(:open)')) return;
  if (e.target instanceof Element && e.target.closest('select')?.matches(':open')) e.stopPropagation();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeVdLog(); });

async function saveVdLog() {
  const msg = document.getElementById('vdLogMsg');
  const btn = document.getElementById('btnQSave');
  const hRaw = document.getElementById('sleepHours').value.replace(',', '.');
  const wRaw = document.getElementById('qWeight').value.replace(',', '.');
  const note = document.getElementById('qNote').value.trim();
  const hours = hRaw === '' ? null : parseFloat(hRaw);
  const kg = wRaw === '' ? null : parseFloat(wRaw);
  if (hours != null && !(hours >= 0 && hours <= 14)) { msg.textContent = 'Slaap moet tussen 0 en 14 uur liggen.'; return; }
  if (hours != null && !_vd.quality) { msg.textContent = 'Kies ook de slaapkwaliteit.'; return; }
  if (kg != null && !(kg > 30 && kg < 300)) { msg.textContent = 'Vul een geldig gewicht in.'; return; }
  btn.disabled = true; msg.textContent = 'Opslaan…';
  try {
    if (hours != null) await api('/api/sleep', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: today(), hours, quality: _vd.quality }) });
    if (kg != null) await saveDataPartial({ weight: { ...(S.data.weight || {}), [today()]: String(kg) } });
    const coIn = document.getElementById('coInput');
    if (note && coIn) coIn.value = note;
    document.getElementById('qNote').value = '';
    msg.textContent = 'Opgeslagen.';
    closeVdLog();
    if (hours != null || kg != null) await loadFullState();
  } catch (e) {
    msg.textContent = 'Opslaan mislukt: ' + e.message;
  } finally { btn.disabled = false; }
}

// ── Render ────────────────────────────────────────────────────────────────────
function renderRecentActs() {
  vdRenderRecent();
  if (S.fullState) vdRenderSession(S.fullState); // rustdag of al getraind
  if (typeof renderActivityFeed === 'function') renderActivityFeed();
}

function renderHevy() {
  const el = document.getElementById('hevyList');
  if (!el) return;
  if (!S.hevyWorkouts.length) { el.innerHTML = '<div class="alert alert-info">Geen Hevy workouts gevonden. API key ingesteld?</div>'; return; }
  el.innerHTML = S.hevyWorkouts.map(w => {
    const exs = (w.exercises||[]).map(e => `<span style="background:var(--card2);border:1px solid var(--border2);border-radius:5px;padding:2px 7px;font-size:11px;color:var(--muted)">${e.title}</span>`).join('');
    return `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
      <div style="font-weight:600">${w.name||'Workout'}</div>
      <div style="font-size:11px;color:var(--muted);margin-bottom:6px">${fmtD(w.start_time,true)}</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px">${exs}</div>
    </div>`;
  }).join('');
}

function renderHevyProgression() {
  const el = document.getElementById('hevyProgression');
  if (!el) return;
  if (!S.hevyWorkouts || !S.hevyWorkouts.length) {
    el.innerHTML = '<div class="alert alert-info">Geen workoutdata voor progressieanalyse.</div>';
    return;
  }
  // Build per-exercise history, sorted oldest→newest
  const hist = {};
  const sorted = [...S.hevyWorkouts].sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
  sorted.forEach(w => {
    (w.exercises || []).forEach(e => {
      if (!e.title) return;
      const validSets = (e.sets || []).filter(s => s.weight_kg > 0 && s.reps > 0);
      if (!validSets.length) return;
      // Best Epley 1RM this session: weight × (1 + reps/30)
      const best1RM = Math.max(...validSets.map(s => s.weight_kg * (1 + s.reps / 30)));
      const topSet = validSets.reduce((a, b) => a.weight_kg >= b.weight_kg ? a : b);
      if (!hist[e.title]) hist[e.title] = [];
      hist[e.title].push({ date: w.start_time, rm1: best1RM, topSet });
    });
  });
  const entries = Object.entries(hist).filter(([, s]) => s.length >= 2);
  if (!entries.length) {
    el.innerHTML = '<div class="alert alert-info">Minimaal 2 sessies per oefening nodig voor analyse.</div>';
    return;
  }
  // Sort by most recent session desc
  entries.sort((a, b) => new Date(b[1][b[1].length-1].date) - new Date(a[1][a[1].length-1].date));
  el.innerHTML = entries.map(([name, sessions]) => {
    const last5 = sessions.slice(-5);
    const firstRM = last5[0].rm1;
    const lastRM = last5[last5.length-1].rm1;
    const diff = lastRM - firstRM;
    const topSet = last5[last5.length-1].topSet;
    const nextKg = (Math.round((topSet.weight_kg + 2.5) * 2) / 2).toFixed(1);
    // Stagnation: 3+ recent sessions within 1 kg 1RM range
    const recent3 = last5.slice(-3);
    const stagnant = recent3.length >= 3 &&
      (Math.max(...recent3.map(s => s.rm1)) - Math.min(...recent3.map(s => s.rm1))) < 1;
    let arrow, color, suggestion;
    if (diff > 1) {
      arrow = '↑'; color = 'var(--green)'; suggestion = `Probeer ${nextKg} kg`;
    } else if (diff < -1) {
      arrow = '↓'; color = 'var(--red)'; suggestion = 'Volume verlagen, focus op herstel';
    } else {
      arrow = '—'; color = 'var(--accent)';
      suggestion = stagnant ? 'Andere rep range of techniekfocus' : `Probeer ${nextKg} kg`;
    }
    // Mini sparkline: dots scaled within session range
    const rms = last5.map(s => s.rm1);
    const minRM = Math.min(...rms), maxRM = Math.max(...rms), range = maxRM - minRM || 1;
    const dots = last5.map((s, i) => {
      const pct = (s.rm1 - minRM) / range; // 0=bottom, 1=top
      const y = Math.round((1 - pct) * 16); // invert: top=0px
      return `<div title="${s.rm1.toFixed(1)} kg" style="width:7px;height:7px;border-radius:50%;background:${color};opacity:${0.35 + i * 0.16};margin-top:${y}px;flex-shrink:0"></div>`;
    }).join('');
    return `<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
      <div style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${name}</div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px">1RM: ${firstRM.toFixed(1)} → <strong style="color:var(--text)">${lastRM.toFixed(1)} kg</strong></div>
        <div style="font-size:11px;color:var(--accent);margin-top:4px">💡 ${suggestion}</div>
      </div>
      <div style="display:flex;align-items:flex-end;gap:3px;flex-shrink:0;padding-top:4px">
        <div style="display:flex;align-items:flex-end;gap:3px;height:28px">${dots}</div>
        <span style="font-size:20px;color:${color};font-weight:700;line-height:1;margin-left:4px">${arrow}</span>
      </div>
    </div>`;
  }).join('');
}

function openConfirm({ title, message, actions }) {
  return new Promise(resolve => {
    function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.style.zIndex = '300';
    const btnHtml = actions.map(a =>
      `<button class="btn btn-sm${a.danger?' btn-del':' btn-secondary'}" data-value="${esc(a.value)}">${esc(a.label)}</button>`
    ).join('');
    overlay.innerHTML = `<div class="modal" onclick="event.stopPropagation()" style="max-width:340px"><div class="modal-title">${esc(title)}</div>${message?`<div style="font-size:13px;color:var(--muted);margin-bottom:14px">${esc(message)}</div>`:''}<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">${btnHtml}<button class="btn btn-secondary btn-sm" data-value="">Annuleren</button></div></div>`;
    document.body.appendChild(overlay);
    function done(val) { document.removeEventListener('keydown', onKey); document.body.removeChild(overlay); resolve(val || null); }
    overlay.addEventListener('click', e => { if (e.target === overlay) done(null); });
    overlay.querySelectorAll('button[data-value]').forEach(btn => btn.addEventListener('click', () => done(btn.dataset.value || null)));
    function onKey(e) { if (e.key === 'Escape') done(null); }
    document.addEventListener('keydown', onKey);
  });
}

async function handleDayDelete(date, hasNutr, hasWeight) {
  let actions;
  if (hasNutr && hasWeight) {
    actions = [
      { label: 'Voeding',  value: 'nutr' },
      { label: 'Gewicht',  value: 'weight' },
      { label: 'Beide',    value: 'both', danger: true },
    ];
  } else if (hasNutr) {
    actions = [{ label: 'Voeding verwijderen', value: 'nutr', danger: true }];
  } else {
    actions = [{ label: 'Gewicht verwijderen', value: 'weight', danger: true }];
  }
  const choice = await openConfirm({ title: 'Verwijderen', message: `Wat verwijderen op ${date}?`, actions });
  if (!choice) return;
  try {
    if (choice === 'nutr'   || choice === 'both') await api(`/api/nutrition/${date}`, { method: 'DELETE' });
    if (choice === 'weight' || choice === 'both') await api(`/api/weight/${date}`,    { method: 'DELETE' });
    await loadUserData();
    if (currentTab === 'nutrition') renderNutritionTab();
  } catch (err) { console.error('Delete mislukt:', err); }
}

// ── Vaste sessies (M4b) ──────────────────────────────────────────────────────
// Gestructureerd (dag, sport, split of zone, duur, tijd); de server normaliseert,
// zet ze in het weekplan en levert per fietssessie of hij botst met het
// fietsplafond (engine.cyclingCeilingForDate). De frontend rekent hier niets.
const FX_DAY_SHORT = { monday:'Ma', tuesday:'Di', wednesday:'Wo', thursday:'Do', friday:'Vr', saturday:'Za', sunday:'Zo' };
const FX_SPLIT_LABEL = { push:'Push', pull:'Pull', legs:'Legs', full:'Full body' };
const FX_ZONE_LABEL = { Z1:'Z1 herstel', Z2:'Z2 duur', Z3:'Z3 tempo', Z4:'Z4 drempel', Z5:'Z5 VO2max' };
const FX_SPORT_LABEL = { cycling:'Fiets', running:'Loop', strength:'Kracht' };
const FX_DAY_LONG = { monday:'maandag', tuesday:'dinsdag', wednesday:'woensdag', thursday:'donderdag', friday:'vrijdag', saturday:'zaterdag', sunday:'zondag' };

// Keuzelijst voor een krachtsessie (vaste sessie en losse sessie op Week): eerst
// de eigen workouts uit Hevy, dan de algemene splits. Waarde 'hevy:<naam>' of de
// split. De server levert per workout de beenbelasting uit de engine.
function fillWorkoutSelect(id, session) {
  const sel = document.getElementById(id);
  const own = [...(S.data.hevyWorkoutOptions || [])];
  // Een eerder gekozen workout die niet meer in de lijst staat, blijft kiesbaar.
  if (session?.hevyTitle && !own.some(o => o.title === session.hevyTitle)) own.unshift({ title: session.hevyTitle, routineId: session.hevyRoutineId || null });
  S.workoutChoices = own;
  sel.innerHTML = '';
  const group = (label, opts) => {
    const g = document.createElement('optgroup');
    g.label = label;
    opts.forEach(([value, text]) => g.append(new Option(text, value)));
    sel.append(g);
  };
  if (own.length) group('Jouw workouts uit Hevy', own.map(o => ['hevy:' + o.title, o.title]));
  group('Algemeen', Object.entries(FX_SPLIT_LABEL));
  sel.value = session?.hevyTitle ? 'hevy:' + session.hevyTitle : session?.split || (own.length ? 'hevy:' + own[0].title : 'push');
  syncWorkoutNote(id);
}

function _workoutChoice(id) {
  const v = document.getElementById(id).value;
  return v.startsWith('hevy:') ? S.workoutChoices.find(o => o.title === v.slice(5)) || null : null;
}

// Velden voor de sessie: eigen workout of algemene split, nooit allebei.
function workoutFields(id) {
  const o = _workoutChoice(id);
  if (!o) return { split: document.getElementById(id).value };
  return { hevyTitle: o.title, ...(o.routineId ? { hevyRoutineId: o.routineId } : {}) };
}

function syncWorkoutNote(id) {
  const o = _workoutChoice(id);
  document.getElementById(id + 'Note').textContent = o && o.legLoadClass
    ? `Beenbelasting ${AC_LEG[o.legLoadClass]}, uit je laatste keren in Hevy.` : '';
}

function renderFixedSessions() {
  const el = document.getElementById('fixedList');
  if (!el) return;
  const list = S.data.patterns || [];
  const conflicts = S.data.fixedConflicts || {};
  if (!list.length) { el.innerHTML = '<div class="pl-empty">Nog geen vaste sessies. De planner verdeelt de hele week zelf.</div>'; return; }
  el.innerHTML = list.map((f, i) => {
    const what = f.modality === 'strength' ? (f.hevyTitle || FX_SPLIT_LABEL[f.split]) : FX_ZONE_LABEL[f.zone];
    const role = (S.data.fixedRoles || {})[f.id];
    const fromRides = role && role.bron && [role.hard && role.bron.hard, role.long && role.bron.long].includes('ritten');
    const roleTxt = role && (role.hard || role.long) ? 'telt als ' + [role.hard && 'harde', role.long && 'lange'].filter(Boolean).join(' en ') + ' sessie' + (fromRides ? (f.modality === 'running' ? ' (uit je looptrainingen)' : ' (uit je ritten)') : '') : '';
    const meta = [`${f.duration} min`, f.timeOfDay, roleTxt].filter(Boolean).join(' · ');
    const c = conflicts[f.id];
    const skips = (f.skipDates || []).filter(d => d >= today()).map(d =>
      `<button type="button" class="pf-btn-text" onclick="unskipFixed('${_esc(f.id)}','${d}')" aria-label="${_esc(_fxDate(d))} weer meedoen">${_esc(_fxDate(d))} overgeslagen · terugzetten</button>`).join('');
    const chip = c
      ? `<span class="pf-chip pf-chip--sm pf-chip--warn" title="Fietsplafond na een beensessie: max Z${c.maxZone}">botst, max Z${c.maxZone}</span>`
      : f.reviewZone
        ? `<span class="pf-chip pf-chip--sm pf-chip--info" title="Overgenomen uit je oude patronen; kies de echte intensiteit">controleer zone</span>`
        : ''; // chips alleen bij een waarschuwing (M4-regel)
    return `<div class="pl-fix"><span class="pl-fix-d">${FX_DAY_SHORT[f.day] || ''}</span>
      <div><b>${FX_SPORT_LABEL[f.modality] || ''} · ${_esc(what || '')}</b><small>${_esc(meta)}</small>${chip}${skips ? `<div class="pl-fix-skip">${skips}</div>` : ''}</div>
      <button type="button" class="pf-btn-text" onclick="openFixedForm(${i})" aria-label="Vaste sessie op ${FX_DAY_SHORT[f.day] || ''} wijzigen">Wijzig</button></div>`;
  }).join('');
}

function syncFixedForm() {
  const mod = document.getElementById('fxModality').value;
  const strength = mod === 'strength';
  document.getElementById('fxSplitWrap').classList.toggle('hidden', !strength);
  document.getElementById('fxZoneWrap').classList.toggle('hidden', strength);
  // Rol (canon:PER-27) geldt voor fietsen en lopen.
  document.getElementById('fxRoleWrap').classList.toggle('hidden', strength);
  document.getElementById('fxLongLabel').textContent = mod === 'running' ? 'Lange loop' : 'Lange rit';
}

function _fxDate(d) {
  return new Date(d + 'T12:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function _fxApply(res) {
  S.data.patterns = res.patterns;
  S.data.fixedConflicts = res.fixedConflicts;
  if (res.fixedRoles) S.data.fixedRoles = res.fixedRoles;
  S.data.weekPlan = res.weekPlan;
  S.data.cyclingCeilings = res.cyclingCeilings;
  renderFixedSessions();
  renderWeekGrid();
}

// Vaste sessies v2: een overgeslagen week terugzetten.
async function unskipFixed(id, date) {
  try {
    const res = await api('/api/fixed-sessions/' + encodeURIComponent(id) + '/skip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date, skip: false }) });
    if (!res || res.error) throw new Error(res?.error || 'Terugzetten mislukt');
    _fxApply(res);
  } catch (e) { console.error('unskipFixed mislukt:', e); }
}

function openFixedForm(idx) {
  const f = Number.isInteger(idx) ? (S.data.patterns || [])[idx] : null;
  S.fixedEditIdx = f ? idx : null;
  const timeSel = document.getElementById('fxTime');
  if (timeSel.options.length <= 1) HOUR_OPTIONS.forEach(h => timeSel.add(new Option(h, h)));
  if (f && f.timeOfDay && ![...timeSel.options].some(o => o.value === f.timeOfDay)) timeSel.add(new Option(f.timeOfDay, f.timeOfDay));
  document.getElementById('fxDay').value = f?.day || 'monday';
  document.getElementById('fxModality').value = f?.modality || 'cycling';
  fillWorkoutSelect('fxSplit', f);
  document.getElementById('fxZone').value = f?.zone || 'Z2';
  document.getElementById('fxDur').value = f?.duration || 60;
  timeSel.value = f?.timeOfDay || '';
  const role = f ? (S.data.fixedRoles || {})[f.id] : null;
  for (const [id, key] of [['fxHard', 'hard'], ['fxLong', 'long']]) {
    const box = document.getElementById(id);
    box.checked = !!(role && role[key]);
    delete box.dataset.dirty;
  }
  S.fxRoleAuto = false;
  renderFixedRoleBasis(f, role);
  document.getElementById('fxMsg').textContent = '';
  document.getElementById('btnFixedDel').classList.toggle('hidden', !f);
  syncFixedForm();
  document.getElementById('fixedForm').classList.remove('hidden');
  document.getElementById('btnFixedAdd').classList.add('hidden');
  document.getElementById('fxDay').focus({ preventScroll: true });
}

// canon:PER-27: wat de engine uit de echte ritten op die weekdag afleidde, en
// per vinkje of het zelf gezet is. De frontend rekent niets, hij toont alleen.
function renderFixedRoleBasis(f, role) {
  const el = document.getElementById('fxRoleBasis');
  const auto = document.getElementById('btnFxRoleAuto');
  const dag = f ? (FX_DAY_LONG[f.day] || '') : '';
  const run = (f ? f.modality : document.getElementById('fxModality').value) === 'running';
  const items = run ? 'looptrainingen' : 'ritten';
  const a = role && role.afleiding;
  const own = role && role.bron ? ['hard', 'long'].filter(k => role.bron[k] === 'zelf') : [];
  let txt;
  if (!f || !role) txt = `Na opslaan leidt de planner de rol af uit je echte ${items} op deze dag.`;
  else if (a && a.enough) {
    const nr = v => String(v.toFixed(2)).replace('.', ',');
    txt = `Uit je laatste ${a.rides} ${items} op ${dag} (${Math.round(a.windowDays / 7)} weken): IF ${nr(a.medianIF)}, ${a.medianMin} min, ${a.medianTSS} TSS (mediaan). `
      + `Hard vanaf IF ${nr(a.hardMinIF)}, lang vanaf ${a.longMinMin} min, dus ${a.hard ? 'hard' : 'niet hard'} en ${a.long ? 'lang' : 'niet lang'}.`;
  } else {
    txt = a
      ? `Nog te weinig ${items} op ${dag} om de rol af te leiden (${a.rides} van minimaal ${a.minRides} in ${Math.round(a.windowDays / 7)} weken). Tot dan: hard vanaf Z4, lang vanaf ${a.longMinMin} min.`
      : `Geen afleiding uit ${items} beschikbaar. De planner telt Z4 en hoger als hard en een lange duur als lang.`;
  }
  if (own.length && !S.fxRoleAuto) txt += ` ${own.map(k => k === 'hard' ? 'Harde sessie' : (run ? 'Lange loop' : 'Lange rit')).join(' en ')}: zelf ingesteld.`;
  if (S.fxRoleAuto) txt += ' Bij opslaan bepaalt de planner beide vinkjes weer zelf.';
  el.textContent = txt;
  auto.classList.toggle('hidden', !own.length || S.fxRoleAuto);
}

// Zelf gezette vinkjes loslaten: bij opslaan gaan hard en lang niet mee, de
// server leidt ze weer af.
function resetFixedRole() {
  S.fxRoleAuto = true;
  for (const id of ['fxHard', 'fxLong']) delete document.getElementById(id).dataset.dirty;
  const f = S.fixedEditIdx != null ? (S.data.patterns || [])[S.fixedEditIdx] : null;
  renderFixedRoleBasis(f, f ? (S.data.fixedRoles || {})[f.id] : null);
}

function closeFixedForm() {
  S.fixedEditIdx = null;
  document.getElementById('fixedForm').classList.add('hidden');
  document.getElementById('btnFixedAdd').classList.remove('hidden');
}

async function putFixedSessions(list) {
  const res = await api('/api/fixed-sessions', { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ fixedSessions: list }) });
  if (!res || res.error) throw new Error(res?.error || 'Opslaan mislukt');
  _fxApply(res);
  PFPlanDoel.load(); // een gewijzigde vaste sessie is een voorstel
}

async function saveFixedForm() {
  const modality = document.getElementById('fxModality').value;
  const f = {
    day: document.getElementById('fxDay').value,
    modality,
    duration: parseInt(document.getElementById('fxDur').value, 10) || 60,
  };
  if (modality === 'strength') Object.assign(f, workoutFields('fxSplit'));
  else f.zone = document.getElementById('fxZone').value;
  const tod = document.getElementById('fxTime').value;
  if (tod) f.timeOfDay = tod;
  const list = [...(S.data.patterns || [])];
  const prev = S.fixedEditIdx != null ? list[S.fixedEditIdx] : null;
  if (modality === 'cycling' || modality === 'running') {
    // Alleen een rol die de atleet zelf zette meesturen; anders leidt de planner hem af.
    for (const [id, key] of [['fxHard', 'hard'], ['fxLong', 'long']]) {
      const box = document.getElementById(id);
      if (box.dataset.dirty || (!S.fxRoleAuto && prev && typeof prev[key] === 'boolean')) f[key] = box.checked;
    }
  }
  if (S.fixedEditIdx != null && list[S.fixedEditIdx]) {
    f.id = list[S.fixedEditIdx].id; // id blijft, reviewZone vervalt: de atleet koos zelf
    list[S.fixedEditIdx] = f;
  } else {
    list.push(f);
  }
  const msg = document.getElementById('fxMsg');
  try {
    await putFixedSessions(list);
    closeFixedForm();
  } catch (e) {
    msg.textContent = e.message;
  }
}

async function removeFixedSession(idx = S.fixedEditIdx) {
  const f = (S.data.patterns || [])[idx];
  if (!f) return;
  const what = f.modality === 'strength' ? (f.hevyTitle || FX_SPLIT_LABEL[f.split]) : FX_ZONE_LABEL[f.zone];
  const choice = await openConfirm({
    title: 'Vaste sessie verwijderen',
    message: `${FX_DAY_SHORT[f.day]} · ${FX_SPORT_LABEL[f.modality]} ${what} · ${f.duration} min. Ook de nog niet uitgevoerde sessies van deze week verdwijnen.`,
    actions: [{ label: 'Verwijderen', value: 'delete', danger: true }],
  });
  if (!choice) return;
  try { await putFixedSessions((S.data.patterns || []).filter((_, i) => i !== idx)); closeFixedForm(); }
  catch (e) { document.getElementById('fxMsg').textContent = e.message; }
}

function renderHistSummary(h) {
  if (!h?.summary?.maandelijks?.length || !document.getElementById('histSummary')) return;
  const max = Math.max(...h.summary.maandelijks.map(m=>m.totaal_uur));
  const rows = h.summary.maandelijks.slice(-12).reverse().map(m => {
    const pct = max > 0 ? Math.round(m.totaal_uur/max*100) : 0;
    return `<div class="monthly-row">
      <span class="monthly-date">${m.month}</span>
      <div class="monthly-bar-wrap"><div class="monthly-bar" style="width:${pct}%"></div></div>
      <div class="monthly-stats"><span>${m.activiteiten}x</span><span>${m.totaal_uur}u</span><span>${m.totaal_km}km</span>${m.gem_watt?`<span class="c-orange">${m.gem_watt}W</span>`:''}</div>
    </div>`;
  });
  document.getElementById('histSummary').innerHTML = rows.join('');
}

// ── Planning-tab (M4) ─────────────────────────────────────────────────────────
// Alles komt uit GET /api/plan/overview: de weekrijen van de engine
// (fase, blokweek, herstel, taper, weekdoel, verdeling) met de sessieverdeling
// van de planner, plus de gereden weekbelasting. Hier wordt niets berekend
// behalve opmaak.
const PL_PHASE = { base: ['Basis', '--chart-speed'], build: ['Opbouw', '--accent2'], peak: ['Piek', '--chart-hr'], taper: ['Taper', '--chart-cad'], race_week: ['Raceweek', '--chart-cad'] };
const PL_DIST = { pyramidal: 'Piramidaal', polarized: 'Gepolariseerd', sweetspot: 'Sweet spot', threshold: 'Drempel' };
const PL_MODE = { event: 'Event', base: 'Aerobe basis', ftp: 'FTP / drempel', vo2max: 'VO2max', fatloss: 'Vetverlies', composition: 'Vetverlies', maintenance: 'Onderhoud', strength: 'Sterker worden', hypertrophy: 'Meer spiermassa' };
const PL_MON = ['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'];
const PL_DAYS = [['monday','Ma'],['tuesday','Di'],['wednesday','Wo'],['thursday','Do'],['friday','Vr'],['saturday','Za'],['sunday','Zo']];
let _plData = null;
let _plChartObs = null;

function _plEsc(v) { return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function _plDate(iso, withYear) {
  const [y, m, d] = iso.split('-').map(Number);
  return d + ' ' + PL_MON[m - 1] + (withYear ? ' ' + y : '');
}

function togglePlEdit(id, btn) {
  const el = document.getElementById(id);
  if (!el) return;
  const open = el.classList.toggle('hidden') === false;
  if (btn) { btn.setAttribute('aria-expanded', String(open)); btn.textContent = open ? 'Sluiten' : 'Wijzigen'; }
}

// C8: tekst per prioriteit. De regels zelf (taper, Z2-dagen, weekdoel) staan in
// engine.js; hier alleen de omschrijving.
const PL_EV_PRIO = {
  A: { sub: 'piek, volle taper', week: '{n} op {d}: dit is je wedstrijdweek.' },
  B: { sub: 'korte taper', week: '{n} op {d}: twee rustige dagen ervoor, een erna, weekdoel 20% lager.' },
  C: { sub: 'doortrainen', week: '{n} op {d}: telt als de harde sessie van de week, de dag ervoor rustig.' },
};
const PL_EV_SPORT = { cycling: 'fiets', running: 'loop' };
let _evEditId = null;
// Doelenlijst los van het overzicht: GET /api/goal-events is snel, het
// overzicht duurt seconden. De lijst is daardoor direct klikbaar (EP5).
// _evStamp: een antwoord dat vóór de laatste wijziging is aangevraagd mag
// de lijst niet terugzetten.
let _evList = null;
let _evStamp = 0;
let _evSeq = 0;
function _evToday() { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); }
function _evMonday(iso) { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); }
function setGoalEventList(list, stamp) {
  if (!Array.isArray(list) || stamp < _evStamp) return;
  _evStamp = stamp;
  _evList = list;
  S.data.goalEvents = list;
  renderGoalEvents();
  // Formulier open voor een doel dat er niet meer is: sluiten.
  if (_evEditId != null && !PFGoalForm.stillExists(list, _evEditId)) closeEventForm();
}
async function loadGoalEventList() {
  const stamp = ++_evSeq;
  try { const r = await api('/api/goal-events'); setGoalEventList(r && r.goalEvents, stamp); }
  catch (err) { console.error('[doelen]', err); }
}

function renderGoalEvents() {
  const el = document.getElementById('plEvents');
  if (!el) return;
  const list = _evList || (_plData && _plData.goalEvents);
  if (!list) return;
  const today = (_plData && _plData.today) || _evToday();
  const monday = (_plData && _plData.monday) || _evMonday(today);
  if (!list.length) {
    el.innerHTML = '<div class="pl-empty">Nog geen doel. De planner draait een doorlopend blok van 12 weken.</div>';
    return;
  }
  // Het anker-A-doel telt zijn weken al in de doelkop (G7): hier niet nog eens.
  const anc = _plData && _plData.event && _plData.event.date >= today ? _plData.event.date : null;
  el.innerHTML = list.map(e => {
    const past = e.date < today;
    const isAnchor = e.priority === 'A' && e.date === anc;
    const weeks = Math.floor((Date.parse(e.date) - Date.parse(monday)) / (7 * 86400000)) + 1;
    const prof = PFGoalForm.profileSummary(e);
    return '<div class="pl-goal' + (past ? ' is-past' : '') + '"><span class="pl-prio pl-prio--' + e.priority.toLowerCase() + '">' + e.priority + '</span>' +
      '<div><b>' + _plEsc(e.name || e.priority + '-doel') + '</b><small>' + _plEsc(_plDate(e.date, true)) + ' · ' + PL_EV_SPORT[e.sport] + ' · ' +
      (past ? 'voorbij' : PL_EV_PRIO[e.priority].sub) + (prof ? '<br>' + _plEsc(prof) : '') + '</small></div>' +
      '<div class="pl-goal-wk">' + (past || isAnchor ? '' : weeks + '<small>' + (weeks === 1 ? 'week' : 'weken') + '</small>') +
      '<button type="button" class="pf-btn-text" onclick="openEventForm(' + Number(e.id) + ')" aria-label="Doel ' + _plEsc(e.name || '') + ' wijzigen">Wijzig</button></div></div>';
  }).join('');
}

const _EV_IDS = { name: 'evName', date: 'evDate', priority: 'evPriority', sport: 'evSport', preset: 'evPreset', duration_min: 'evDuration',
  distance_km: 'evDistance', goal_time: 'evGoalTime', pace: 'evPace', elevation_m: 'evElevation', effort_pattern: 'evEffort', days: 'evDays', surface: 'evSurface' };
function _evRead() {
  const f = {};
  for (const [k, id] of Object.entries(_EV_IDS)) f[k] = document.getElementById(id).value;
  return f;
}
// Snelkeuze- en ondergrondopties hangen af van de sport.
function _evSportOptions(sport) {
  document.getElementById('evPreset').innerHTML = '<option value="">Zelf invullen</option>' +
    PFGoalForm.PRESETS[sport].map(p => '<option value="' + p.key + '">' + _plEsc(p.label) + '</option>').join('');
  document.getElementById('evSurface').innerHTML = '<option value="">Niet opgegeven</option>' +
    PFGoalForm.SURFACES[sport].map(([k, l]) => '<option value="' + k + '">' + l + '</option>').join('');
  const run = sport === 'running';
  document.querySelectorAll('#evForm .ev-run').forEach(n => n.classList.toggle('hidden', !run));
  document.querySelectorAll('#evForm .ev-bike').forEach(n => n.classList.toggle('hidden', run));
  document.getElementById('evElevationLbl').textContent = run ? 'Stijging (m)' : 'Hoogtemeters';
}
function _evWrite(f) {
  _evSportOptions(f.sport);
  for (const [k, id] of Object.entries(_EV_IDS)) if (f[k] != null) document.getElementById(id).value = f[k];
}
function onEvSportChange() {
  const f = _evRead();
  _evWrite(Object.assign(f, { preset: '', surface: '' }));
}
function onEvPresetChange() {
  const f = _evRead();
  if (!f.preset) return;
  _evWrite({ ...PFGoalForm.applyPreset(f, f.preset), name: PFGoalForm.nameForPreset(f.name, f.preset) });
}
// Lopen: doeltijd en doeltempo rekenen live in elkaar om via de afstand.
function onEvRunInput(changed) {
  const f = _evRead();
  if (changed === 'pace') { const t = PFGoalForm.timeFromPace(f.distance_km, f.pace); if (t) document.getElementById('evGoalTime').value = t; }
  else document.getElementById('evPace').value = PFGoalForm.paceFromTime(f.distance_km, f.goal_time);
}

function openEventForm(id) {
  const list = _evList || (_plData && _plData.goalEvents) || [];
  const e = id != null ? list.find(x => x.id === id) : null;
  if (id != null && !e) { loadGoalEventList(); return; }  // doel is al weg: lijst verversen, geen leeg formulier
  _evEditId = e ? e.id : null;
  _evWrite(PFGoalForm.formFromGoal(e));
  document.getElementById('evMsg').textContent = '';
  document.getElementById('btnEvDel').classList.toggle('hidden', !e);
  document.getElementById('evForm').classList.remove('hidden');
  document.getElementById('evName').focus();
}

function closeEventForm() {
  _evEditId = null;
  document.getElementById('evForm').classList.add('hidden');
}

function _evBusy(on) {
  ['btnEvSave', 'btnEvDel'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = on; });
}
function _evAfter(out, stamp) {
  if (out.list) setGoalEventList(out.list, stamp);
  if (out.close) closeEventForm();
  if (out.message && !out.close) document.getElementById('evMsg').textContent = out.message;
  if (out.message && out.close) {
    const el = document.getElementById('plEvents');
    if (el) el.insertAdjacentHTML('afterbegin', '<div class="pl-note" role="status">' + _plEsc(out.message) + '</div>');
  }
  if (out.ok) renderPlanningTab();
}

async function saveEventForm() {
  const body = PFGoalForm.buildGoalBody(_evRead());
  const msg = document.getElementById('evMsg');
  if (!body.date) { msg.textContent = 'Kies een datum.'; return; }
  msg.textContent = '';
  _evBusy(true);
  const stamp = ++_evSeq;
  const out = await PFGoalForm.submitGoal(api, _evEditId, body);
  _evBusy(false);
  if (!out.ok && !out.close) console.error('[doelen]', out.message);
  _evAfter(out, stamp);
}

async function removeGoalEvent() {
  if (_evEditId == null) return;
  _evBusy(true);
  const stamp = ++_evSeq;
  const out = await PFGoalForm.deleteGoal(api, _evEditId);
  _evBusy(false);
  _evAfter(out, stamp);
}

async function renderPlanningTab() {
  loadGoalEventList();
  PFPlanDoel.renderGoals(); // het plan zelf hoeft niet op het overzicht te wachten
  PFPlanDoel.load();
  const ovStamp = ++_evSeq;
  try {
    [_plData] = await Promise.all([api('/api/plan/overview'), _planInputsReady]);
  } catch (e) {
    document.getElementById('plTitle').textContent = 'Plan kon niet geladen worden.';
    console.error('[planning]', e);
    return;
  }
  const d = _plData;
  const rows = d.macrocycle || [];
  // Een verlopen event telt niet meer: de planner negeert het ook (deriveMode, buildMacrocycle).
  const ev = d.event && d.event.date >= d.today ? d.event : null;
  const evPast = d.event && !ev ? d.event : null;
  const now = rows[0];
  const dow = new Date(d.today + 'T12:00:00Z').getUTCDay();
  const dayNames = ['zo','ma','di','wo','do','vr','za'];

  // Kop (G7): oordeel als één zin uit de macrocyclus van de engine, geen AI.
  document.getElementById('plDate').textContent = 'Planning · ' + dayNames[dow] + ' ' + _plDate(d.today, true);
  const modeLbl = PL_MODE[d.mode.mode] || d.mode.mode;
  const diag = d.diagnostics || [];
  const nWarn = diag.filter(n => n.tone === 'warn').length;
  let heavy;
  if (!now) heavy = 'Nog geen plan';
  else if (now.post_event_recovery) heavy = 'Herstelweek na je A-doel';
  else if (now.phase === 'race_week') heavy = 'Raceweek';
  else if (now.phase === 'taper') heavy = 'Taper: minder volume, de intensiteit blijft';
  else if (now.is_deload) heavy = 'Herstelweek in de fase ' + PL_PHASE[now.phase][0].toLowerCase();
  else if (now.week_index) heavy = PL_PHASE[now.phase][0] + ', blokweek ' + now.week_index + ' van ' + d.cadence;
  else heavy = PL_PHASE[now.phase][0] + ', eerste belastingsweek na je herstel';
  let light = ev && d.mode.mode === 'event' ? 'op weg naar ' + (ev.name || 'je A-doel') : 'doorlopend blok zonder A-doel';
  if (nWarn) light += ', de planner meldt ' + (nWarn === 1 ? 'één knelpunt' : nWarn + ' knelpunten') + ' deze week';
  document.getElementById('plTitle').innerHTML = _plEsc(heavy) + '. <span class="pf-verdict__light">' + _plEsc(light.charAt(0).toUpperCase() + light.slice(1)) + '.</span>';

  // Chips alleen bij een waarschuwing die de kop niet al noemt; elk cijfer staat op één plek.
  const chips = [];
  if (evPast) chips.push('<span class="pf-chip pf-chip--warn">Je A-doel ligt achter je: stel een nieuw doel in</span>');
  (d.goalWarnings || []).forEach(w => {
    if (w.kind === 'a_events_close') chips.push('<span class="pf-chip pf-chip--warn">Twee A-doelen ' + w.weeks + ' weken uit elkaar: de tweede piek is beperkt</span>');
    if (w.kind === 'event_recovery_breaks_block') chips.push('<span class="pf-chip pf-chip--warn">' + _plEsc((w.name || 'Je ' + w.priority + '-doel') + ': ' + w.easyDays + ' rustige dagen erna, dat onderbreekt in de praktijk je blok') + '</span>');
    if (w.kind === 'run_goal_tight') chips.push('<span class="pf-chip pf-chip--warn" data-krap-chip>' + _plEsc((w.name || 'Je loopdoel') + ' is krap voor je langste loop: ' + w.weeksLeft + ' weken, opbouwen vraagt er ' + w.weeksNeeded) + '</span>');
    if (w.kind === 'ride_goal_tight') chips.push('<span class="pf-chip pf-chip--warn" data-krap-chip>' + _plEsc((w.name || 'Je fietsdoel') + ' is krap voor je langste rit: ' + w.weeksLeft + ' weken, opbouwen vraagt er ' + w.weeksNeeded) + '</span>');
  });
  document.getElementById('plChips').innerHTML = chips.join('');

  // Doelkop met bloktijdlijn; met een plan tot het doel neemt dat de kop en de tijdlijn over (PLA4)
  renderPlanningGoalHead(d, ev, modeLbl);
  PFPlanDoel.renderGoals(d);

  // Knelpunten uit de planner (G7): tekst komt van de server, hier alleen opmaak.
  const diagTile = document.getElementById('plDiagTile');
  diagTile.classList.toggle('hidden', !diag.length);
  document.getElementById('plDiag').innerHTML = diag.map(n =>
    '<div class="pn-dg pn-dg--' + (n.tone === 'info' ? 'info' : 'warn') + '"><i aria-hidden="true"></i><div><b>' + _plEsc(n.title) + '</b>' +
    '<p>' + _plEsc(n.text) + '</p></div>' + (n.date ? '<span class="pn-dg-d">' + dayNames[new Date(n.date + 'T12:00:00Z').getUTCDay()] + ' ' + _plDate(n.date) + '</span>' : '') + '</div>').join('');

  // Deze week: alleen planwaarden, geen AI
  let why = '';
  if (now) {
    const upTo = rows.slice(1).findIndex(r => r.is_deload || r.phase !== now.phase);
    const until = upTo > 0 ? rows[upTo] : null;  // laatste week vóór de knik
    const knik = upTo >= 0 ? rows[upTo + 1] : null;
    if (until && knik) why = 'Tot de week van ' + _plDate(until.week_start) + ' loopt je weekdoel op naar ' + until.endurance_tss_target +
      ' TSS, daarna ' + (knik.is_deload ? 'volgt een herstelweek op ' + knik.endurance_tss_target : 'begint ' + PL_PHASE[knik.phase][0].toLowerCase() + ' op ' + knik.endurance_tss_target) + '.';
    else if (knik) why = 'Volgende week ' + (knik.is_deload ? 'een herstelweek op ' + knik.endurance_tss_target + ' TSS.' : PL_PHASE[knik.phase][0].toLowerCase() + ' op ' + knik.endurance_tss_target + ' TSS.');
    else why = 'Laatste week van de macrocyclus.';
    if (now.phase === 'taper' || now.phase === 'race_week') why += ' Volume ' + (now.phase === 'race_week' ? '30' : '50') + '% van normaal.';
  }
  // Doelen in deze week (C8): regels uit de engine, alleen tekst hier.
  const evThisWeek = (now && now.events) || [];
  if (evThisWeek.length) {
    why += ' ' + evThisWeek.map(e => PL_EV_PRIO[e.priority].week.replace('{n}', e.name || 'je ' + e.priority + '-doel').replace('{d}', _plDate(e.date))).join(' ');
  }
  document.getElementById('plWhy').innerHTML = '<div class="pl-tile-h"><h2 class="pf-label">Deze week</h2><small>planner, geen AI</small></div>' +
    '<p class="pn-why-t">' + _plEsc(why) + '</p>' +
    (now ? '<div class="pn-why-f"><span><button type="button" class="pf-term" data-term="training_model" aria-expanded="false">Verdeling</button></span><b>' +
      _plEsc(PL_DIST[now.distribution_model] || now.distribution_model) + '</b><small>gekozen op je urenbudget uit je ' +
      ({ weekCapacity: 'weekcapaciteit', weekPattern: 'vaste week', recent: 'duururen van de laatste 8 weken plus 10%' }[d.budgetSource] || 'beschikbaarheid van deze week') + '</small></div>' : '');

  // Kerncijfers als legenda in de kop van Weekbelasting
  const last = (d.load.past || []).slice(-1)[0];
  const k = (lbl, val, unit) => '<span class="vd-k"><span class="vd-k-l">' + lbl + '</span><b>' + val + '</b>' + (unit ? '<small>' + unit + '</small>' : '') + '</span>';
  document.getElementById('plKpis').innerHTML = (now ? k('Doel', now.endurance_tss_target, 'TSS') : '') +
    k('Gereden t/m ' + dayNames[dow], d.load.current.tss, 'TSS') + (last ? k('Vorige week', last.tss, 'TSS') : '');

  // Doelen (C8): lijst uit de goals-tabel, regels per prioriteit uit de engine.
  setGoalEventList(d.goalEvents, ovStamp);
  renderGoalEvents();
  const w = S.data?.goals?.weightTarget;
  let goals = '';
  // Gewichtsdoel met een eigen datum, los van de prestatiedoelen (C8).
  const wg = d.weightGoal;
  goals += '<div class="pl-row"><span>Gewicht</span><b>' + (w ? 'doel ' + _plEsc(w) + ' kg' + (wg && wg.date ? ' op ' + _plDate(wg.date, true) : '') : 'geen doel') +
    (d.currentWeight != null ? ' · nu ' + String(d.currentWeight).replace('.', ',') : '') + '</b></div>';
  if (wg && wg.requiredPerWeek != null) goals += '<div class="pl-row"><span>Benodigd tempo</span><b>' +
    String(wg.requiredPerWeek).replace('.', ',') + ' kg per week' + (wg.aboveGuideline ? ' · sneller dan 0,7% per week' : '') + '</b></div>';
  const ph = S.data?.settings?.nutritionPhase;
  const phLabel = { cut: 'cut', onderhoud: 'onderhoud', opbouw: 'opbouw' }[ph];
  const phSince = S.data?.settings?.nutritionPhaseSince;
  goals += '<div class="pl-row"><span>Voedingsfase</span><b>' + (phLabel ? phLabel + (phSince ? ' sinds ' + _plDate(phSince, true) : '') : 'niet ingesteld') + '</b></div>';
  const wlr = S.data?.settings?.targetWeightLossPerWeek;
  if (w && wlr && (!ph || ph === 'cut')) goals += '<div class="pl-row"><span>Afvaltempo</span><b>' + String(wlr).replace('.', ',') + ' kg per week</b></div>';
  const mt = d.macroTargets;
  if (mt) {
    goals += '<div class="pl-row"><span>Kcal-doel</span><b>' + mt.kcal + ' kcal per dag</b></div>';
    goals += '<div class="pl-row"><span>Macro\'s</span><b>' + (mt.proteinG != null
      ? 'eiwit ' + mt.proteinG + ' g · kh ' + mt.carbsG + ' g · vet ' + mt.fatG + ' g' + (mt.feasible === false ? ' · eiwit en vet passen niet binnen het kcal-doel' : '')
      : 'vet ' + mt.fatG + ' g · eiwit en kh na een weging') + '</b></div>';
  }
  document.getElementById('plGoals').innerHTML = goals;

  renderPlanWeekEditor();

  // Grafiek: de fasebalk boven de staven is de legenda
  const svg = document.getElementById('plChart');
  drawPlanningChart(svg);
  if (!_plChartObs) { _plChartObs = new ResizeObserver(() => drawPlanningChart(svg)); _plChartObs.observe(svg); }
}

// PLA4: het plan tot het doel (plan-goal.js). Stuurde de server intussen bij, dan loopt
// het weekplan op deze pagina achter: opnieuw laden.
let _planChangeId = null;
PFPlanDoel.init({
  api, today: _todayISO, tab: () => currentTab, isDone: PFCompliance.isDone,
  goals: () => _evList || (_plData && _plData.goalEvents) || [],
  presets: Object.fromEntries(Object.values(PFGoalForm.PRESETS).flat().map(p => [p.key, /\d/.test(p.label) ? p.label : p.label.toLowerCase()])),
  setWeekPlan(weekPlan) { if (S.data) S.data.weekPlan = weekPlan; },
  // Na terugzetten of een besluit: doelen, belasting en advies horen bij het nieuwe plan.
  changed() { renderVandaag(); renderWeekGrid(); loadFullState(); if (currentTab === 'planning') renderPlanningTab(); },
  onView() {
    const view = PFPlanDoel.view(), id = ((view && view.changes) || [])[0]?.id || '';
    PFTijd.loadLag(); // een bijgestuurd plan kan de agenda voorbij zijn
    const news = _planChangeId !== null && id !== _planChangeId;
    _planChangeId = id;
    if (news) loadUserData().then(renderVandaag);
    else if (currentTab === 'week' && S.data) renderWeekGrid();
    document.getElementById('plNoPlan').classList.toggle('hidden', !view || !!view.plan || !!S.data?.settings?.weekPattern);
  },
  openGoals() { showTab('planning'); window.scrollTo(0, 0); },
});

// AGN3: begintijd wijzigen en de melding als de agenda achterloopt (start-time.js).
PFTijd.init({
  api, today: _todayISO, weekDates: () => getWeekDates(S.currentWeekOffset),
  session: (date, idx) => S.data?.weekPlan?.[date]?.[idx] || null,
  saved(weekPlan) { applyLinkedPlan(weekPlan); PFPlanDoel.load(); },
  reload: () => loadUserData().then(renderVandaag),
});

// G7: doelkop (A-doel of doorlopend blok) met de bloktijdlijn uit
// engine.computeMacrocycle: één cel per week, kleur per fase, herstelweken
// licht, een blokgrens na elke herstelweek, doelen als markering. Geen eigen
// rekenwerk: fase, blokweek en herstel staan zo in de macrocyclusrij.
function renderPlanningGoalHead(d, ev, modeLbl) {
  const rows = d.macrocycle || [];
  const list = d.goalEvents || [];
  const anchor = ev ? list.find(e => e.priority === 'A' && e.date === ev.date) || null : null;
  const top = document.getElementById('plGoalTop');
  if (ev) {
    const prof = anchor ? PFGoalForm.profileSummary(anchor) : '';
    const meta = [_plDate(ev.date, true), anchor ? PL_EV_SPORT[anchor.sport] : null, prof || null].filter(Boolean).join(' · ');
    top.innerHTML = '<div class="pn-gh"><div class="pn-gh-t"><span class="pf-label" id="plGoalLbl">A-doel</span>' +
      '<div class="pn-gname">' + _plEsc(ev.name || 'Je A-doel') + '</div><div class="pn-gmeta">' + _plEsc(meta) + '</div></div>' +
      (d.weeksToEvent != null ? '<div class="pn-gcount"><b>' + d.weeksToEvent + '</b><small>' + (d.weeksToEvent === 1 ? 'week' : 'weken') + ' te gaan, deze week meegeteld</small></div>' : '') + '</div>';
  } else {
    top.innerHTML = '<div class="pn-gh"><div class="pn-gh-t"><span class="pf-label" id="plGoalLbl">Geen A-doel</span>' +
      '<div class="pn-gname">Doorlopend blok: ' + _plEsc(modeLbl.toLowerCase()) + '</div><div class="pn-gmeta">' +
      (d.mode.source === 'manual' ? 'Zelf ingesteld.' : 'Automatisch gekozen, want ' + _plEsc(d.mode.reason) + '.') +
      ' Met een A-doel bouwt de planner basis, opbouw, piek en taper naar die datum.</div></div>' +
      '<div class="pn-gcount"><b>' + rows.length + '</b><small>weken vooruit gepland</small></div></div>';
  }
  if (PFPlanDoel.hasPlan()) return;
  const tl = document.getElementById('plTimeline');
  if (!rows.length) { tl.innerHTML = ''; document.getElementById('plTlLegend').innerHTML = ''; return; }
  // Fasebalk: aaneengesloten weken met dezelfde fase.
  const segs = [];
  rows.forEach((r, i) => { const g = segs[segs.length - 1]; if (g && g.p === r.phase) g.n++; else segs.push({ p: r.phase, n: 1, i }); });
  const marks = {};
  list.filter(e => e.date >= d.today).forEach(e => {
    const i = rows.findIndex(r => r.week_start <= e.date && e.date < _plAddDays(r.week_start, 7));
    if (i >= 0) (marks[i] = marks[i] || []).push(e);
  });
  let lastM = -1;
  const cells = rows.map((r, i) => {
    const col = PL_PHASE[r.phase][1];
    const ph = PL_PHASE[r.phase][0];
    const evs = marks[i] || [];
    const [, m, dd] = r.week_start.split('-').map(Number);
    let mon = '';
    if (i === 0 || (m !== lastM && dd <= 7)) { mon = PL_MON[m - 1]; }
    lastM = m;
    const lbl = 'Week van ' + _plDate(r.week_start, true) + ': ' + ph.toLowerCase() +
      (r.post_event_recovery ? ', herstel na je A-doel' : r.is_deload ? ', herstelweek' : r.week_index ? ', blokweek ' + r.week_index : '') +
      evs.map(e => ', ' + e.priority + '-doel ' + (e.name || '')).join('') + (i === 0 ? ' (deze week)' : '');
    const newBlock = i > 0 && (rows[i - 1].is_deload || rows[i - 1].phase !== r.phase && (r.phase === 'taper' || r.phase === 'race_week'));
    return '<div class="pn-wk' + (r.is_deload || r.post_event_recovery ? ' is-deload' : '') + (i === 0 ? ' is-now' : '') + (newBlock ? ' is-block' : '') +
      '" role="listitem" aria-label="' + _plEsc(lbl) + '" title="' + _plEsc(lbl) + '">' +
      '<span class="pn-wk-ev">' + evs.map(e => '<em class="pn-ev pn-ev--' + e.priority.toLowerCase() + '">' + e.priority + '</em>').join('') + '</span>' +
      '<i style="background:var(' + col + ')"></i><span class="pn-wk-m">' + (i === 0 ? '<b>nu</b>' : mon) + '</span></div>';
  }).join('');
  const cols = ' style="grid-template-columns:repeat(' + rows.length + ',minmax(0,1fr))"';
  tl.innerHTML = '<div class="pn-tl-ph" aria-hidden="true"' + cols + '>' + segs.map(g => '<span style="grid-column:span ' + g.n + '"><i style="background:var(' + PL_PHASE[g.p][1] + ')"></i><em>' +
      (g.n >= 2 ? PL_PHASE[g.p][0] : '') + '</em></span>').join('') + '</div>' +
    '<div class="pn-tl-w" role="list" aria-label="Bloktijdlijn, ' + rows.length + ' weken"' + cols + '>' + cells + '</div>';
  const used = [...new Set(rows.map(r => r.phase === 'race_week' ? 'taper' : r.phase))];
  document.getElementById('plTlLegend').innerHTML = used.map(p => '<span><i style="background:var(' + PL_PHASE[p][1] + ')"></i>' +
      (p === 'taper' && rows.some(r => r.phase === 'race_week') ? 'Taper en raceweek' : PL_PHASE[p][0]) + '</span>').join('') +
    (rows.some(r => r.is_deload) ? '<span><i class="pn-lg-deload"></i>Herstelweek, nieuw blok erna</span>' : '');
}

function drawPlanningChart(svg) {
  const d = _plData;
  if (!svg || !d || !svg.clientWidth) return;
  const W = svg.clientWidth, narrow = W < 520, H = narrow ? 180 : 240;
  const top = 12, bot = 24, left = 34, right = 2, ch = H - top - bot;
  const all = [...(d.load.past || []).map(p => ({ w: p.week_start, v: p.tss, past: true })),
               ...(d.macrocycle || []).map(r => ({ w: r.week_start, v: r.endurance_tss_target, p: r.phase, dl: r.is_deload }))];
  if (!all.length) { svg.innerHTML = ''; return; }
  const n = all.length, slot = (W - left - right) / n, bw = Math.max(4, slot * (narrow ? 0.7 : 0.62));
  const raw = Math.max(...all.map(a => a.v), d.load.current.tss, 1);
  const step = raw > 800 ? 500 : raw > 300 ? 250 : 100;
  const max = Math.ceil(raw / step) * step;
  const y = v => top + ch - (v / max) * ch;
  const x = i => left + i * slot + (slot - bw) / 2;
  const bar = (x0, v, r) => { const yt = y(v), yb = top + ch; r = Math.min(r, bw / 2, yb - yt);
    return 'M' + x0 + ',' + yb + 'V' + (yt + r) + 'Q' + x0 + ',' + yt + ' ' + (x0 + r) + ',' + yt + 'H' + (x0 + bw - r) + 'Q' + (x0 + bw) + ',' + yt + ' ' + (x0 + bw) + ',' + (yt + r) + 'V' + yb + 'Z'; };
  let s = '';
  for (let g = step; g <= max; g += step) {
    if (narrow && (max / step) > 3 && g % (step * 2)) continue;
    s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + y(g) + '" y2="' + y(g) + '" style="stroke:var(--divider)" stroke-dasharray="2 4"/>' +
         '<text x="' + (left - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + '</text>';
  }
  s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + (top + ch) + '" y2="' + (top + ch) + '" style="stroke:var(--divider)"/>';
  // Fasen en doelen staan in de bloktijdlijn erboven (G7); hier alleen de staven.
  all.forEach((a, i) => {
    const col = a.past ? '--chart-alt' : PL_PHASE[a.p][1];
    s += '<path d="' + bar(x(i), a.v, 4) + '" style="fill:var(' + col + ')" opacity="' + (a.past ? 0.55 : a.dl ? 0.35 : 1) + '"><title>' +
      _plDate(a.w, true) + ': ' + (a.past ? 'gereden' : 'doel') + ' ' + a.v + ' TSS' + (a.dl ? ' (herstelweek)' : '') + '</title></path>';
  });
  // lopende week: gereden tot nu over het doel heen
  const ti = (d.load.past || []).length;
  if (d.macrocycle?.length) {
    const tx = x(ti);
    if (d.load.current.tss > 0) s += '<path d="' + bar(tx, Math.min(d.load.current.tss, max), 3) + '" style="fill:var(--text)"><title>Gereden deze week: ' + d.load.current.tss + ' TSS</title></path>';
    s += '<text x="' + (tx + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle" style="fill:var(--text);font-weight:700">nu</text>';
  }
  // maanden
  let lastM = -1;
  all.forEach((a, i) => { const [, m, dd] = a.w.split('-').map(Number);
    if (m !== lastM && dd <= 7) { lastM = m; if (Math.abs(i - ti) >= (narrow ? 2 : 1)) s += '<text x="' + (left + i * slot + 2) + '" y="' + (H - 6) + '">' + PL_MON[m - 1] + '</text>'; } });
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('height', H);
  svg.innerHTML = s;
  // Grafiek-tooltip: per week de waarden zoals planner/engine ze leveren
  if (window.PFChartTip) PFChartTip.attach(svg, { slot, y0: top - 4, y1: top + ch, points: all.map((a, i) => {
    const rows = [];
    if (a.past) rows.push({ label: 'Gereden', value: a.v + ' TSS', color: '--chart-alt' });
    else {
      rows.push({ label: 'Doel', value: a.v + ' TSS', color: PL_PHASE[a.p][1] });
      if (i === ti && d.load.current.tss > 0) rows.push({ label: 'Gereden tot nu', value: d.load.current.tss + ' TSS', color: '--text' });
    }
    return { x: x(i) + bw / 2, title: 'Week van ' + _plDate(a.w, true), rows,
      note: a.past ? null : PL_PHASE[a.p][0] + (a.dl ? ', herstelweek' : '') };
  }) });
}
function _plAddDays(iso, n) { return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }

// ── Week Planning ─────────────────────────────────────────────────────────────
function getWeekDates(offset=0) {
  const now = new Date();
  const dow = (now.getDay()+6)%7;
  const mon = new Date(now); mon.setDate(now.getDate()-dow+offset*7);
  return Array.from({length:7},(_,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);return d.toISOString().split('T')[0];});
}

function _shiftISO(iso, delta){ const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + delta); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
// ── Week-tab (M3) ─────────────────────────────────────────────────────────────
// Fase, blokweek, weekdoel, verdeling en onderbouwing komen uit de engine
// (fullState.trainingPlan.macrocycle), het fietsplafond uit
// engine.cyclingCeilingsForPlan (S.data.cyclingCeilings), compliance per sessie
// uit PFCompliance. Hier wordt niets berekend behalve opmaak en optellen.
const WK_DAYS = ['Ma','Di','Wo','Do','Vr','Za','Zo'];
const WK_MOD_COL = { cycling: '--accent2', running: '--chart-hr', strength: '--chart-cad', other: '--muted' };
const WK_CEIL_LBL = { legs_within_6h_before: 'voor been', legs_z2: 'been', legs_z3: 'herstel', before_b_event: 'voor B', after_event: 'na doel', before_c_event: 'voor C' };
const WK_MODEL_LBL = { pyramidal: 'Piramidaal', polarized: 'Gepolariseerd', 'threshold-heavy': 'Drempelzwaar', 'volume-only': 'Alleen volume', gemengd: 'Gemengd', 'mixed/onbekend': 'Gemengd' };
const WK_TONE_CHIP = { ok: 'pf-chip--ok', warn: 'pf-chip--warn', bad: 'pf-chip--bad', plan: '', extra: 'pf-chip--info' };
let _wkChartObs = null;

function _wkModality(s) {
  const t = s.type || '';
  if (t === 'cycling' || t === 'Ride' || t === 'VirtualRide') return 'cycling';
  if (t === 'running' || t === 'Run' || t === 'TrailRun') return 'running';
  if (s.split || /gym|kracht|weight|strength/i.test(t)) return 'strength';
  return 'other';
}
function _wkPlanTSS(s) { return Number(s.targetTSS || s.tss) || 0; }
// Hoogste zone van een duursessie: uit de blokken, of de gemiddelde zone van een vaste sessie.
function _wkMaxZone(s) {
  const blok = s.blokken || [];
  if (blok.length) return Math.max(...blok.map(b => _zoneIdx(b.zone) + 1));
  return s.zone ? _zoneIdx(s.zone) + 1 : 0;
}
function _wkCeiling(date) { return (S.data.cyclingCeilings || {})[date] || { maxZone: 5, reason: 'no_restriction' }; }
function _wkConflict(s, date) {
  if (_wkModality(s) !== 'cycling' || s.unplanned) return null;
  const c = _wkCeiling(date);
  const z = _wkMaxZone(s);
  return c.reason !== 'no_restriction' && !c.blocked && z > c.maxZone ? { zone: z, cap: c.maxZone } : null;
}
function _wkRow(monday) {
  return ((S.fullState && S.fullState.trainingPlan && S.fullState.trainingPlan.macrocycle) || []).find(r => r.week_start === monday) || null;
}

// Lokale dag van een Hevy-workout (start_time is UTC).
function _hevyDay(w) {
  const d = new Date(w.start_time);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// Krachttrainingen die niet in het plan staan. Ongeplande ritten zet de server zelf in weekPlan, kracht niet.
function _wkExtraGym(date) {
  const wp = S.data.weekPlan || {};
  const matched = new Set(Object.values(wp).flat().map(s => s && s.matchedWorkoutId).filter(Boolean));
  return (S.hevyWorkouts || []).filter(w => _hevyDay(w) === date && !matched.has(w.id));
}

// Weken die nog niet vaststaan komen uit het plan tot het doel (PLA4). Alleen om te
// tonen: ze gaan nooit in S.data.weekPlan, want dat wordt bewaard.
let _wkFc = null; // { monday, days, view }
function _wkForecast(dates) {
  const w = PFPlanDoel.forecastWeek(dates[0]);
  if (!w) return null;
  const view = PFPlanDoel.view();
  if (!_wkFc || _wkFc.monday !== dates[0] || _wkFc.view !== view) {
    const fc = _wkFc = { monday: dates[0], view, days: null };
    PFPlanDoel.week(dates[0]).then(days => { if (_wkFc === fc) { fc.days = days; renderWeekGrid(); } }).catch(() => { if (_wkFc === fc) _wkFc = null; });
  }
  return { ...w, days: _wkFc.days || {}, loading: !_wkFc.days };
}
function _wkPlan(dates) { const f = _wkForecast(dates); return f ? { ...f.days, ...(S.data.weekPlan || {}) } : S.data.weekPlan || {}; }

function renderWeekGrid() {
  if (!document.getElementById('weekGrid')) return;
  const dates = getWeekDates(S.currentWeekOffset);
  const t = today();
  const fc = _wkForecast(dates);
  const wp = _wkPlan(dates);
  document.getElementById('pmWeekCta')?.classList.toggle('hidden', !!S.data.settings?.weekPattern || Object.values(wp).some(l => (l || []).some(s => s.source === 'planner')));
  const row = _wkRow(dates[0]);
  const off = S.currentWeekOffset;

  // Optellen per week: compliance per sessie komt uit PFCompliance.
  const cnt = { ok: 0, warn: 0, bad: 0, missed: 0, plan: 0 };
  let planTSS = 0, doneTSS = 0, endPlanned = 0, endDone = 0, conflicts = 0;
  dates.forEach(d => (wp[d] || []).forEach(s => {
    const c = PFCompliance.sessionCompliance(s);
    const mod = _wkModality(s);
    if (c.tone === 'rest') return;
    if (c.tone in cnt) cnt[c.tone]++;
    if (s.missed) cnt.missed++;
    if (_wkConflict(s, d) && c.tone === 'plan') conflicts++;
    if (mod === 'cycling' || mod === 'running') {
      if (!s.unplanned) { planTSS += _wkPlanTSS(s); endPlanned++; }
      if (PFCompliance.isDone(s) || s.unplanned) { doneTSS += Number(s.actualTSS) || 0; if (!s.unplanned) endDone++; }
    }
  }));
  const executed = cnt.ok + cnt.warn + cnt.bad - cnt.missed;
  const total = cnt.ok + cnt.warn + cnt.bad + cnt.plan;
  const extra = dates.reduce((n, d) => n + _wkExtraGym(d).length + (wp[d] || []).filter(s => PFCompliance.sessionCompliance(s).tone === 'extra').length, 0);

  // Kop: datum, fase en blokweek alleen hier
  const start = new Date(dates[0] + 'T12:00:00'), end = new Date(dates[6] + 'T12:00:00');
  const phaseTxt = !row ? '' : row.phase === 'taper' ? ' · taper'
    : row.phase === 'race_week' ? ' · raceweek'
    : ' · ' + PL_PHASE[row.phase][0].toLowerCase() + (row.is_deload ? ', herstelweek' : row.week_index ? ', blokweek ' + row.week_index + ' van ' + (S.fullState.trainingPlan.cadence || '–') : '');
  document.getElementById('wkDate').textContent = 'Week ' + _isoWeekNum(start) + ' · ' + _plDate(dates[0]) + ' – ' + _plDate(dates[6], true) + phaseTxt;
  document.getElementById('wkNow').disabled = off === 0;
  document.getElementById('wkDaysTitle').textContent = off === 0 ? 'Deze week' : off < 0 ? 'Die week' : fc ? 'Verwachting' : 'Geplande week';

  // Oordeelkop (G3): één zin, zwaar het oordeel over plan tegen gedaan, licht
  // de toelichting. Alles deterministisch uit de compliance per sessie.
  const past = off < 0;
  let heavy, light;
  if (fc && total) {
    heavy = 'Verwachting voor deze week.';
    light = total + (total === 1 ? ' training' : ' trainingen') + ', beweegt mee met wat je doet. Een week vooraf staat de week vast.';
  } else if (fc && fc.loading) {
    heavy = 'Verwachting voor deze week.'; light = '';
  } else if (!total) {
    heavy = past ? 'In deze week stond niets in het plan.' : 'Er staat nog niets in het plan.';
    light = past ? '' : 'Vul je beschikbaarheid in en laat de planner de week maken.';
  } else if (!executed && !cnt.missed) {
    heavy = off > 0 ? 'Deze week staat klaar.' : extra ? extra + (extra === 1 ? ' training' : ' trainingen') + ' gedaan buiten het plan.' : 'Nog niets gedaan deze week.';
    light = (extra && off <= 0 ? 'Nog ' : '') + total + (total === 1 ? ' sessie' : ' sessies') + ' gepland.';
  } else {
    heavy = cnt.bad ? (past ? 'Die week liep niet volgens plan.' : 'Deze week wijkt af van het plan.')
      : cnt.warn ? (past ? 'Die week liep grotendeels op plan.' : 'Deze week loopt grotendeels op plan.')
      : (past ? 'Die week liep op plan.' : 'Deze week loopt op plan.');
    const parts = [];
    if (executed) parts.push(cnt.ok + ' van ' + executed + (executed === 1 ? ' sessie' : ' sessies') + ' binnen 20% van het plan');
    if (cnt.missed) parts.push(cnt.missed + ' gemist');
    if (cnt.plan) parts.push('nog ' + cnt.plan + ' te gaan');
    light = parts.join(', ') + '.';
  }
  document.getElementById('wkTitle').innerHTML = _plEsc(heavy) + (light ? ' <span class="pf-verdict__light">' + _plEsc(light.trim()) + '</span>' : '');
  // Chips alleen bij een waarschuwing
  document.getElementById('wkChips').innerHTML = conflicts
    ? '<span class="pf-chip pf-chip--warn">' + conflicts + (conflicts === 1 ? ' fietssessie gaat' : ' fietssessies gaan') + ' boven het plafond rond je beendag</span>' : '';

  // Waarom deze week: onderbouwing van de engine, geen AI. Als ankerglas,
  // samen met de vorm die zondag volgt als je het plan afmaakt.
  const fs = S.fullState || {};
  const m = fs.enduranceMetrics || fs.metrics || {};
  const tsb = off === 0 && typeof m.projectedWeekEndTSB === 'number' ? Math.round(m.projectedWeekEndTSB) : null;
  const tsbBand = PFLoadVerdict.projectedTsbBand(m, tsb);
  const tsbTxt = tsb == null ? null : (tsb > 0 ? '+' : tsb < 0 ? '−' : '') + Math.abs(tsb);
  const why = document.getElementById('wkWhy');
  why.classList.toggle('hidden', !row && tsb == null);
  if (row || tsb != null) {
    let txt = row ? _plEsc(row.rationale || '') : '';
    if (row && row.is_deload) txt += ' Herstelweek: minder volume en geen hoge intensiteit, zodat de opbouw van de vorige weken landt.';
    else if (row && (row.phase === 'taper' || row.phase === 'race_week')) txt += ' Taper: het volume gaat omlaag, de intensiteit blijft.';
    if (row && row.capped_by_hours) txt += ' Je urenbudget begrenst het weekdoel.';
    why.innerHTML = '<div class="pl-tile-h"><h2 class="pf-label">Waarom deze week</h2><small>planner, geen AI</small></div>' +
      (txt ? '<p class="wk-why-t">' + txt + '</p>' : '') +
      (tsb != null ? '<div class="wk-why-f"><span>' + PFTip.term('tsb', 'Vorm zondag', tsbTxt, tsbBand) + '</span><b>' + tsbTxt + '</b><small>' + (tsbBand ? tsbBand + ', ' : '') + 'als je het plan afmaakt</small></div>' : '');
  }

  // Kerncijfers als legenda in de kop van Belasting per dag (G3): de kleur
  // van het getal is de staaf. Week-TSS staat in de kop van de dagen.
  const zb = (fs.zoneBreakdown || []).find(z => z.week === dates[0]) || null;
  const sm = fs.strengthMetrics;
  const nl1 = v => String(Math.round(v / 100) / 10).replace('.', ',');
  const k = (lbl, val, col, sub) => '<span class="vd-k"><span class="vd-k-l">' + lbl + '</span><b' + (col ? ' style="color:var(' + col + ')"' : '') + '>' + val + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
  const kp = [k(PFTip.term('weekly_tss_target', 'Gedaan', Math.round(doneTSS), null), Math.round(doneTSS), '--accent2', 'van ' + Math.round(planTSS) + ' TSS gepland' + (endPlanned ? ' · ' + endDone + ' van ' + endPlanned + ' duursessies' : ''))];
  if (off === 0 && sm) {
    const g = sm.muscleGroups || {};
    const split = [['push', g.push], ['pull', g.pull], ['legs', g.lower_body]].filter(([, v]) => v && v.weeklyLoad > 0).map(([l, v]) => l + ' ' + nl1(v.weeklyLoad));
    kp.push(k(PFTip.term('strength_trend', 'Kracht', nl1(sm.weeklyLoad || 0) + ' t', sm.trend || 'stabiel'), nl1(sm.weeklyLoad || 0), '--chart-cad', 't' + (split.length ? ' · ' + split.join(' · ') : '')));
  }
  document.getElementById('wkKpis').innerHTML = kp.join('');
  document.getElementById('wkDaysSub').textContent = fc ? 'staat nog niet vast' : 'tik op een sessie voor details';
  // Verdeling: doel van de planner, of zoals gereden als er geen plan is
  const model = row ? (PL_DIST[row.distribution_model] || row.distribution_model) : zb ? (WK_MODEL_LBL[zb.model] || 'Gemengd') : null;
  document.getElementById('wkIntSub').innerHTML = model ? PFTip.term('week_model', model) + (row ? ', doel' : ', gereden') : 'laag / midden / hoog';

  // De week
  document.getElementById('weekGrid').innerHTML = dates.map((date, i) => {
    const sessions = wp[date] || [];
    const html = PFTijd.inOrder(sessions).map(({ s, i: si }) => _wkSession(s, date, si, !!fc)).join('') + _wkExtraGym(date).map(_wkGymDone).join('');
    return '<div class="wk-day' + (date === t ? ' is-today' : '') + (date < t ? ' is-past' : '') + '"><div class="wk-day-h">' + WK_DAYS[i] +
      '<b>' + new Date(date + 'T12:00:00').getDate() + '</b></div><div class="wk-day-s">' + (html || '<div class="wk-rest">Rust</div>') + '</div></div>';
  }).join('');

  // Fietsplafond: zone en uitleg (klasse, wanneer het opheft) komen uit de engine
  document.getElementById('wkCeil').innerHTML = dates.map((date, i) => {
    const c = _wkCeiling(date);
    const capped = c.reason !== 'no_restriction';
    return '<div class="pl-day' + (capped ? ' wk-capped' : '') + (date === t ? ' is-today' : '') + '"' + (capped && c.label ? ' title="' + _plEsc(c.label) + '"' : '') + '>' + WK_DAYS[i] +
      '<b>' + (c.blocked ? (c.label || 'doel').replace('-doel', '') : capped ? 'Z' + c.maxZone : 'vrij') + '</b>' + (c.blocked ? 'doel' : capped ? (WK_CEIL_LBL[c.reason] || '') : '') + '&nbsp;</div>';
  }).join('');
  const ceilRows = dates.map((date, i) => [WK_DAYS[i], _wkCeiling(date)]).filter(([, c]) => c.reason !== 'no_restriction' && c.label);
  document.getElementById('wkCeilWhy').innerHTML = ceilRows.length
    ? ceilRows.map(([d, c]) => '<div class="pl-row"><span>' + d + '</span><b>' + _plEsc(c.label) + '</b></div>').join('')
    : '<p class="pl-note">Geen beensessie of doel dat deze week je fietsintensiteit beperkt.</p>';

  // Intensiteit: doel (engine), gepland (blokken), gereden (engine.zoneBreakdown)
  const mix = computeWeekZoneMix(dates);
  const bars = [];
  if (row) bars.push(['Doel', row.distribution.low, row.distribution.mid, row.distribution.high]);
  if (mix.total > 0) bars.push(['Gepland', mix.low, mix.mid, mix.high]);
  if (zb && zb.totalMin) bars.push(['Gereden', zb.lowPct / 100, zb.midPct / 100, zb.highPct / 100]);
  document.getElementById('wkInt').innerHTML = bars.length ? bars.map(([l, lo, mi, hi]) => {
    const p = [lo, mi, hi].map(f => Math.round(f * 100));
    return '<div class="wk-int-row"><span>' + l + '</span><span class="wk-int-bar" role="img" aria-label="' + l + ': laag ' + p[0] + '%, midden ' + p[1] + '%, hoog ' + p[2] + '%">' +
      [['--chart-speed', lo], ['--chart-cad', mi], ['--chart-hr', hi]].filter(([, f]) => f > 0).map(([c, f]) => '<i style="flex:' + f + ';background:var(' + c + ')"></i>').join('') +
      '</span><b>' + p.join(' / ') + '</b></div>';
  }).join('') : '<p class="pl-note" style="margin:0">Geen duurtraining in deze week.</p>';

  _wkRenderAvail(dates);
  PFTijd.renderLag();
  const svg = document.getElementById('wkChart');
  _wkDrawChart(svg);
  if (!_wkChartObs) { _wkChartObs = new ResizeObserver(() => _wkDrawChart(svg)); _wkChartObs.observe(svg); }
}

// Alleen tonen: staat niet in weekPlan, dus ook geen sessiemenu.
function _wkGymDone(w) {
  const min = _hevyDurMin(w);
  return '<a class="wk-ses" href="/workout/' + encodeURIComponent(w.id || '') + '"><span class="wk-ses-top"><i class="wk-mod" style="background:var(' + WK_MOD_COL.strength + ')"></i>' +
    '<span class="pf-chip pf-chip--sm ' + WK_TONE_CHIP.extra + '">ongepland</span></span><span class="wk-ses-t">' + _plEsc(_acGymName(w)) + '</span>' +
    (min ? '<span class="wk-ses-d">' + min + ' min</span>' : '') + '</a>';
}

function _wkSession(s, date, si, forecast = false) {
  const mod = _wkModality(s);
  const c = PFCompliance.sessionCompliance(s);
  if (c.tone === 'rest') return '<div class="wk-rest">' + _esc(sesName(s)) + '</div>';
  const title = sesName(s), effort = PFSessionName.effort(s);
  const plan = _wkPlanTSS(s);
  const dur = s.duration || s.duur_min;
  const done = PFCompliance.isDone(s) || s.unplanned;
  const parts = [];
  if (done && (mod === 'cycling' || mod === 'running')) {
    const ad = s.actualDuration || dur;
    if (ad) parts.push(ad + ' min');
    if (s.actualTSS && plan && !s.unplanned) parts.push(Math.round(s.actualTSS) + ' van ' + plan + ' TSS');
    else if (s.actualTSS) parts.push(Math.round(s.actualTSS) + ' TSS');
  } else if (mod === 'cycling') {
    const main = (s.blokken || []).find(b => _zoneIdx(b.zone) >= 3) || null;
    // De herhalingen staan al in de naam, behalve bij een eigen titel.
    if (main && main.herhalingen > 1 && !title.includes('×')) parts.push(main.herhalingen + ' × ' + (main.duration || main.duur) + ' min');
    if (dur) parts.push(dur + ' min');
  } else {
    const ad = done ? (s.actualDuration || dur) : dur;
    if (ad) parts.push(ad + ' min');
  }
  if (PFTijd.time(s)) parts.unshift(PFTijd.time(s));
  if (effort) parts.push(effort.replace(' ', '\u00a0'));
  if (s.source === 'fixed') parts.push('vast');
  let chip;
  if (c.tone === 'plan') chip = plan ? plan + ' TSS' : 'gepland';
  else if (c.tone === 'extra') chip = 'ongepland';
  else if (s.missed) chip = 'gemist';
  else if (c.ratio == null) chip = 'gedaan';
  else if (c.tone === 'ok') chip = 'op plan';
  else { const p = Math.round((c.ratio - 1) * 100); chip = (p > 0 ? '+' : '−') + Math.abs(p) + '%'; }
  const conflict = _wkConflict(s, date);
  const chipHtml = '<span class="pf-chip pf-chip--sm ' + WK_TONE_CHIP[c.tone] + '">' + chip + '</span>' +
    (conflict && c.tone === 'plan' ? '<span class="pf-chip pf-chip--sm pf-chip--warn">boven Z' + conflict.cap + '-plafond</span>' : '');
  const label = WK_DAYS[(new Date(date + 'T12:00:00').getDay() + 6) % 7] + ': ' + (PFTijd.time(s) ? PFTijd.time(s) + ' ' : '') + title + ', ' + chip;
  if (forecast) return '<div class="wk-ses wk-ses--fc"><span class="wk-ses-top"><i class="wk-mod" style="background:var(' + WK_MOD_COL[mod] + ')"></i>' + chipHtml + '</span>' +
    '<span class="wk-ses-t">' + sesNameHtml(s) + '</span>' + (parts.length ? '<span class="wk-ses-d">' + _esc(parts.join(' · ')) + '</span>' : '') + '</div>';
  return '<button type="button" class="wk-ses" onclick="openWeekSession(\'' + date + '\',' + si + ')" aria-label="' + _plEsc(label) + '">' +
    '<span class="wk-ses-top"><i class="wk-mod" style="background:var(' + WK_MOD_COL[mod] + ')"></i>' + chipHtml + '</span>' +
    '<span class="wk-ses-t">' + sesNameHtml(s) + '</span>' + (parts.length ? '<span class="wk-ses-d">' + _esc(parts.join(' · ')) + '</span>' : '') + '</button>';
}

// Paneel met de oefeningen, een andere oefening, Hevy en het krachtschema (KR5, strength-plan.js).
window.PFKrachtSessie = (date, idx) => S.data?.weekPlan?.[date]?.[idx] || null;
function openKracht(date, idx) {
  const s = PFKrachtSessie(date, idx), hoofd = ['strength', 'hypertrophy'].includes(S.data?.goals?.mode);
  const duur = (S.data?.settings?.strengthChoice || {}).enduranceSessions === 0 ? null : S.data?.settings?.mainSport === 'running' ? 'lopen' : 'fietsen';
  PFKracht.open(date, idx, { naast: duur, hoofd, gedaan: !!s && (s.completionScore !== undefined || !!s.matchedWorkoutId || !!s.missed || date < today()) });
}

// Sessiemenu in plaats van een kruisje dat pas bij hover verschijnt.
async function openWeekSession(date, idx) {
  const s = S.data.weekPlan?.[date]?.[idx];
  if (!s) return;
  const actId = s.matchedActivityId || s.stravaId;
  const actions = [];
  if (actId) actions.push({ label: 'Rit openen', value: 'open' });
  else if (s.matchedWorkoutId) actions.push({ label: 'Workout openen', value: 'workout' });
  if (s.aiGenerated && s.blokken && s.blokken.length && !s.unplanned && !actId) actions.push({ label: 'Blokken bekijken', value: 'blocks' });
  if (s.type === 'strength') actions.push(s.strengthSource ? { label: 'Oefeningen bekijken', value: 'kracht' } : { label: 'Krachtschema kiezen', value: 'kracht' });
  if (PFTijd.canChange(s, date, today())) actions.push({ label: 'Begintijd wijzigen', value: 'tijd' });
  // WB2a: optionele RPE-tik na een uitgevoerde fiets- of loopsessie.
  const mod = _wkModality(s);
  const canRpe = (mod === 'cycling' || mod === 'running') && !s.missed && (s.completionScore !== undefined || s.unplanned);
  if (canRpe) actions.push({ label: s.rpe ? 'Zwaarte aanpassen (RPE ' + s.rpe + ')' : 'Hoe zwaar was het? (RPE)', value: 'rpe' });
  // WB5: harde fietssessie standaard buiten; per sessie "ik doe het binnen".
  const canEnv = mod === 'cycling' && (s.omgeving === 'buiten' || s.omgeving === 'binnen') && s.source !== 'fixed' &&
    !s.missed && !s.unplanned && s.completionScore === undefined && !actId && date >= today();
  if (canEnv) actions.push(s.omgeving === 'binnen' ? { label: 'Toch buiten doen', value: 'buiten' } : { label: 'Ik doe het binnen', value: 'binnen' });
  // Vaste sessies v2: een open vaste instantie verwijderen = alleen deze week overslaan.
  const fixedOpen = s.source === 'fixed' && s.fixedId && s.completionScore === undefined && !s.missed;
  actions.push(fixedOpen ? { label: 'Deze week overslaan', value: 'delete', danger: true } : { label: 'Verwijderen', value: 'delete', danger: true });
  const desc = sesName(s), effort = PFSessionName.effort(s);
  const dur = s.duration || s.duur_min;
  const dayLabel = new Date(date + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' });
  const why = (s.fixedAdjust ? ' · deze week ' + s.fixedAdjust.toZone + ' in plaats van ' + s.fixedAdjust.fromZone : '') +
    (canEnv ? ' · ' + (s.omgeving === 'binnen' ? 'binnen op de trainer' : 'buiten') + (s.workout && s.workout.naam ? ': ' + s.workout.naam : '') : '');
  const ex = s.execution;
  const EX_LABEL = { gehaald: 'gehaald', deels: 'deels gehaald', niet: 'niet gehaald' };
  const exText = ex ? '. Uitvoering: ' + (ex.totaal ? ex.gehaald + ' van ' + ex.totaal + ' herhalingen op doel, ' : '') + EX_LABEL[ex.uitkomst] +
    (ex.bron === 'score' ? ' (zonder vermogen of tempo per herhaling)' : '') : '';
  const choice = await openConfirm({ title: desc, message: dayLabel + (PFTijd.time(s) ? ' · ' + PFTijd.time(s) : '') + (dur ? ' · ' + dur + ' min' : '') + (effort ? ' · ' + effort : '') + why + exText + (fixedOpen ? '. Overslaan geldt alleen voor deze dag; de vaste sessie blijft.' : ''), actions });
  if (choice === 'open') navigateToActivity(actId);
  else if (choice === 'workout') navigateToWorkout(s.matchedWorkoutId);
  else if (choice === 'kracht') openKracht(date, idx);
  else if (choice === 'blocks') openAiSession(date, idx);
  else if (choice === 'rpe') setSessionRpe(date, idx);
  else if (choice === 'tijd') PFTijd.open(date, idx, '#weekGrid [onclick*="' + date + '\',' + idx + ')"]');
  else if (choice === 'binnen' || choice === 'buiten') setSessionEnvironment(date, idx, choice);
  else if (choice === 'delete') removeSession(date, idx, true);
}

// WB5: binnen of buiten. De server kiest er meteen een passend format bij.
async function setSessionEnvironment(date, idx, omgeving) {
  try {
    await api('/api/weekplan/' + date + '/' + idx + '/omgeving', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ omgeving }) });
    await loadUserData();
  } catch (err) { console.error('Omgeving opslaan mislukt:', err); }
}

// RPE 1-10 (Borg CR10-schaal). De server herrekent het workoutniveau.
async function setSessionRpe(date, idx) {
  const s = S.data.weekPlan?.[date]?.[idx];
  if (!s) return;
  const actions = Array.from({ length: 10 }, (_, i) => ({ label: String(i + 1), value: String(i + 1) }));
  if (s.rpe) actions.push({ label: 'Wissen', value: 'wis', danger: true });
  const choice = await openConfirm({ title: 'Hoe zwaar was het?', message: '1 is heel licht, 10 is maximaal. Optioneel; de planner gebruikt het om je niveau bij te stellen.', actions });
  if (!choice) return;
  try {
    await api('/api/weekplan/' + date + '/' + idx + '/rpe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rpe: choice === 'wis' ? null : Number(choice) }) });
    await loadUserData();
  } catch (err) { console.error('RPE opslaan mislukt:', err); }
}

function _wkDrawChart(svg) {
  if (!svg || !svg.clientWidth) return;
  const dates = getWeekDates(S.currentWeekOffset);
  const wp = _wkPlan(dates);
  const strDaily = (S.fullState && S.fullState.strengthDailyETL) || {};
  const t = today();
  const days = dates.map(d => {
    let p = 0, dn = 0;
    (wp[d] || []).forEach(s => {
      const mod = _wkModality(s);
      if (mod !== 'cycling' && mod !== 'running') return;
      if (!s.unplanned) p += _wkPlanTSS(s);
      if (PFCompliance.isDone(s) || s.unplanned) dn += Number(s.actualTSS) || 0;
    });
    return { p: Math.round(p), d: Math.round(dn), st: Math.round(strDaily[d] || 0) };
  });
  const W = svg.clientWidth, narrow = W < 520, H = narrow ? 190 : 230;
  const top = 18, bot = 24, left = 34, right = 2, ch = H - top - bot;
  const raw = Math.max(...days.map(x => Math.max(x.p, x.d)), 1);
  const step = raw > 300 ? 100 : raw > 120 ? 50 : 25;
  const max = Math.ceil(raw / step) * step;
  const smax = Math.max(...days.map(x => x.st), 1);
  const y = v => top + ch - (v / max) * ch, ys = v => top + ch - (v / smax) * ch * 0.5;
  const slot = (W - left - right) / 7, bw = Math.min(34, slot * 0.42), sw = Math.max(6, bw * 0.32);
  const bar = (x0, yt, w, r) => { const yb = top + ch; r = Math.min(r, w / 2, yb - yt);
    return 'M' + x0 + ',' + yb + 'V' + (yt + r) + 'Q' + x0 + ',' + yt + ' ' + (x0 + r) + ',' + yt + 'H' + (x0 + w - r) + 'Q' + (x0 + w) + ',' + yt + ' ' + (x0 + w) + ',' + (yt + r) + 'V' + yb + 'Z'; };
  let s = '';
  for (let g = step; g <= max; g += step) {
    if (narrow && (max / step) > 3 && g % (step * 2)) continue;
    s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + y(g) + '" y2="' + y(g) + '" style="stroke:var(--divider)" stroke-dasharray="2 4"/>' +
         '<text x="' + (left - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + '</text>';
  }
  s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + (top + ch) + '" y2="' + (top + ch) + '" style="stroke:var(--divider)"/>';
  days.forEach((x, i) => {
    const cx = left + i * slot + slot / 2, x0 = cx - bw / 2 - (x.st ? sw / 2 + 2 : 0);
    if (x.p) s += '<path d="' + bar(x0, y(x.p), bw, 4) + '" style="fill:var(--accent2)" opacity=".35"><title>Gepland ' + x.p + ' TSS</title></path>';
    if (x.d) s += '<path d="' + bar(x0, y(x.d), bw, 4) + '" style="fill:var(--accent2)"><title>Gedaan ' + x.d + (x.p ? ' van ' + x.p : '') + ' TSS</title></path>';
    if (x.st) s += '<path d="' + bar(x0 + bw + 4, ys(x.st), sw, 3) + '" style="fill:var(--chart-cad)"><title>Kracht ' + x.st + ' ETL</title></path>';
    s += '<text x="' + cx + '" y="' + (H - 6) + '" text-anchor="middle"' + (dates[i] === t ? ' style="fill:var(--text);font-weight:700"' : '') + '>' + WK_DAYS[i] + '</text>';
  });
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('height', H);
  svg.innerHTML = s;
  if (window.PFChartTip) PFChartTip.attach(svg, { slot, y0: top - 4, y1: top + ch, points: days.map((x, i) => ({
    x: left + i * slot + slot / 2, title: _plDate(dates[i], true) + (dates[i] === t ? ' (vandaag)' : ''),
    rows: [
      { label: 'Gepland', value: x.p ? x.p + ' TSS' : '–', color: x.p ? '--accent2' : null },
      { label: 'Gedaan', value: x.d ? x.d + ' TSS' : '–', color: x.d ? '--accent2' : null },
      x.st ? { label: 'Kracht', value: x.st + ' ETL', color: '--chart-cad' } : null,
    ] })) });
}

// ── Weekinvoer (PM1, schermen in week-editor.js) ────────────────────────────
// settings.weekPattern vult elke niet zelf ingevulde dag (availability.js).
// Doelen toont elke week, deze en volgende; Week de week die je bekijkt.
const HOUR_OPTIONS = Array.from({ length: 18 }, (_, i) => String(5 + i).padStart(2, '0') + ':00'); // vaste sessies
let _planEditor = null, _weekEditor = null, _weekSuggestion = null;

function _weekEditorData() {
  return {
    pattern: S.data?.settings?.weekPattern?.slots || null,
    suggestion: _weekSuggestion,
    day: date => S.availabilitySlots[date] || [],
    fixed: S.data?.patterns || [],
    fixedLabel: f => (f.modality === 'strength' ? f.hevyTitle || 'kracht ' + (FX_SPLIT_LABEL[f.split] || '').toLowerCase() : { cycling: 'fietsen', running: 'lopen' }[f.modality]),
  };
}

function _renderWeekEditors() {
  if (_planEditor) _planEditor.render();
  if (_weekEditor) _weekEditor.render();
}

const _weekActions = {
  async savePattern(slots) {
    const settings = { ...(S.data.settings || {}) };
    if (slots.length) settings.weekPattern = { ...(settings.weekPattern || {}), slots }; else delete settings.weekPattern;
    S.data.settings = settings;
    await _weekPost('/api/week-pattern', { slots }, 'PUT', (r, last) => { if (last && r.weekPattern) S.data.settings.weekPattern = r.weekPattern; });
    if (!slots.length) await _loadWeekSuggestion();
    // Het weekdoel hangt aan de uren van de vaste week.
    if (currentTab === 'planning' && !_weekPending) renderPlanningTab();
  },
  async saveDay(date, slots) {
    S.availabilitySlots[date] = slots;
    await _weekPost('/api/availability-slots', { date, slots });
  },
  async skipFixed(id, date, skip) {
    S.data.patterns = (S.data.patterns || []).map(f => (f.id !== id ? f
      : { ...f, skipDates: skip ? [...(f.skipDates || []), date] : (f.skipDates || []).filter(d => d !== date) }));
    await _weekPost('/api/fixed-sessions/' + encodeURIComponent(id) + '/skip', { date, skip }, 'POST',
      (r, last) => _fxApply(last ? r : { ...r, patterns: S.data.patterns }));
  },
  replan: week => generateWeekPlan(week),
};

// Eén opslag tegelijk, ook als Doelen en Week allebei openstaan. Pas na de laatste
// opslag komt de stand van de server terug op het scherm; eerder zou een oud
// antwoord een nieuwere wijziging overschrijven. Bij een fout laadt alles opnieuw.
let _weekQueue = Promise.resolve(), _weekPending = 0;
function _weekPost(url, body, method = 'POST', done = null) {
  _weekPending++;
  const p = _weekQueue.then(async () => {
    let failed = false;
    try {
      const r = await api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r && r.error) throw new Error(r.error);
      if (done) done(r, _weekPending === 1);
      return r;
    } catch (e) { failed = true; throw e; }
    finally {
      if (--_weekPending === 0) {
        if (failed) await loadUserData();
        await loadAvailabilitySlots();
        _renderWeekEditors();
      }
    }
  });
  _weekQueue = p.catch(() => {});
  return p;
}

async function _loadWeekSuggestion() {
  if (_weekSuggestion) return;
  try { _weekSuggestion = await api('/api/week-pattern/suggestion'); } catch { _weekSuggestion = null; }
}

async function renderPlanWeekEditor() {
  const el = document.getElementById('plWeek');
  if (!el) return;
  if (!S.data?.settings?.weekPattern) await _loadWeekSuggestion();
  if (_planEditor) return _planEditor.render();
  _planEditor = PFWeekEditor.mount(el, { tabs: true, monday: () => getWeekDates(0)[0], today, data: _weekEditorData, actions: _weekActions });
}

function _wkRenderAvail(dates) {
  const el = document.getElementById('wkAvail');
  if (!el) return;
  document.getElementById('wkAvailTile').classList.toggle('hidden', dates[6] < today());
  // De planner kan deze en volgende week plannen; verder vooruit vul je alleen je tijd in.
  const which = _wkPlannable();
  document.getElementById('btnGenCycling').classList.toggle('hidden', !which);
  document.getElementById('wkGenMsg').textContent = which ? 'De planner plant de rest van deze week opnieuw rond je tijd en vaste sessies.' : 'Je tijd wordt bewaard. Plannen kan voor deze en volgende week.';
  if (_weekEditor && _weekEditor.monday === dates[0]) return _weekEditor.render();
  const fresh = document.createElement('div');
  el.replaceChildren(fresh);
  _weekEditor = PFWeekEditor.mount(fresh, { tabs: false, monday: () => dates[0], today, data: _weekEditorData, actions: _weekActions });
  _weekEditor.monday = dates[0];
}

function _wkPlannable() { return { 0: 'deze', 1: 'volgende' }[S.currentWeekOffset] || null; }

function computeWeekZoneMix(dates) {

  const wp = _wkPlan(dates);
  let low = 0, mid = 0, high = 0;
  const bucketOf = (zoneKey) => {
    if (zoneKey === 'SS') return 'mid';            // sweetspot = Z3/mid (76-90% FTP)
    const zi = _zoneIdx(zoneKey);
    return zi <= 1 ? 'low' : zi === 2 ? 'mid' : 'high';
  };
  dates.forEach(d => (wp[d] || []).forEach(s => {
    if (!(s.blokken && s.blokken.length)) return;
    const isSweetspot = /sweet ?spot/i.test(s.title || s.titel || ''); // fallback voor oude plannen zonder _tssZone
    s.blokken.forEach(b => {
      const reps = b.herhalingen > 1 ? b.herhalingen : 1;
      const work = (b.duration || b.duur || 0) * reps;
      let zoneKey = b._tssZone || b.zone;
      if (!b._tssZone && isSweetspot && b.type === 'work') zoneKey = 'SS';
      const bk = bucketOf(zoneKey);
      if (bk === 'low') low += work; else if (bk === 'mid') mid += work; else high += work;
      if (b.herstelBlok) {
        const rm = (b.herstelBlok.duration || b.herstelBlok.duur || 0) * reps;
        const rk = bucketOf(b.herstelBlok._tssZone || b.herstelBlok.zone);
        if (rk === 'low') low += rm; else if (rk === 'mid') mid += rm; else high += rm;
      }
    });
  }));
  const total = low + mid + high;
  return total > 0 ? { low: low/total, mid: mid/total, high: high/total, total } : { low: 0, mid: 0, high: 0, total: 0 };
}

function openAddSessionChooser() {
  S.pendingSession = null;
  const dates = getWeekDates(S.currentWeekOffset);
  const dayNames = ['Ma','Di','Wo','Do','Vr','Za','Zo'];
  const modal = document.getElementById('modalOverlay');
  const title = document.getElementById('modalTitle');
  const body  = document.getElementById('modalBody');
  if (!modal || !title || !body) return;
  title.textContent = 'Sessie toevoegen';
  const dayOpts = dates.map((d,i) => `<option value="${d}">${dayNames[i]} ${new Date(d+'T12:00:00').getDate()}</option>`).join('');
  body.innerHTML = `
    <div class="fg" style="margin-bottom:12px"><label>Dag</label><select id="chDay">${dayOpts}</select></div>
    <div class="fg"><label>Type</label>
      <div class="pf-type-pick">
        <button type="button" onclick="openAddSession(document.getElementById('chDay').value,'gym')">${_sessionIconSvg('Gym')} Kracht</button>
        <button type="button" onclick="openAddSession(document.getElementById('chDay').value,'cycling')">${_sessionIconSvg('Ride')} Fiets</button>
        <button type="button" onclick="openAddSession(document.getElementById('chDay').value,'running')">${_sessionIconSvg('Run')} Hardlopen</button>
        <button type="button" onclick="openAddSession(document.getElementById('chDay').value,'custom')">${_sessionIconSvg('Rest')} Overig</button>
      </div>
    </div>`;
  modal.classList.remove('hidden');
}

function _esc(s){ return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function _isoWeekNum(d){ const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day + 3); const first = new Date(Date.UTC(t.getUTCFullYear(), 0, 4)); return 1 + Math.round(((t - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7); }

function changeWeek(dir) {
  S.currentWeekOffset = dir === 0 ? 0 : S.currentWeekOffset + dir;
  renderWeekGrid();
}

// ── Week availability ─────────────────────────────────────────────────────────
async function loadAvailabilitySlots() {
  const from = getWeekDates(0)[0];
  const to = _shiftISO(from, 62);
  try {
    const flat = await api(`/api/availability-slots?from=${from}&to=${to}`);
    const grouped = {};
    for (const s of flat) {
      (grouped[s.slot_date] ??= []).push(s);
    }
    for (const date in grouped) {
      grouped[date].sort((a, b) => (a.time_of_day || '').localeCompare(b.time_of_day || ''));
    }
    S.availabilitySlots = grouped;
  } catch {}
  finally { _slotsLoaded(); }
}

// Plant deze of volgende week opnieuw. Zelfde route als de automatische runs; de
// server levert het complete weekplan niet terug, dus daarna opnieuw laden.
async function generateWeekPlan(week) {
  await _weekQueue; // eerst alles bewaren wat nog onderweg is
  const result = await api('/api/weekplan/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week }) });
  if (result.error) throw new Error(result.error);
  await loadUserData();
  PFPlanDoel.load();
  const n = (result.sessions || []).length;
  return n ? n + (n === 1 ? ' sessie' : ' sessies') + ' gepland.' : result.message || 'Geen nieuwe sessies: er is geen vrije tijd meer in deze week.';
}

async function replanWeek() {
  const btn = document.getElementById('btnGenCycling');
  const msg = document.getElementById('wkGenMsg');
  btn.disabled = true;
  msg.textContent = 'Plannen…';
  let text;
  try { text = await generateWeekPlan(_wkPlannable() || 'deze'); }
  catch (e) { text = 'Plannen mislukt: ' + e.message; }
  msg.textContent = text;
  btn.disabled = false;
}

// ── AI session modal ──────────────────────────────────────────────────────────
const ZONE_COLORS = { Z1:'#93C5FD', Z2:'#3B82F6', Z3:'#F59E0B', Z4:'#EF4444', Z5:'#7C3AED' };

function isNewFormatBlock(b) { return b.duration !== undefined || b.wattMin !== undefined; }

function blockTotalDuration(b) {
  const workDur = b.duration || b.duur || 0;
  const reps    = b.herhalingen || 1;
  const recovDur = b.herstelBlok?.duration || 0;
  return reps * (workDur + recovDur);
}

function blockColor(zone) { return ZONE_COLORS[zone] || '#888888'; }

function renderAiModal() {
  const s = S.editingAiSession?.session;
  if (!s) return;
  const blocks = S.editingAiSession.blocks;
  const newFormat = blocks.length > 0 && isNewFormatBlock(blocks[0]);

  // Show/hide editor vs detail controls
  document.getElementById('aiEditorControls').style.display = newFormat ? 'none' : '';
  document.getElementById('aiDetailClose').style.display    = newFormat ? '' : 'none';

  if (newFormat) {
    // ── New-format detail view ────────────────────────────────────────────────
    const totalMin = blocks.reduce((sum, b) => sum + blockTotalDuration(b), 0);
    const tss  = s.targetTSS || s.tss || null;
    const date = S.editingAiSession.date || '';

    document.getElementById('aiSessTitle').textContent = sesName(s);
    document.getElementById('aiSessMeta').textContent  =
      `${date ? fmtD(date, true) : ''} · ${totalMin}min${typeof tss === 'number' ? ` · ${tss} TSS` : ''}`;
    document.getElementById('aiSessTotals').textContent = '';
    document.getElementById('aiSessReden').innerHTML = s.adjustedReason
      ? `<span class="adjusted-reason-banner">↻ Bijgestuurd: ${s.adjustedReason}</span>` : '';

    // Workout-profile timeline (height = intensity, width = duration, bars from bottom)
    const bar = document.getElementById('aiBlockBar');
    bar.className = 'cyc-timeline';

    const ZONE_PCT = { Z1:20, Z2:40, Z3:65, Z4:85, Z5:100 };

    // maxWatt across all blocks + herstelBlokken
    let maxWatt = 0;
    blocks.forEach(b => {
      const w = b.wattMax || b.wattMin || 0;
      if (w > maxWatt) maxWatt = w;
      if (b.herstelBlok) {
        const hw = b.herstelBlok.wattMax || b.herstelBlok.wattMin || 0;
        if (hw > maxWatt) maxWatt = hw;
      }
    });

    // Unroll herhalingen: werk · herstel · werk · herstel · werk (last herstel omitted)
    const flatBars = [];
    blocks.forEach(b => {
      const reps     = b.herhalingen || 1;
      const workDur  = b.duration || 0;
      const recovDur = b.herstelBlok?.duration || 0;
      for (let i = 0; i < reps; i++) {
        flatBars.push({ dur: workDur, zone: b.zone, wMin: b.wattMin, wMax: b.wattMax, label: b.type || 'werk', isRecov: false });
        if (b.herstelBlok && i < reps - 1) {
          const hb = b.herstelBlok;
          flatBars.push({ dur: recovDur, zone: hb.zone, wMin: hb.wattMin, wMax: hb.wattMax, label: 'herstel', isRecov: true });
        }
      }
    });

    const totalBarMin = flatBars.reduce((s, fb) => s + fb.dur, 0) || 1;

    function barHeight(fb) {
      if (maxWatt > 0 && (fb.wMin || fb.wMax)) {
        const avg = ((fb.wMin || 0) + (fb.wMax || fb.wMin || 0)) / 2;
        return Math.min(100, Math.max(10, Math.round(avg / maxWatt * 100)));
      }
      return ZONE_PCT[fb.zone] || 20;
    }

    bar.innerHTML = flatBars.map(fb => {
      const widthPct  = (fb.dur / totalBarMin * 100).toFixed(2);
      const heightPct = barHeight(fb);
      const col       = ZONE_COLORS[fb.zone] || '#888';
      const wattTip   = (fb.wMin && fb.wMax) ? ` · ${fb.wMin}–${fb.wMax}W` : '';
      const tooltip   = fb.isRecov
        ? `herstel · ${fb.zone} · ${fb.dur}min`
        : `${fb.zone}${wattTip} · ${fb.dur}min`;
      const showLabel = parseFloat(widthPct) > 8 && !fb.isRecov;
      const labelHtml = showLabel
        ? `<span class="cyc-bar-label">${fb.label} ${fb.dur}min</span>`
        : '';
      return `<div class="cyc-bar" style="width:${widthPct}%;height:${heightPct}%;background:${col}" title="${tooltip}">${labelHtml}</div>`;
    }).join('');

    // Detail list
    const list = document.getElementById('aiBlockList');
    list.innerHTML = blocks.map(b => {
      const workDur = b.duration || 0;
      const reps    = b.herhalingen || 1;
      const wattTxt = (b.wattMin && b.wattMax) ? ` · ${b.wattMin}–${b.wattMax}W` : '';
      const prefix  = reps > 1 ? `${reps}× ` : '';
      const col     = ZONE_COLORS[b.zone] || '#888';
      let html = `<div class="cyc-detail-row">
        <div class="cyc-dot" style="background:${col}"></div>
        <span><strong>${prefix}${b.wandelen ? 'wandelen' : b.type || 'blok'}</strong> · ${String(workDur).replace('.', ',')}min · ${b.opGevoel && !b.wandelen ? _plEsc(b.structuur) : b.zone + wattTxt}</span>
      </div>`;
      if (b.herstelBlok) {
        const hb   = b.herstelBlok;
        const hCol = ZONE_COLORS[hb.zone] || '#888';
        const hW   = (hb.wattMin && hb.wattMax) ? ` · ${hb.wattMin}–${hb.wattMax}W` : '';
        html += `<div class="cyc-detail-row cyc-detail-recovery">
          <div class="cyc-dot" style="background:${hCol}"></div>
          <span>↳ ${hb.wandelen ? 'wandelen' : 'herstel'} · ${String(hb.duration).replace('.', ',')}min · ${hb.zone}${hW}</span>
        </div>`;
      }
      return html;
    }).join('');

  } else {
    // ── Old-format editor ─────────────────────────────────────────────────────
    const totalMin = blocks.reduce((sum, b) => sum + (b.duur || 0), 0);

    document.getElementById('aiSessTitle').textContent = s.titel || 'AI Sessie';
    document.getElementById('aiSessMeta').textContent  = `${s.zone||'–'} · ${totalMin}min`;
    document.getElementById('aiSessTotals').textContent = `Totaal: ${totalMin} min`;
    document.getElementById('aiSessReden').textContent  = s.reden ? `ℹ️ ${s.reden}` : '';

    const bar = document.getElementById('aiBlockBar');
    bar.className = 'block-bar';
    bar.innerHTML = blocks.map((b, bi) => {
      const pct = totalMin > 0 ? (b.duur / totalMin * 100).toFixed(1) : 0;
      const col = b.kleur || blockColor(b.zone);
      return `<div class="block-seg" style="width:${pct}%;background:${col}" title="${b.naam} (${b.duur}min, ${b.zone})" onclick="focusBlockEditor(${bi})">${pct > 8 ? b.naam : ''}</div>`;
    }).join('');

    const list = document.getElementById('aiBlockList');
    list.innerHTML = blocks.map((b, bi) => `
      <div class="block-editor" id="blk-${bi}">
        <div class="block-editor-row">
          <div style="width:12px;height:12px;border-radius:3px;background:${b.kleur||blockColor(b.zone)};flex-shrink:0"></div>
          <input style="flex:1;min-width:80px;font-size:12px;padding:4px 7px" value="${b.naam}" onchange="updateBlock(${bi},'naam',this.value)">
          <input type="number" min="1" max="180" style="width:52px;font-size:12px;padding:4px 6px" value="${b.duur}" onchange="updateBlock(${bi},'duur',+this.value)">
          <span style="font-size:11px;color:var(--muted)">min</span>
          <select style="font-size:12px;padding:4px 6px" onchange="updateBlock(${bi},'zone',this.value)">
            ${['Z1','Z2','Z3','Z4','Z5'].map(z=>`<option ${b.zone===z?'selected':''}>${z}</option>`).join('')}
          </select>
          <button class="btn btn-secondary btn-sm" style="padding:2px 7px;font-size:11px" onclick="duplicateBlock(${bi})" title="Dupliceren">×2</button>
          <button class="btn btn-danger" style="font-size:14px" onclick="removeBlock(${bi})" title="Verwijderen">×</button>
        </div>
      </div>`).join('');
  }
}

function focusBlockEditor(bi) {
  document.getElementById('blk-'+bi)?.scrollIntoView({ behavior:'smooth', block:'nearest' });
}

function updateBlock(bi, field, value) {
  S.editingAiSession.blocks[bi][field] = value;
  if (field === 'zone') S.editingAiSession.blocks[bi].kleur = blockColor(value);
  renderAiModal();
}

function duplicateBlock(bi) {
  const copy = { ...S.editingAiSession.blocks[bi] };
  S.editingAiSession.blocks.splice(bi + 1, 0, copy);
  renderAiModal();
}

function removeBlock(bi) {
  if (S.editingAiSession.blocks.length <= 1) return;
  S.editingAiSession.blocks.splice(bi, 1);
  renderAiModal();
}

function addAiBlock() {
  S.editingAiSession.blocks.push({ naam: 'Blok', duur: 10, zone: 'Z2', kleur: blockColor('Z2') });
  renderAiModal();
}

function openAiSession(date, idx) {
  const s = S.data.weekPlan?.[date]?.[idx];
  if (!s) return;
  const blocks = JSON.parse(JSON.stringify(s.blokken || []));
  S.editingAiSession = { date, idx, session: s, blocks, originalBlocks: JSON.parse(JSON.stringify(blocks)) };
  document.getElementById('aiSessionOverlay').classList.remove('hidden');
  renderAiModal();
}

async function saveAiSession() {
  const { date, idx, session, blocks } = S.editingAiSession;
  const updated = { ...session, blokken: blocks, duur_min: blocks.reduce((s,b)=>s+(b.duur||b.duration||0),0) };
  const weekPlan = { ...(S.data.weekPlan||{}) };
  const daySessions = [...(weekPlan[date]||[])];
  daySessions[idx] = updated;
  weekPlan[date] = daySessions;
  const res = await saveDataPartial({ weekPlan });
  S.data.weekPlan = res?.weekPlan || weekPlan;
  renderWeekGrid();
  document.getElementById('aiSessionOverlay').classList.add('hidden');
  S.editingAiSession = null;
}

function resetAiSession() {
  S.editingAiSession.blocks = JSON.parse(JSON.stringify(S.editingAiSession.originalBlocks));
  renderAiModal();
}

function closeAiSession(e) {
  if (e && e.target !== document.getElementById('aiSessionOverlay')) return;
  document.getElementById('aiSessionOverlay').classList.add('hidden');
  S.editingAiSession = null;
}

function openAddSession(date, type) {
  S.pendingSession = { date, type };
  const modal = document.getElementById('modalOverlay');
  const title = document.getElementById('modalTitle');
  const body = document.getElementById('modalBody');

  const typeLabels = { gym:'🏋️ Gym toevoegen', cycling:'🚴 Wielrennen toevoegen', running:'🏃 Hardlopen toevoegen', custom:'✏️ Overig toevoegen' };
  title.textContent = typeLabels[type]||'Sessie toevoegen';

  let html = '';
  if (type === 'gym') {
    html = `<div class="fg" style="margin-bottom:10px">
      <label for="mSplit">Workout</label>
      <select id="mSplit" onchange="syncWorkoutNote('mSplit')"></select>
      <small class="pl-note" id="mSplitNote" aria-live="polite"></small>
    </div>`;
  } else if (type === 'custom') {
    html = `<div class="fg" style="margin-bottom:10px"><label>Omschrijving</label><input type="text" id="mDesc" placeholder="Bijv. Zwemmen, Yoga, Roeien..."></div>`;
  }
  html += `<div class="fg"><label>Beschikbare tijd (minuten)</label><input type="number" id="mDur" value="${type==='cycling'?90:type==='running'?45:60}" min="10" max="360"></div>`;
  body.innerHTML = html;
  if (type === 'gym') fillWorkoutSelect('mSplit');
  modal.classList.remove('hidden');
}

async function confirmSession() {
  if (!S.pendingSession) return;
  const { date, type } = S.pendingSession;
  const dur = parseInt(document.getElementById('mDur').value)||60;
  const session = { type, duration: dur };

  if (type === 'gym') {
    Object.assign(session, workoutFields('mSplit'));
    // De engine (overreachingadvies) leest de losse split met hoofdletter.
    if (session.split) session.split = FX_SPLIT_LABEL[session.split];
    else session.title = /^kracht/i.test(session.hevyTitle) ? session.hevyTitle : 'Kracht ' + session.hevyTitle;
  }
  if (type === 'custom') session.description = document.getElementById('mDesc')?.value||'';

  const weekPlan = { ...(S.data.weekPlan||{}) };
  weekPlan[date] = [...(weekPlan[date]||[]), session];
  // De server kan de sessie meteen aan een gedane training koppelen.
  const res = await saveDataPartial({ weekPlan });
  S.data.weekPlan = res?.weekPlan || weekPlan;
  renderWeekGrid();
  closeModal();
}

async function removeSession(date, idx, confirmed = false) {
  const s = S.data.weekPlan?.[date]?.[idx];
  if (!s) return;
  if (confirmed) {
    try { await api(`/api/weekplan/${date}/${idx}`, { method: 'DELETE' }); await loadUserData(); }
    catch (err) { console.error('removeSession mislukt:', err); }
    return;
  }
  const desc = sesName(s);
  const dur  = s.duration || s.duur_min;
  const dayLabel = new Date(date + 'T12:00:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' });
  const choice = await openConfirm({
    title:   'Sessie verwijderen',
    message: `${dayLabel}${dur ? ' · ' + dur + ' min' : ''}: ${desc}`,
    actions: [{ label: 'Verwijderen', value: 'delete', danger: true }],
  });
  if (!choice) return;
  try {
    await api(`/api/weekplan/${date}/${idx}`, { method: 'DELETE' });
    await loadUserData();
  } catch (err) { console.error('removeSession mislukt:', err); }
}

function closeModal(e) {
  if (e && e.target !== document.getElementById('modalOverlay')) return;
  document.getElementById('modalOverlay').classList.add('hidden');
  S.pendingSession = null;
}

// ── Actions ───────────────────────────────────────────────────────────────────
async function saveDataPartial(partial) {
  const res = await api('/api/data', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(partial) });
  S.data = { ...S.data, ...partial };
  if (res && res.ftpSettings) Object.assign(S.data.settings, res.ftpSettings);
  if (res && res.cyclingCeilings) S.data.cyclingCeilings = res.cyclingCeilings;
  return res;
}

async function saveGoals() {
  const goals = { mode:document.getElementById('gMode').value, primary:document.getElementById('gPrimary').value, weightTarget:document.getElementById('gWeight').value, weightTargetDate:document.getElementById('gWeightDate').value || null, timeline:document.getElementById('gTimeline').value, notes:document.getElementById('gNotes').value };
  const wl = parseFloat(document.getElementById('sWeightLoss')?.value);
  const kc = parseFloat(document.getElementById('gKcal')?.value);
  const nextSettings = { ...(S.data.settings || {}) };
  if (Number.isFinite(wl) && wl > 0) nextSettings.targetWeightLossPerWeek = wl;
  // Voedingsfase: nieuwe fase zonder datum begint vandaag.
  const ph = document.getElementById('gPhase')?.value || null;
  let phSince = document.getElementById('gPhaseSince')?.value || null;
  if (ph && !phSince) phSince = today();
  if (ph && ph !== (S.data.settings || {}).nutritionPhase && phSince === (S.data.settings || {}).nutritionPhaseSince) phSince = today();
  nextSettings.nutritionPhase = ph;
  nextSettings.nutritionPhaseSince = ph ? phSince : null;
  // Leeg veld = geen kcal-doel; dan levert de engine ook geen macrodoelen.
  nextSettings.targetKcalPerDay = Number.isFinite(kc) && kc > 0 ? Math.round(kc) : null;
  await saveDataPartial({ goals, settings: nextSettings });
  const b = document.getElementById('btnGoals');
  b.textContent='✓ Opgeslagen'; b.className='btn btn-success mt-3';
  setTimeout(()=>{b.textContent='Doelen opslaan';b.className='btn btn-primary mt-3';},2000);
  if (currentTab === 'planning') renderPlanningTab();
}

// ── Drempeltempo ─────────────────────────────────────────────────────────────
// UI werkt in mm:ss per km, opslag in sec/km omdat engine.js daarop rekent
// (computeRunningLoad: ftpSpeed = 1000 / thresholdPace). Pure functies.
// Retour: null bij lege invoer, NaN bij ongeldige invoer, anders integer sec/km.
function parsePaceToSec(str) {
  const s = String(str ?? '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2}):([0-5]\d)$/);
  if (!m) return NaN;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function formatSecToPace(sec) {
  if (sec == null || !isFinite(sec)) return '';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Eén Opslaan voor het drempelpaneel van Instellingen (M8): LTHR, drempeltempo,
// FTP-terugval, max hartslag, vermogenszones en de onbetrouwbare-vermogensperiode.
// settings.hrZones (%HRmax) wordt bij opslaan op null gezet (de server merget
// settings ondiep, dus weglaten wist hem niet): engine.js gebruikt hem nergens,
// hartslagzones komen uit LTHR (engine.hrZoneBounds, Friel).
async function saveStDrempels() {
  const msg = document.getElementById('runSettingsMsg');
  const fout = (t) => { msg.className = 'alert alert-error'; msg.textContent = t; msg.classList.remove('hidden'); };
  msg.classList.add('hidden');
  const sec = parsePaceToSec(document.getElementById('sThresholdPace').value);
  if (Number.isNaN(sec)) return fout('Ongeldig tempo. Gebruik mm:ss per kilometer, bijvoorbeeld 4:45.');
  if (sec !== null && (sec < 150 || sec > 600)) return fout('Drempeltempo moet tussen 2:30 en 10:00 per kilometer liggen.');
  const lthrRaw = parseInt(document.getElementById('setting-lthr').value);
  if (Number.isFinite(lthrRaw) && (lthrRaw < 100 || lthrRaw > 220)) return fout('LTHR fiets moet tussen 100 en 220 bpm liggen.');
  const lthrRunRaw = parseInt(document.getElementById('setting-lthr-run').value);
  if (Number.isFinite(lthrRunRaw) && (lthrRunRaw < 100 || lthrRunRaw > 220)) return fout('LTHR hardlopen moet tussen 100 en 220 bpm liggen.');
  const def = powerZonePct({});
  const zv = ['sZ1','sZ2','sZ3','sZ4'].map((id, i) => parseInt(document.getElementById(id).value) || def[i]);
  if (!zv.every((v, i) => i === 0 || v > zv[i - 1])) return fout('Zonegrenzen moeten oplopen: Z1 lager dan Z2, Z2 lager dan Z3, Z3 lager dan Z4.');
  const hrMaxRaw = parseInt(document.getElementById('sHrMax').value);
  const settings = {
    ...(S.data.settings || {}),
    lthr: Number.isFinite(lthrRaw) ? lthrRaw : null,
    lthrRun: Number.isFinite(lthrRunRaw) ? lthrRunRaw : null,
    thresholdPace: sec,
    ftp: parseInt(document.getElementById('sFtp').value) || null,
    hrMax: Number.isFinite(hrMaxRaw) ? hrMaxRaw : null,
    zones: { z1: zv[0], z2: zv[1], z3: zv[2], z4: zv[3] },
    unreliablePowerStart: document.getElementById('sPwrStart').value,
    unreliablePowerEnd: document.getElementById('sPwrEnd').value,
    hrZones: null,
  };
  const btn = document.getElementById('btnSaveDrempels');
  btn.disabled = true;
  try {
    await saveDataPartial({ settings, ftpConfirmed: document.getElementById('sFtpConfirm').checked });
    window._admSettings = settings;
    closeStSheet();
    await loadFullState();
    renderInstellingenTab();
  } catch (e) {
    fout('Opslaan mislukt: ' + e.message);
  } finally { btn.disabled = false; }
}

async function saveSettingsKracht() {
  const existing = S.data.settings || {};
  const settings = { ...existing, defaultRPE: parseFloat(document.getElementById('sDefaultRPE').value)||7.5 };
  await saveDataPartial({ settings });
  closeStSheet();
  renderInstellingenTab();
}

async function saveSettingsAlerts() {
  const existing = S.data.settings || {};
  const alerts = { tsbWarn: parseInt(document.getElementById('sTsbWarn').value)||-20, tsbCrit: parseInt(document.getElementById('sTsbCrit').value)||-30, acwrWarn: parseFloat(document.getElementById('sAcwrWarn').value)||1.3, acwrCrit: parseFloat(document.getElementById('sAcwrCrit').value)||1.5, monotonyWarn: parseFloat(document.getElementById('sMonoWarn').value)||2.0 };
  const settings = { ...existing, alerts };
  await saveDataPartial({ settings });
  closeStSheet();
  renderInstellingenTab();
}

function showSaved(btnId, origText, origClass) {
  const b = document.getElementById(btnId);
  if (!b) return;
  b.textContent = '✓ Opgeslagen'; b.className = 'btn btn-success mt-3 btn-sm';
  setTimeout(() => { b.textContent = origText; b.className = origClass; }, 2000);
}

async function recalibrate() {
  const btn = document.getElementById('btnRecalibrate');
  btn.textContent = 'Bezig...'; btn.disabled = true;
  try {
    const r = await api('/api/calibration/recompute', { method: 'POST' });
    renderCalibrationInfo(r);
  } catch(e) {
    document.getElementById('calibrationInfo').textContent = 'Mislukt: ' + e.message;
  }
  btn.textContent = 'Opnieuw berekenen'; btn.disabled = false;
}

function renderCalibrationInfo(r) {
  const el = document.getElementById('calibrationInfo');
  if (!el || !r) return;
  el.innerHTML = calibrationInfoHtml(r);
}

// Kalibratie-kaart (Instellingen). engine.computeCalibrationFactor geeft pas een
// mediaan vanaf 3 ritten met vermogensmeter; daaronder is de factor de standaard
// 1,0. Oudere of lege opgeslagen kalibraties hebben soms geen count.
function calibrationInfoHtml(r) {
  const count = Number.isFinite(Number(r && r.count)) ? Number(r.count) : 0;
  if (count <= 0) {
    return '<div class="pl-empty">Nog geen ritten met vermogensmeter. Tot er minstens 3 zijn, zet PeakForm Strava-inspanning om naar TSS met de standaardfactor 1,00.</div>';
  }
  const f = Number(r.factor);
  const big = `<span class="st-big">${Number.isFinite(f) ? f.toFixed(2).replace('.', ',') : '–'}</span>`;
  if (count < 3) {
    return `<div class="st-cal">${big}<span class="pf-chip pf-chip--sm pf-chip--warn">onvoldoende data</span></div>
    <p class="pl-note" style="margin-top:0">${count} van minimaal 3 ritten met vermogensmeter. Tot dan geldt de standaardfactor voor ritten zonder vermogen.</p>`;
  }
  const chip = r.reliable
    ? '<span class="pf-chip pf-chip--sm pf-chip--ok">betrouwbaar</span>'
    : '<span class="pf-chip pf-chip--sm pf-chip--warn">onvoldoende data</span>';
  return `<div class="st-cal">${big}${chip}</div>
    <p class="pl-note" style="margin-top:0">Mediaan over ${count} ritten met vermogensmeter. Zet Strava-inspanning om naar TSS voor ritten zonder vermogen.</p>`;
}

// ── Voeding-tab (M7) ──────────────────────────────────────────────────────────
// Elke voedingswaarde komt uit product maal hoeveelheid (engine.foodEntryNutrients
// via GET /api/food-log); de frontend rekent geen kcal of macro's uit. Het
// 7-dagenoordeel, de macrodoelen en het voedingsdeel van readiness komen uit
// GET /api/nutrition/overview (engine). Diner plant en logt Pieter in het
// kookboek: die regels zijn hier alleen-lezen.
const NU_KOOKBOEK_URL = 'https://kookboek-robin-en-pieter.up.railway.app';
// 'during' (tijdens training) staat alleen in de keuze als de API het moment
// voor deze dag meelevert (canon:VOE-12).
const NU_PF_MEALS = ['breakfast', 'snack', 'lunch', 'bedtime', 'during'];
const nuPfMealsOfDay = () => NU_PF_MEALS.filter(k => k !== 'during' || (_nu.day?.meals || []).some(m => m.key === 'during'));
const NU_DAY = ['zo','ma','di','wo','do','vr','za'];
const NU_COL = { kcal: '--chart-speed', protein: '--z4', carbs: '--chart-cad', fat: '--chart-hr' };
const _nu = { date: null, day: null, overview: null, why: '', recent: [], range: 14, sel: null, chartObs: null, sheet: null, searchSeq: 0, stateTimer: null };

const nuNl = (v, dec = 0) => (v == null || !Number.isFinite(Number(v))) ? '–'
  : Number(v).toLocaleString('nl-NL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const nuDt = iso => { const d = new Date(iso + 'T12:00:00Z'); return { wd: NU_DAY[d.getUTCDay()], d: d.getUTCDate(), m: PL_MON[d.getUTCMonth()] }; };
const nuDateOf = () => _nu.date || today();
const nuIsToday = () => nuDateOf() === today();
const nuMealLabel = key => (_nu.day?.meals || []).find(m => m.key === key)?.label || key;

function nuQtyLabel(e) {
  const p = e.product || {}, q = e.quantity;
  if (e.unit === 'g') return nuNl(q, q % 1 ? 1 : 0) + ' g';
  const lbl = p.portionLabel ? (q === 1 ? p.portionLabel : nuNl(q, q % 1 ? 1 : 0) + ' × ' + p.portionLabel)
    : nuNl(q, q % 1 ? 1 : 0) + (q === 1 ? ' portie' : ' porties');
  return p.basis === '100g' && p.portionG && !/\d\s*g\b/.test(lbl) ? lbl + ', ' + nuNl(q * p.portionG) + ' g' : lbl;
}
function nuBasisLine(p) {
  const per = p.basis === '100g' ? 'Per 100 g' : 'Per ' + (p.portionLabel || 'portie');
  return per + ': ' + nuNl(p.kcal) + ' kcal · ' + nuNl(p.protein, 1) + ' g eiwit · ' + nuNl(p.carbs, 1) + ' g koolhydraten · ' + nuNl(p.fat, 1) + ' g vet';
}

async function renderNutritionTab() {
  await Promise.allSettled([nuLoadOverview(), nuLoadDay(), nuLoadRecent()]);
  nuRenderHead();
}

async function nuLoadOverview() {
  try { _nu.overview = await api('/api/nutrition/overview'); }
  catch (e) { console.error('[voeding] overview', e); _nu.why = 'Het overzicht van de laatste 7 dagen kon niet geladen worden.'; nuRenderTitle(); return; }
  const ser = _nu.overview.series;
  if (!_nu.sel || !ser.some(r => r.date === _nu.sel)) _nu.sel = ([...ser].reverse().find(r => r.kcal) || ser[ser.length - 1]).date;
  nuRenderWhy(); nuRenderScore(); nuRenderSel();
  const svg = document.getElementById('nuChart');
  nuDrawChart(svg);
  if (!_nu.chartObs) {
    _nu.chartObs = new ResizeObserver(() => nuDrawChart(svg)); _nu.chartObs.observe(svg);
    svg.addEventListener('click', e => { const t = e.target.closest('[data-d]'); if (!t) return; _nu.sel = t.dataset.d; nuDrawChart(svg); nuRenderSel(); });
    document.querySelectorAll('.nu-seg [data-r]').forEach(b => b.addEventListener('click', () => {
      _nu.range = +b.dataset.r;
      document.querySelectorAll('.nu-seg [data-r]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      nuDrawChart(svg);
    }));
  }
  if (_nu.day) nuRenderKpis();
}

async function nuLoadDay() {
  const date = nuDateOf();
  try { _nu.day = await api('/api/food-log?date=' + date); }
  catch (e) { console.error('[voeding] dag', e); _nu.dayTitle = 'De dag kon niet geladen worden'; nuRenderTitle(); document.getElementById('nuMeals').innerHTML = '<p class="pl-empty">De dag kon niet geladen worden: ' + _plEsc(e.message) + '</p>'; return; }
  if (date !== nuDateOf()) return;
  nuRenderFuel(); nuRenderMeals(); nuRenderKpis(); nuRenderHead();
}

async function nuLoadRecent() {
  try { _nu.recent = (await api('/api/food-log/recent?limit=8')).products || []; } catch { _nu.recent = []; }
  const el = document.getElementById('nuRecent');
  el.innerHTML = _nu.recent.length ? _nu.recent.map((r, i) =>
    '<div class="nu-fix nu-rc"><div><b>' + _plEsc(r.product.name) + '</b><small>' + _plEsc(nuQtyLabel({ product: r.product, quantity: r.lastQuantity, unit: r.lastUnit })) +
    (r.product.brand ? ' · ' + _plEsc(r.product.brand) : '') + '</small></div><button type="button" class="pf-btn-text" aria-label="' + _plEsc(r.product.name) + ' toevoegen" onclick="nuOpenAdd(null, this, ' + i + ')">Toevoegen</button></div>').join('')
    : '<p class="pl-note" style="margin:0">Producten die je logt, verschijnen hier voor één tik.</p>';
}

function nuSetDate(date) {
  _nu.date = date && date !== today() ? date : null;
  document.getElementById('nuBackToday').classList.toggle('hidden', !_nu.date);
  document.getElementById('nuMeals').innerHTML = '<span class="pf-skel" style="height:180px"></span>';
  nuLoadDay();
  if (_nu.date) document.getElementById('nuDayCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function nuRenderHead() {
  const date = nuDateOf(), t = nuDt(date), d = _nu.day;
  const now = new Date();
  document.getElementById('nuDate').textContent = 'Voeding · ' + t.wd + ' ' + t.d + ' ' + t.m +
    (nuIsToday() ? ' · ' + now.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : '');
  document.getElementById('nuDayTitle').textContent = nuIsToday() ? 'Vandaag' : t.wd.charAt(0).toUpperCase() + t.wd.slice(1) + ' ' + t.d + ' ' + t.m;
  if (!d) return;
  const by = key => d.entries.filter(e => e.meal === key);
  const eaten = d.meals.filter(m => by(m.key).some(e => e.status === 'gegeten'));
  const planned = d.meals.filter(m => by(m.key).some(e => e.status === 'gepland'));
  const dinnerPlanned = by('dinner').some(e => e.status === 'gepland');
  let title;
  if (!nuIsToday()) {
    title = d.entries.length ? 'Zo at je op ' + t.wd + ' ' + t.d + ' ' + t.m : 'Niets gelogd op ' + t.wd + ' ' + t.d + ' ' + t.m;
  } else if (!d.entries.length) {
    title = 'Nog niets gelogd vandaag';
  } else if (!eaten.length) {
    title = 'Nog niets gegeten' + (dinnerPlanned ? ', diner staat klaar' : '');
  } else {
    const keys = d.meals.map(m => m.key);
    const last = Math.max(...eaten.map(m => keys.indexOf(m.key)));
    const open = d.meals.slice(last + 1).find(m => m.key !== 'dinner' && !by(m.key).length);
    title = open ? open.label + ' nog open' + (dinnerPlanned ? ', diner staat klaar' : '') : 'Alles gelogd' + (dinnerPlanned ? ', diner staat klaar' : '');
  }
  _nu.dayTitle = title;
  nuRenderTitle();
}

// Oordeelkop (G5): zwaar de stand van de dag, licht het 7-dagenoordeel uit de
// engine (nutritionSummary). Geen AI; de maaltijden zelf staan in de dagkaart.
function nuRenderTitle() {
  const heavy = _nu.dayTitle || (_nu.day === null ? '' : 'Voeding');
  if (!heavy) return;
  const h = /[.!?]$/.test(heavy) ? heavy : heavy + '.';
  document.getElementById('nuTitle').innerHTML = _plEsc(h) + (_nu.why ? ' <span class="pf-verdict__light">' + _plEsc(_nu.why) + '</span>' : '');
}

function nuRenderWhy() {
  const o = _nu.overview; if (!o) return;
  const s = o.summary, t = s.macroTargets;
  let p;
  if (!s.daysLogged) p = s.daysPartial ? 'Nog geen volledig gelogde dag in de laatste 7 dagen.' : 'Geen gelogde dagen in de laatste 7 dagen.';
  else if (t && t.proteinG != null && s.avgKcal != null) {
    const dk = t.kcal - s.avgKcal;
    p = dk > 0 ? 'Per dag ' + nuNl(dk) + ' kcal onder je doel' : dk < 0 ? 'Per dag ' + nuNl(-dk) + ' kcal boven je doel' : 'Precies op je kcal-doel';
    // Kop houdt het kort: kcal plus eiwit (het macrodoel dat readiness weegt);
    // koolhydraten en vet staan per dag in de dagtotalen.
    const dp = t.proteinG - s.avgProtein;
    p += s.avgProtein == null ? '.' : dp >= 5 ? ', ' + nuNl(dp) + ' g eiwit te weinig.' : dp <= -5 ? ', ' + nuNl(-dp) + ' g eiwit boven je doel.' : ', eiwit op doel.';
  } else {
    p = 'Gemiddeld ' + nuNl(s.avgKcal) + ' kcal en ' + nuNl(s.avgProtein) + ' g eiwit per dag' +
      (s.proteinPerKg != null ? ' (' + nuNl(s.proteinPerKg, 1) + ' g/kg)' : '') + '. ' +
      (!t ? 'Stel een kcal-doel in bij Doelen voor een oordeel.' : 'Zonder weging is er geen eiwitdoel.');
  }
  _nu.why = s.daysLogged ? 'Laatste 7 dagen: ' + p.charAt(0).toLowerCase() + p.slice(1) : p;
  document.getElementById('nuLogged').textContent = s.daysLogged + ' van 7 dagen volledig gelogd';
  nuRenderTitle();
  const chips = [];
  if (t && t.feasible === false) chips.push('<span class="pf-chip pf-chip--warn">Eiwit en vet passen niet in je kcal-doel</span>');
  document.getElementById('nuChips').innerHTML = chips.join('');
}

function nuRenderKpis() {
  const d = _nu.day; if (!d) return;
  // Op een dag met fueling (F2) is het doel het dagdoel van de engine
  // (canon:VOE-04): eigen doel plus een deel van het sessieverbruik.
  const dd = d.fueling?.dagdoel || null;
  const t = dd || _nu.overview?.summary?.macroTargets || null;
  const E = d.totals.gegeten, P = d.totals.gepland;
  const tile = (lbl, k, unit, target) => {
    const e = E[k] || 0, p = P[k] || 0;
    const max = Math.max(target ? target * 1.15 : 0, (e + p) * 1.05, 1);
    const pct = v => Math.min(100, v / max * 100).toFixed(1);
    const col = 'var(' + NU_COL[k] + ')';
    const meter = '<div class="nu-meter"><b style="width:' + pct(e + p) + '%;background:' + col + ';opacity:.3"></b><b style="width:' + pct(e) + '%;background:' + col + '"></b>' +
      (target ? '<i style="left:' + pct(target) + '%"></i>' : '') + '</div>' +
      (target ? '<div class="nu-ticks"><span style="left:' + pct(target) + '%">doel</span></div>' : '<div class="nu-ticks"></div>');
    const sub = (p ? '+' + nuNl(p) + ' gepland' : 'niets gepland') + ' · ' +
      (target ? 'nog ' + nuNl(Math.max(0, target - e - p)) + ' ' + unit : 'geen doel ingesteld');
    return '<div class="pf-inset nu-tot"><span class="nu-tot-l">' + lbl + '</span><b>' + nuNl(e) + '<small>' + unit + '</small></b>' + meter + '<span class="nu-tot-s">' + sub + '</span></div>';
  };
  document.getElementById('nuKpis').innerHTML =
    tile('Energie', 'kcal', 'kcal', t?.kcal) + tile('Eiwit', 'protein', 'g', t?.proteinG) +
    tile('Koolhydraten', 'carbs', 'g', t?.carbsG) + tile('Vet', 'fat', 'g', t?.fatG);
  const extra = dd && dd.extraKcal > 0
    ? PFTip.term('fuel_daytarget', 'Dagdoel ' + nuNl(dd.kcal) + ' kcal') + ': je doel ' + nuNl(dd.basisKcal) + ' plus ' + nuNl(dd.extraKcal) +
      ' voor de training (' + nuNl(dd.extraFractie * 100) + '% van het geschatte verbruik), extra als koolhydraten. '
    : '';
  document.getElementById('nuKpiNote').innerHTML = t && t.feasible
    ? extra + (extra ? 'Samen ' : 'Doel ' + nuNl(t.kcal) + ' kcal = ') + t.proteinG + ' g eiwit × 4 + ' + t.carbsG + ' g koolhydraten × 4 + ' + t.fatG + ' g vet × 9. Lichte balk: gepland.'
    : t ? extra + 'Lichte balk: gepland. Zonder weging geen eiwit- en koolhydraatdoel.' : 'Lichte balk: gepland. Stel een kcal-doel in bij Doelen voor de streep per macro.';
}

function nuRenderMeals() {
  const d = _nu.day; if (!d) return;
  const date = nuDateOf();
  let pre = '';
  const hist = (_nu.overview?.series || []).find(r => r.date === date && r.kcal && !r.fromLog);
  const w = S.data?.weight?.[date];
  if (!d.entries.length && (hist || w)) {
    pre = '<div class="nu-hist"><p>' + (hist ? 'Op deze dag staat alleen een dagtotaal uit de oude invoer, zonder producten. Je ziet het in Verloop.' : 'Op deze dag staat alleen een weging.') + '</p>' +
      '<button type="button" class="pf-btn-text" onclick="handleDayDelete(\'' + date + '\',' + !!hist + ',' + !!w + ')">' + (hist && w ? 'Dagtotaal of weging verwijderen' : hist ? 'Oud dagtotaal verwijderen' : 'Weging verwijderen') + '</button></div>';
  }
  document.getElementById('nuMeals').innerHTML = pre + d.meals.map(m => {
    const items = d.entries.filter(e => e.meal === m.key);
    const bm = d.totals.byMeal[m.key];
    const mk = items.length > 1 && bm ? nuNl(bm.gegeten.kcal + bm.gepland.kcal) + ' kcal' : '';
    const isDinner = m.key === 'dinner';
    const rows = items.length ? items.map(e => {
      const ro = !e.editable;
      return '<div class="nu-item' + (e.status === 'gepland' ? ' is-planned' : '') + (ro ? ' is-ro' : '') + '"' +
        (ro ? '' : ' tabindex="0" role="button" aria-label="' + _plEsc(e.product.name + ', ' + nuQtyLabel(e)) + ' wijzigen" onclick="nuOpenEdit(' + e.id + ', this)" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();nuOpenEdit(' + e.id + ', this)}"') + '>' +
        '<div><b>' + _plEsc(e.product.name) + '</b><small>' + _plEsc(nuQtyLabel(e)) + (e.status === 'gepland' ? ' · gepland' : '') + (ro ? ' · uit je kookboek' : '') + '</small></div>' +
        '<span class="nu-iv">' + nuNl(e.nutrients.kcal) + '<small>kcal</small></span><span class="nu-iv">' + nuNl(e.nutrients.protein) + '<small>g eiwit</small></span></div>';
    }).join('') : '<div class="nu-item is-empty"><div>Nog niets<small>' + (isDinner ? nuKbEmptyText() : 'Zoek een product of kies er een uit Recent.') + '</small></div></div>';
    const kbNote = nuKbMealNote(m.key, items.some(e => e.source === 'kookboek'));
    const acts = isDinner
      ? (items.some(e => e.source === 'kookboek' && e.status === 'gepland') ? '<span class="pf-chip pf-chip--sm pf-chip--info">gepland in kookboek</span>' : '') +
        '<a class="pf-btn-text nu-link" href="' + NU_KOOKBOEK_URL + '" target="_blank" rel="noopener">Openen in kookboek</a>'
      : '<button type="button" class="pf-btn-text" onclick="nuOpenAdd(\'' + m.key + '\', this)">Product toevoegen</button>';
    return '<div class="pf-inset nu-meal"><div class="nu-meal-h"><b>' + _plEsc(m.label) + '</b><span>' + (m.time || '') + '</span><span class="nu-meal-k">' + mk + '</span></div>' + nuFuelTags(m.key) + rows + kbNote + '<div class="nu-meal-a">' + acts + '</div></div>';
  }).join('');
}

// ── Fueling rond sessies (F2, canon VOE) ─────────────────────────────────────
// Alleen weergave van engine.dayFueling (GET /api/food-log → fueling): de
// frontend rekent geen grammen, kcal of banden uit, hij kiest alleen woorden.
const NU_FUEL_DAY = { licht: 'Lichte dag', matig: 'Matige trainingsdag', zwaar: 'Zware trainingsdag' };
const NU_FUEL_KLASSE = { licht: 'licht', matig: 'matig', kwaliteit: 'kwaliteit', lang: 'lang' };
const nuFuelNoun = f => f.type === 'cycling' ? 'rit' : f.type === 'running' ? 'loop' : 'krachttraining';
const nuFuelName = f => f.title || (f.type === 'cycling' ? 'Rit' : f.type === 'running' ? 'Loop' : 'Krachttraining');
const nuFuelG = (g, perKg) => g != null ? nuNl(g) + ' g' : perKg != null ? nuNl(perKg, perKg % 1 ? 2 : 0) + ' g/kg' : '–';
const nuFuelRange = (a, unit) => nuNl(a[0]) + ' tot ' + nuNl(a[1]) + ' ' + unit;
const nuFuelDur = min => min >= 60 ? nuNl(min / 60, min % 60 ? 1 : 0) + ' u' : min + ' min';

function nuRenderFuel() {
  const el = document.getElementById('nuFuel'); if (!el) return;
  const f = _nu.day?.fueling;
  if (!f) { el.innerHTML = ''; return; }
  const ses = f.sessies || [];
  const band = f.koolhydraatBand;
  const dayLbl = !ses.length ? 'Rustdag' : NU_FUEL_DAY[f.dagklasse] || 'Trainingsdag';
  const bandTxt = 'koolhydraten ' + nuFuelRange(band.gPerKg, 'g/kg') + (band.g ? ' (' + nuFuelRange(band.g, 'g') + ')' : '');
  const verbruik = f.verbruikKcal > 0
    ? '<span>' + PFTip.term('fuel_energy', 'verbruik ca. ' + nuNl(f.verbruikKcal) + ' kcal') + (f.verbruikOnvolledig ? ', niet elke sessie geschat' : '') + '</span>'
    : f.verbruikOnvolledig ? '<span>verbruik niet te schatten zonder FTP of drempeltempo</span>' : '';
  let h = '<div class="nu-fuel-h"><b>' + PFTip.term('fuel_day', dayLbl, f.dagklasse) + '</b><span>' + bandTxt + '</span>' + verbruik + '</div>';
  h += ses.map(nuFuelSession).join('');
  el.innerHTML = h;
}

function nuFuelSession(f) {
  const endurance = f.type === 'cycling' || f.type === 'running';
  const cell = (term, lbl, big, small) => '<div class="nu-fc"><span class="nu-fc-l">' + PFTip.term(term, lbl) + '</span><b>' + big + '</b><small>' + small + '</small></div>';
  const momentTxt = (key, tijd) => key ? 'bij ' + _plEsc(nuMealLabel(key).toLowerCase()) + ' (' + tijd + ')' : 'rond ' + tijd;

  let voor;
  if (f.voor) {
    voor = cell('fuel_pre', 'Voor', nuFuelG(f.voor.carbsG, f.voor.carbsGPerKg),
      'koolhydraten ' + (f.voor.moment ? momentTxt(f.voor.moment, f.voor.tijd) + ', ' + nuNl(f.voor.urenVoorStart, f.voor.urenVoorStart % 1 ? 1 : 0) + ' u voor de start' : 'als snack rond ' + f.voor.tijd));
  } else {
    voor = cell('fuel_pre', 'Voor', '–', endurance ? 'niet nodig bij deze ' + nuFuelNoun(f) : 'gewone maaltijd');
  }

  let tijdens;
  const t = f.tijdens;
  const vocht = t?.vocht ? nuFuelRange(t.vocht.mlPerH, 'ml') + ' vocht per uur' : '';
  if (!t) tijdens = cell('fuel_during', 'Tijdens', '–', 'water');
  else if (t.advies === 'water') tijdens = cell('fuel_during', 'Tijdens', 'water', vocht || 'geen koolhydraten nodig');
  else if (t.advies === 'mondspoelen') tijdens = cell('fuel_during', 'Tijdens', 'spoelen', 'sportdrank mondspoelen' + (vocht ? ', ' + vocht : ''));
  else tijdens = cell('fuel_during', 'Tijdens', nuNl(t.totalG) + ' g',
    'koolhydraten, ' + nuNl(t.gPerH) + ' g per uur' + (t.advies === 'glucose_fructose' ? ' glucose plus fructose' : '') + (vocht ? ', ' + vocht : ''));

  const n = f.na;
  let naSmall = 'eiwit ' + (n.moment ? momentTxt(n.moment, n.tijd) : 'direct na afloop (' + n.tijd + ')');
  if (n.herstel) naSmall += '; plus ' + nuFuelG(n.herstel.carbsG, null) + ' koolhydraten in ' + nuNl(n.herstel.uren) + ' u, volgende zware sessie over ' + nuNl(n.herstel.volgendeOverUren, n.herstel.volgendeOverUren % 1 ? 1 : 0) + ' u';
  const na = cell('fuel_post', 'Na', nuFuelG(n.proteinG, n.proteinGPerKg), naSmall);

  const meta = [f.start + ' tot ' + f.end, nuFuelDur(f.durationMin)];
  if (f.energie) meta.push(PFTip.term('fuel_energy', 'ca. ' + nuNl(f.energie.kcal) + ' kcal'));
  const chip = f.klasse ? ' <span class="pf-chip pf-chip--sm pf-chip--info">' + NU_FUEL_KLASSE[f.klasse] + '</span>' : '';
  const assumed = f.startAssumed ? '<p class="pl-note nu-fs-note">Geen starttijd in je beschikbaarheid: PeakForm gaat uit van ' + f.start + '. Klopt dat niet, dan schuiven voor en na naar andere momenten.</p>' : '';
  return '<div class="pf-inset nu-fs"><div class="nu-fs-h"><b>' + _plEsc(nuFuelName(f)) + '</b>' + chip + '<span>' + meta.join(' · ') + '</span></div>' +
    '<div class="nu-fs-g">' + voor + tijdens + na + '</div>' + assumed + '</div>';
}

// Labels op een maaltijdmoment (Hexis-idee): welke rol het moment rond een
// sessie heeft, met het doel uit dayFueling.momenten.
function nuFuelTags(key) {
  const f = _nu.day?.fueling; if (!f) return '';
  const ses = f.sessies || [];
  const nm = i => nuFuelNoun(ses[i] || {});
  const chip = (txt, kind) => '<span class="pf-chip pf-chip--sm pf-chip--' + (kind || 'info') + '">' + txt + '</span>';
  const tags = (f.momenten?.[key] || []).map(x => {
    if (x.rol === 'voor') return chip('voor ' + nm(x.sessie) + ': ' + nuFuelG(x.carbsG, x.carbsGPerKg) + ' koolhydraten');
    if (x.rol === 'na') return chip('na ' + nm(x.sessie) + ': ' + nuFuelG(x.proteinG, x.proteinGPerKg) + ' eiwit');
    if (x.rol === 'herstel') return chip('snel bijvullen: ' + nuFuelG(x.carbsG, null) + ' koolhydraten');
    if (x.rol === 'slapen') return chip(nuNl(x.proteinG) + ' g eiwit als caseïne');
    if (x.rol === 'valt_in_sessie') {
      const s = ses[x.sessie] || {};
      return chip('valt in je ' + nm(x.sessie) + (s.start ? ' (' + s.start + ' tot ' + s.end + ')' : ''), 'warn');
    }
    return '';
  });
  if (key === 'during' && f.tijdensMoment?.open) {
    const s = ses[f.tijdensMoment.sessie] || {};
    if (f.tijdensMoment.carbsG) tags.unshift(chip('tijdens ' + nuFuelNoun(s) + ': ' + nuNl(f.tijdensMoment.carbsG) + ' g koolhydraten'));
  }
  return tags.length ? '<div class="nu-ftags">' + tags.join('') + '</div>' : '';
}

// Kookboekkoppeling (K2): status van het ophalen en maaltijden zonder
// receptmacro's (die tellen niet mee, dus dat moet zichtbaar zijn).
function nuKbEmptyText() {
  const st = _nu.day?.kookboek?.status;
  return st === 'niet_gekoppeld' ? 'Diner plan en log je in je kookboek; de koppeling staat nog niet aan.'
    : st === 'ok' ? 'Geen maaltijd gepland in je kookboek.'
    : 'Je kookboek is nu niet bereikbaar.';
}
function nuKbMealNote(meal, hasKb) {
  const kb = _nu.day?.kookboek || {};
  const miss = (kb.skipped || []).filter(x => x.meal === meal);
  const missRec = miss.filter(x => x.kind !== 'dagproduct'), missDaily = miss.filter(x => x.kind === 'dagproduct');
  let note = [
    missRec.length ? missRec.map(x => _plEsc(x.title)).join(', ') + ': recept zonder macro\'s in je kookboek, telt niet mee.' : '',
    missDaily.length ? missDaily.map(x => _plEsc(x.title)).join(', ') + ': dagproduct zonder volledige voedingswaarde in je kookboek, telt niet mee.' : '',
  ].filter(Boolean).join(' ');
  if (hasKb && (kb.status === 'onbereikbaar' || kb.status === 'fout')) note = 'Kookboek nu niet bereikbaar: laatst opgehaalde stand.' + (note ? ' ' + note : '');
  if (hasKb && kb.status === 'sleutel_ongeldig') note = 'Kookboeksleutel ongeldig: laatst opgehaalde stand.' + (note ? ' ' + note : '');
  return note ? '<p class="pl-note nu-kb-note">' + note + '</p>' : '';
}

function nuRenderSel() {
  const o = _nu.overview; if (!o) return;
  const r = o.series.find(x => x.date === _nu.sel); if (!r) return;
  const t = nuDt(r.date);
  document.getElementById('nuSel').innerHTML = '<div class="nu-fix nu-selrow' + (r.kcal ? '' : ' nu-gap-row') + '"><span class="nu-d">' + t.wd + '<br>' + t.d + '</span><div>' +
    (r.kcal ? '<b>' + nuNl(r.kcal) + ' kcal</b> · ' + nuNl(r.protein) + ' g eiwit<small>' + nuNl(r.carbs) + ' g koolhydraten · ' + nuNl(r.fat) + ' g vet' + (r.fromLog ? '' : ' · oude invoer') + (r.complete === false ? ' · niet volledig gelogd, telt niet mee' : '') + '</small>'
      : 'Niet gelogd<small>' + t.d + ' ' + t.m + '</small>') +
    '</div><button type="button" class="pf-btn-soft" onclick="nuSetDate(\'' + r.date + '\')">Dag openen</button></div>';
}

function nuRenderScore() {
  const o = _nu.overview; if (!o) return;
  const r = o.readiness, th = o.thresholds, s = o.summary;
  const row = (lbl, pts, hit) => '<div class="pl-row' + (hit ? ' nu-hit' : '') + '"><span>' + lbl + '</span><b>' + pts + '</b></div>';
  const neutralDays = r.neutral === 'days';
  let h = '<div class="nu-sub-h">Eiwit, gemiddeld per kg' + (s.proteinPerKg != null ? ' · jij ' + nuNl(s.proteinPerKg, 1) : '') + '</div>' +
    th.proteinGPerKg.map(x => row(nuNl(x.min, 1) + ' g/kg of meer', x.points, !neutralDays && r.proteinPoints === x.points)).join('') +
    '<div class="nu-sub-h">Energie, gemiddeld per dag' + (s.avgKcal != null ? ' · jij ' + nuNl(s.avgKcal) : '') + '</div>' +
    th.kcal.map(x => row(nuNl(x.min) + ' kcal of meer', x.points, !neutralDays && r.kcalPoints === x.points)).join('');
  if (neutralDays) h += '<p class="pl-note">Minder dan ' + th.minDays + ' volledig gelogde dagen in het venster: de score blijft neutraal.</p>';
  else if (r.neutral === 'weight') h += '<p class="pl-note">Geen weging: het eiwitdeel telt neutraal mee.</p>';
  if (s.daysPartial) h += '<p class="pl-note">' + (s.daysPartial === 1 ? '1 dag telt' : s.daysPartial + ' dagen tellen') + ' niet mee: minder dan ' + nuNl(th.kcal[th.kcal.length - 1].min) + ' kcal gelogd, dus waarschijnlijk niet volledig.</p>';
  const formula = neutralDays ? 'neutraal ' + nuNl(r.raw, 1) : nuNl(r.proteinPoints, 1) + ' + ' + nuNl(r.kcalPoints, 1);
  h += '<div class="nu-sum"><span>' + formula + ', keer ' + nuNl(th.factor, 1) + '</span><b>' + r.score + '</b></div>';
  document.getElementById('nuScoreBody').innerHTML = h;
}

function nuDrawChart(svg) {
  const o = _nu.overview;
  if (!svg || !o || !svg.clientWidth) return;
  const W = svg.clientWidth, narrow = W < 520;
  const laneH = narrow ? 92 : 120, gapL = 34, top = 22, bot = 22, left = narrow ? 40 : 48, right = 4;
  const H = top + laneH * 2 + gapL + bot;
  const DATA = o.series.slice(-_nu.range), n = DATA.length, slot = (W - left - right) / n, bw = Math.max(2, slot * (narrow ? 0.62 : 0.5));
  const x = i => left + i * slot + (slot - bw) / 2;
  const t = o.summary.macroTargets, w = o.summary.weightUsed, th = o.thresholds;
  const kLines = [], pLines = [];
  if (t?.kcal) kLines.push([t.kcal, 'doel']);
  kLines.push([th.kcal[0].min, nuNl(th.kcal[0].min)]);
  if (t?.proteinG) pLines.push([t.proteinG, 'doel']);
  if (w) { const lo = Math.round(th.proteinGPerKg[1].min * w); pLines.push([lo, lo + ' g']); }
  const mx = (k, lines) => { const v = Math.max(...DATA.map(r => r[k] || 0), ...lines.map(l => l[0]), 1) * 1.12; return v; };
  const lanes = [
    { k: 'kcal', max: mx('kcal', kLines), col: NU_COL.kcal, y0: top, lbl: 'Energie', lines: kLines, fmt: v => nuNl(v) + ' kcal' },
    { k: 'protein', max: mx('protein', pLines), col: NU_COL.protein, y0: top + laneH + gapL, lbl: 'Eiwit', lines: pLines, fmt: v => nuNl(v) + ' g' },
  ];
  const winFrom = o.summary.windowStart;
  let s = '';
  const si = DATA.findIndex(r => r.date === _nu.sel);
  if (si >= 0) s += '<rect x="' + (left + si * slot + 1) + '" y="' + (top - 6) + '" width="' + Math.max(1, slot - 2) + '" height="' + (laneH * 2 + gapL + 8) + '" rx="8" style="fill:var(--surface2)"/>';
  lanes.forEach(L => {
    const y = v => L.y0 + laneH - (v / L.max) * laneH, yb = L.y0 + laneH;
    s += '<text x="' + left + '" y="' + (L.y0 - 8) + '" style="fill:var(--text);font-weight:600;font-size:12px">' + L.lbl + '</text>';
    L.lines.forEach(([v, lbl], j) => {
      s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + y(v) + '" y2="' + y(v) + '" style="stroke:var(--muted)" stroke-dasharray="3 4" opacity="' + (j ? 0.35 : 0.6) + '"/>' +
        '<text x="' + (left - 6) + '" y="' + (j ? y(v) + 11 : y(v) - 1) + '" text-anchor="end">' + lbl + '</text>';
    });
    s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + yb + '" y2="' + yb + '" style="stroke:var(--divider)"/>';
    DATA.forEach((r, i) => {
      const x0 = x(i), v = r[L.k];
      const hit = '<rect x="' + (left + i * slot) + '" y="' + L.y0 + '" width="' + slot + '" height="' + laneH + '" fill="transparent" style="cursor:pointer" data-d="' + r.date + '"/>';
      if (!v) {
        s += slot < 9
          ? '<circle cx="' + (x0 + bw / 2) + '" cy="' + (yb - 4) + '" r="1.6" style="fill:var(--subtle)"><title>' + r.date + ': niet gelogd</title></circle>'
          : '<rect x="' + (x0 + 0.75) + '" y="' + (yb - laneH * 0.28) + '" width="' + Math.max(0.5, bw - 1.5) + '" height="' + (laneH * 0.28 - 0.75) + '" rx="4" style="fill:none;stroke:var(--subtle)" stroke-dasharray="2 3"><title>' + r.date + ': niet gelogd</title></rect>';
        s += hit; return;
      }
      const yt = y(v), rr = Math.min(4, bw / 2, yb - yt);
      s += '<path d="M' + x0 + ',' + yb + 'V' + (yt + rr) + 'Q' + x0 + ',' + yt + ' ' + (x0 + rr) + ',' + yt + 'H' + (x0 + bw - rr) + 'Q' + (x0 + bw) + ',' + yt + ' ' + (x0 + bw) + ',' + (yt + rr) + 'V' + yb + 'Z" style="fill:var(' + L.col + ')" opacity="' + (r.date >= winFrom && r.complete !== false ? 1 : 0.35) + '"><title>' + r.date + ': ' + L.fmt(v) + (r.complete === false ? ' (niet volledig gelogd)' : '') + '</title></path>' + hit;
    });
  });
  const wi = DATA.findIndex(r => r.date >= winFrom);
  if (wi >= 0) { const wx = left + wi * slot; s += '<rect x="' + wx + '" y="' + (H - bot + 4) + '" width="' + (W - right - wx) + '" height="3" rx="1.5" style="fill:var(--text)" opacity=".5"/>'; }
  const step = _nu.range > 14 ? (narrow ? 14 : 7) : (narrow ? 2 : 1);
  DATA.forEach((r, i) => {
    const d = nuDt(r.date), isT = i === n - 1;
    if (((n - 1 - i) % step && !isT) || (_nu.range > 14 && n - 1 - i < 4 && !isT)) return;
    s += '<text x="' + (left + i * slot + slot / 2) + '" y="' + (H - 2) + '" text-anchor="middle"' + (isT ? ' style="fill:var(--text);font-weight:700"' : '') + '>' +
      (isT ? 'nu' : (_nu.range > 14 ? d.d + ' ' + d.m : (narrow ? d.d : d.wd + ' ' + d.d))) + '</text>';
  });
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + (H + 8));
  svg.setAttribute('height', H + 8);
  svg.innerHTML = s;
  if (window.PFChartTip) PFChartTip.attach(svg, { slot, y0: top - 6, y1: top + laneH * 2 + gapL + 2, points: DATA.map((r, i) => {
    const d = nuDt(r.date);
    return { x: left + i * slot + slot / 2, title: d.wd + ' ' + d.d + ' ' + d.m,
      rows: lanes.map(L => ({ label: L.lbl, value: r[L.k] ? L.fmt(r[L.k]) : 'niet gelogd', color: r[L.k] ? L.col : null })) };
  }) });
}

// Na elke wijziging: dag, overzicht en recent opnieuw, en de rest van de site
// (readiness op Vandaag) iets later via de volledige state.
async function nuAfterChange() {
  await Promise.allSettled([nuLoadDay(), nuLoadOverview(), nuLoadRecent()]);
  clearTimeout(_nu.stateTimer);
  _nu.stateTimer = setTimeout(() => { loadFullState(); }, 1500);
}

// ── Paneel: toevoegen en wijzigen ─────────────────────────────────────────────
function nuDefaultMeal() {
  const meals = (_nu.day?.meals || []).filter(m => NU_PF_MEALS.includes(m.key) && m.time);
  if (!nuIsToday() || !meals.length) return 'breakfast';
  const now = new Date(), mins = now.getHours() * 60 + now.getMinutes();
  const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  return meals.reduce((best, m) => Math.abs(toMin(m.time) - mins) < Math.abs(toMin(best.time) - mins) ? m : best).key;
}

function nuOpenSheet(title, opener) {
  _nu.sheetOpener = opener || null;
  document.getElementById('nuSheetTitle').textContent = title;
  document.getElementById('nuSheet').classList.add('is-open');
  document.getElementById('nuScrim').classList.add('is-open');
}
function nuCloseSheet() {
  const sh = document.getElementById('nuSheet');
  if (!sh || !sh.classList.contains('is-open')) return;
  sh.classList.remove('is-open');
  document.getElementById('nuScrim').classList.remove('is-open');
  _nu.sheet = null;
  if (_nu.sheetOpener && document.body.contains(_nu.sheetOpener)) _nu.sheetOpener.focus({ preventScroll: true });
  _nu.sheetOpener = null;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') nuCloseSheet(); });

function nuOpenAdd(meal, opener, recentIdx) {
  const status = nuDateOf() > today() ? 'gepland' : 'gegeten';
  _nu.sheet = { mode: 'add', meal: meal || nuDefaultMeal(), status, product: null, quantity: null, unit: null, q: '' };
  if (recentIdx != null && _nu.recent[recentIdx]) {
    const r = _nu.recent[recentIdx];
    Object.assign(_nu.sheet, { product: r.product, quantity: r.lastQuantity, unit: r.lastUnit });
  }
  nuOpenSheet('Product toevoegen', opener);
  _nu.sheet.product ? nuRenderQty() : nuRenderSearch();
}

function nuSegHtml(name, opts, val) {
  return '<div class="nu-seg" role="group" aria-label="' + name + '">' + opts.map(([v, l]) =>
    '<button type="button" data-v="' + v + '" aria-pressed="' + (v === val) + '">' + l + '</button>').join('') + '</div>';
}
function nuBindSeg(root, sel, cb) {
  root.querySelectorAll(sel + ' button').forEach(b => b.addEventListener('click', () => {
    b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    cb(b.dataset.v);
  }));
}
function nuMealSelect() {
  return '<div class="fg"><label for="nuMeal">Maaltijd</label><select id="nuMeal">' + nuPfMealsOfDay().map(k =>
    '<option value="' + k + '"' + (k === _nu.sheet.meal ? ' selected' : '') + '>' + _plEsc(nuMealLabel(k)) + '</option>').join('') + '</select></div>';
}
function nuDayLabel() { const t = nuDt(nuDateOf()); return nuIsToday() ? 'vandaag' : t.wd + ' ' + t.d + ' ' + t.m; }

function nuRenderSearch() {
  const sh = _nu.sheet, body = document.getElementById('nuSheetBody');
  body.innerHTML = '<div class="nu-sheet-sec">' +
    '<div class="fg"><label for="nuQ">Zoek op naam of barcode</label><input type="search" id="nuQ" autocomplete="off" placeholder="bijv. kwark of 8710400011600" value="' + _plEsc(sh.q) + '"></div>' +
    '<div id="nuResults" aria-live="polite"></div>' +
    '<div class="nu-new"><p class="pl-note">Niet gevonden? Neem de waarden één keer over van het etiket. Daarna kies je het product hier en geef je alleen de hoeveelheid op.</p>' +
    '<button type="button" class="pf-btn-soft" onclick="nuRenderNew()">Nieuw product van het etiket</button></div>' +
    '<p class="pl-note">Je zoekt in je eigen producten en de catalogus van je kookboek. Scannen met de camera volgt.</p></div>';
  const q = document.getElementById('nuQ');
  q.addEventListener('input', () => { sh.q = q.value; clearTimeout(sh.t); sh.t = setTimeout(nuSearch, 200); });
  q.focus({ preventScroll: true });
  nuSearch();
}

async function nuSearch() {
  const sh = _nu.sheet; if (!sh) return;
  const el = document.getElementById('nuResults'); if (!el) return;
  const q = sh.q.trim(), seq = ++_nu.searchSeq;
  let list;
  let catalog = 'ok', miss = '';
  if (q.length < 2) list = _nu.recent.map(r => ({ product: r.product, lastQuantity: r.lastQuantity, lastUnit: r.lastUnit }));
  else if (/^\d{8,14}$/.test(q)) {
    // Barcode: één product uit de kookboekcatalogus.
    try {
      const j = await api('/api/food-log/products/barcode/' + q).catch(e => e.body || {});
      list = j.product ? [{ product: j.product, lastQuantity: j.lastQuantity, lastUnit: j.lastUnit, source: 'catalogus' }] : [];
      if (!j.product) {
        catalog = j.catalog || 'ok';
        miss = j.reden === 'niet_plausibel' ? 'De catalogus kent deze barcode, maar de waarden kloppen niet. Neem ze over van het etiket.'
          : j.reden === 'onvolledig' ? 'Deze barcode staat in de catalogus zonder volledige waarden. Neem ze over van het etiket.'
          : 'Barcode ' + _plEsc(q) + ' staat niet in de catalogus.';
      }
    } catch (e) { list = []; catalog = 'onbereikbaar'; }
  } else {
    try { const j = await api('/api/food-log/products?q=' + encodeURIComponent(q)); list = j.products || []; catalog = j.catalog || 'ok'; }
    catch (e) { if (seq === _nu.searchSeq) el.innerHTML = '<p class="pl-note" role="alert">' + _plEsc(e.message) + '</p>'; return; }
  }
  if (seq !== _nu.searchSeq) return;
  sh.results = list;
  const catNote = q.length < 2 ? '' : catalog === 'niet_gekoppeld' ? 'Alleen je eigen producten: de kookboekcatalogus is nog niet gekoppeld.'
    : catalog === 'sleutel_ongeldig' ? 'Alleen je eigen producten: de kookboeksleutel is ongeldig.'
    : catalog !== 'ok' ? 'Alleen je eigen producten: je kookboek is nu niet bereikbaar.' : '';
  el.innerHTML = (q.length < 2 ? '<div class="nu-sub-h">Recent</div>' : '') + (list.length ? list.map((r, i) =>
    '<button type="button" class="nu-res" onclick="nuPick(' + i + ')"><b>' + _plEsc(r.product.name) + '</b><small>' +
    (r.product.brand ? _plEsc(r.product.brand) + ' · ' : '') + _plEsc(nuBasisLine(r.product)) + (r.source === 'catalogus' ? ' · catalogus' : '') + '</small></button>').join('')
    : '<p class="pl-note">' + (q.length < 2 ? 'Nog geen producten gelogd.' : miss || 'Geen product gevonden voor "' + _plEsc(q) + '".') + '</p>') +
    (catNote ? '<p class="pl-note">' + catNote + '</p>' : '');
}

function nuPick(i) {
  const r = _nu.sheet.results?.[i]; if (!r) return;
  Object.assign(_nu.sheet, { product: r.product, quantity: r.lastQuantity || null, unit: r.lastUnit || null });
  nuRenderQty();
}

function nuRenderNew() {
  const body = document.getElementById('nuSheetBody');
  document.getElementById('nuSheetTitle').textContent = 'Nieuw product';
  _nu.sheet.newBasis = _nu.sheet.newBasis || '100g';
  const num = (id, lbl) => '<div class="fg"><label for="' + id + '">' + lbl + '</label><input type="number" inputmode="decimal" min="0" step="0.1" id="' + id + '"></div>';
  body.innerHTML = '<form class="nu-sheet-sec" id="nuNewForm" novalidate>' +
    '<div class="fg"><label for="nuNName">Naam</label><input type="text" id="nuNName" maxlength="200" required></div>' +
    '<div class="fg"><label for="nuNBrand">Merk (optioneel)</label><input type="text" id="nuNBrand" maxlength="200"></div>' +
    '<div class="fg"><span class="nu-flabel">Waarden van het etiket</span>' + nuSegHtml('Basis', [['100g', 'Per 100 g'], ['portie', 'Per portie']], _nu.sheet.newBasis) + '</div>' +
    '<div class="form-grid">' + num('nuNKcal', 'Energie (kcal)') + num('nuNProt', 'Eiwit (g)') + num('nuNCarb', 'Koolhydraten (g)') + num('nuNFat', 'Vet (g)') + '</div>' +
    '<div class="form-grid"><div class="fg"><label for="nuNPortG">Portie in gram</label><input type="number" inputmode="decimal" min="0" step="1" id="nuNPortG"></div>' +
    '<div class="fg"><label for="nuNPortL">Portienaam</label><input type="text" id="nuNPortL" maxlength="100" placeholder="bijv. 1 stuk"></div></div>' +
    '<p class="pl-note" id="nuNHint"></p><p class="pl-note" role="alert" id="nuNErr"></p>' +
    '<div class="pl-acts"><button type="submit" class="pf-btn-soft pf-btn-soft--primary">Verder</button><button type="button" class="pf-btn-text" onclick="nuRenderSearch();document.getElementById(\'nuSheetTitle\').textContent=\'Product toevoegen\'">Terug</button></div></form>';
  const hint = () => { document.getElementById('nuNHint').textContent = _nu.sheet.newBasis === '100g'
    ? 'Portie is optioneel: vul hem in als je dit product per stuk of portie wilt loggen.'
    : 'Per portie: je logt dit product in porties. Grammen zijn optioneel.'; };
  hint();
  nuBindSeg(body, '.nu-seg', v => { _nu.sheet.newBasis = v; hint(); });
  document.getElementById('nuNName').focus({ preventScroll: true });
  document.getElementById('nuNewForm').addEventListener('submit', e => {
    e.preventDefault();
    const v = id => document.getElementById(id).value.trim();
    const n = id => v(id) === '' ? null : Number(v(id).replace(',', '.'));
    const p = { name: v('nuNName'), brand: v('nuNBrand') || null, basis: _nu.sheet.newBasis,
      kcal: n('nuNKcal'), protein: n('nuNProt'), carbs: n('nuNCarb'), fat: n('nuNFat'),
      portionG: n('nuNPortG'), portionLabel: v('nuNPortL') || null };
    const err = !p.name ? 'Geef het product een naam.'
      : ['kcal', 'protein', 'carbs', 'fat'].some(k => p[k] == null || !(p[k] >= 0)) ? 'Vul energie, eiwit, koolhydraten en vet in zoals op het etiket.'
      : p.portionG != null && !(p.portionG > 0) ? 'Portie in gram moet groter dan 0 zijn.' : '';
    if (err) { document.getElementById('nuNErr').textContent = err; return; }
    Object.assign(_nu.sheet, { product: p, quantity: null, unit: null });
    document.getElementById('nuSheetTitle').textContent = 'Product toevoegen';
    nuRenderQty();
  });
}

function nuRenderQty() {
  const sh = _nu.sheet, p = sh.product, body = document.getElementById('nuSheetBody');
  const units = p.basis === 'portie' ? [['portie', 'Porties']] : p.portionG ? [['g', 'Gram'], ['portie', 'Porties']] : [['g', 'Gram']];
  if (!units.some(u => u[0] === sh.unit)) sh.unit = units[0][0];
  if (!(sh.quantity > 0)) sh.quantity = sh.unit === 'g' ? 100 : 1;
  body.innerHTML = '<form class="nu-sheet-sec" id="nuQtyForm" novalidate>' +
    '<div class="nu-prod"><b>' + _plEsc(p.name) + '</b>' + (p.brand ? '<small>' + _plEsc(p.brand) + '</small>' : '') + '<small>' + _plEsc(nuBasisLine(p)) + '</small></div>' +
    '<div class="nu-qty"><div class="fg"><label for="nuQty">Hoeveelheid</label><input type="number" inputmode="decimal" min="0" step="any" id="nuQty" value="' + sh.quantity + '"></div>' +
    (units.length > 1 ? nuSegHtml('Eenheid', units, sh.unit) : '<span class="nu-unit">' + (sh.unit === 'g' ? 'gram' : 'porties') + '</span>') + '</div>' +
    nuMealSelect() +
    '<div class="fg"><span class="nu-flabel">Status</span>' + nuSegHtml('Status', [['gegeten', 'Gegeten'], ['gepland', 'Gepland']], sh.status) + '</div>' +
    '<p class="pl-note">Voor ' + nuDayLabel() + '. Kcal en macro\'s volgen uit het product en de hoeveelheid.</p><p class="pl-note" role="alert" id="nuQErr"></p>' +
    '<div class="pl-acts"><button type="submit" class="pf-btn-soft pf-btn-soft--primary" id="nuQSave">Toevoegen</button><button type="button" class="pf-btn-text" onclick="nuRenderSearch()">Ander product</button></div></form>';
  const segs = body.querySelectorAll('.nu-seg');
  if (units.length > 1) nuBindSeg(segs[0].parentElement, '.nu-qty .nu-seg', v => {
    sh.unit = v; const q = document.getElementById('nuQty'); q.value = v === 'g' ? (p.portionG || 100) : 1;
  });
  nuBindSeg(body, '.fg > .nu-seg[aria-label="Status"]', v => { sh.status = v; });
  const qi = document.getElementById('nuQty'); qi.focus({ preventScroll: true }); qi.select();
  document.getElementById('nuQtyForm').addEventListener('submit', async e => {
    e.preventDefault();
    const quantity = Number(String(qi.value).replace(',', '.'));
    if (!(quantity > 0)) { document.getElementById('nuQErr').textContent = 'Vul een hoeveelheid groter dan 0 in.'; return; }
    const btn = document.getElementById('nuQSave'); btn.disabled = true; btn.textContent = 'Toevoegen…';
    const product = { key: p.key, name: p.name, brand: p.brand, basis: p.basis, kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, portionG: p.portionG, portionLabel: p.portionLabel };
    try {
      await api('/api/food-log', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: nuDateOf(), meal: document.getElementById('nuMeal').value, status: sh.status, product, quantity, unit: sh.unit }) });
      nuCloseSheet();
      nuAfterChange();
    } catch (err) {
      document.getElementById('nuQErr').textContent = err.message; btn.disabled = false; btn.textContent = 'Toevoegen';
    }
  });
}

function nuOpenEdit(id, opener) {
  const e = _nu.day?.entries.find(x => x.id === id);
  if (!e || !e.editable) return;
  _nu.sheet = { mode: 'edit', id, status: e.status };
  nuOpenSheet(e.product.name, opener);
  const body = document.getElementById('nuSheetBody');
  body.innerHTML = '<form class="nu-sheet-sec" id="nuEditForm" novalidate>' +
    '<div class="nu-prod">' + (e.product.brand ? '<small>' + _plEsc(e.product.brand) + '</small>' : '') + '<small>' + _plEsc(nuBasisLine(e.product)) + '</small>' +
    '<small>' + _plEsc(nuMealLabel(e.meal)) + ' · ' + nuNl(e.nutrients.kcal) + ' kcal · ' + nuNl(e.nutrients.protein) + ' g eiwit · ' + nuNl(e.nutrients.carbs) + ' g koolhydraten · ' + nuNl(e.nutrients.fat) + ' g vet</small></div>' +
    '<div class="nu-qty"><div class="fg"><label for="nuEQty">Hoeveelheid</label><input type="number" inputmode="decimal" min="0" step="any" id="nuEQty" value="' + e.quantity + '"></div><span class="nu-unit">' + (e.unit === 'g' ? 'gram' : 'porties') + '</span></div>' +
    '<div class="fg"><span class="nu-flabel">Status</span>' + nuSegHtml('Status', [['gegeten', 'Gegeten'], ['gepland', 'Gepland']], e.status) + '</div>' +
    '<p class="pl-note">De voedingswaarden komen uit het product en zijn niet aan te passen. Ander product? Verwijder deze regel en voeg het juiste toe.</p><p class="pl-note" role="alert" id="nuEErr"></p>' +
    '<div class="pl-acts"><button type="submit" class="pf-btn-soft pf-btn-soft--primary" id="nuESave">Opslaan</button><button type="button" class="pf-btn-text nu-del" id="nuEDel">Verwijderen</button></div></form>';
  nuBindSeg(body, '.nu-seg', v => { _nu.sheet.status = v; });
  const qi = document.getElementById('nuEQty'); qi.focus({ preventScroll: true });
  document.getElementById('nuEditForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const quantity = Number(String(qi.value).replace(',', '.'));
    if (!(quantity > 0)) { document.getElementById('nuEErr').textContent = 'Vul een hoeveelheid groter dan 0 in.'; return; }
    const patch = {};
    if (quantity !== e.quantity) patch.quantity = quantity;
    if (_nu.sheet.status !== e.status) patch.status = _nu.sheet.status;
    if (!Object.keys(patch).length) { nuCloseSheet(); return; }
    try {
      await api('/api/food-log/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      nuCloseSheet(); nuAfterChange();
    } catch (err) { document.getElementById('nuEErr').textContent = err.message; }
  });
  document.getElementById('nuEDel').addEventListener('click', async () => {
    try {
      await api('/api/food-log/' + id, { method: 'DELETE' });
      _nu.sheetOpener = null;
      nuCloseSheet(); nuAfterChange();
    } catch (err) { document.getElementById('nuEErr').textContent = err.message; }
  });
}

// ── Coach-tab (M6) ────────────────────────────────────────────────────────────
// Cijfers komen uit GET /api/coach (engine); de AI schrijft alleen het
// weekrapport. Het rapport is bewaard en wordt pas opnieuw gemaakt als de
// vingerafdruk van de engine verandert, of als je een notitie meegeeft.
const CO_MODEL = { polarized: 'Gepolariseerd', pyramidal: 'Piramidaal', 'threshold-heavy': 'Drempelzwaar', 'volume-only': 'Alleen volume', gemengd: 'Gemengd', 'mixed/onbekend': 'Gemengd' };
const CO_ACWR = { laag: 'laag', normaal: 'normaal', verhoogd: 'verhoogd', spike: 'spike' };
const CO_OR = { mild: 'mild', moderate: 'matig', severe: 'ernstig' };
let _coData = null;
let _coChartObs = null;
let _coGenerating = false;

const _coNum = (v, dec = 0) => (v == null || !Number.isFinite(Number(v))) ? '–'
  : Number(v).toFixed(dec).replace('.', ',').replace('-', '−');

async function renderCoachTab() {
  try {
    [_coData] = await Promise.all([api('/api/coach'), _fullStateReady]);
    // /api/coach geeft de ruwe TSB; het oordeel erover komt uit de engine-staat.
    const em = S.fullState?.enduranceMetrics;
    _coData.tsbJudge = PFLoadVerdict.judgedTsb(em || _coData);
    _coData.tooShort = PFLoadVerdict.tooShort(em);
  } catch (e) {
    document.getElementById('coTitle').textContent = 'Coachgegevens konden niet geladen worden.';
    console.error('[coach]', e);
    return;
  }
  const d = _coData;
  const dow = new Date(d.today + 'T12:00:00Z').getUTCDay();
  const dayNames = ['zo','ma','di','wo','do','vr','za'];
  document.getElementById('coDate').textContent = 'Coach · ' + dayNames[dow] + ' ' + _plDate(d.today, true);

  // Oordeelkop (G6): één zin uit de engine, geen AI. De weekprioriteit van de
  // AI staat als eerste regel in het weekrapport, niet in de kop.
  coRenderVerdict(d);

  // Chips alleen bij een waarschuwing die de kop nog niet noemt
  const chips = [];
  const or = d.overreaching || {};
  if (or.level && or.level !== 'none') {
    const why = (or.flags || []).map(f => f.replace(/\s*\([^)]*\)\s*$/, '').replace(/-(\d)/g, '−$1')).join(' · ');
    chips.push('<span class="pf-chip pf-chip--warn"><span class="co-dot" aria-hidden="true"></span>Overreaching ' + _plEsc(CO_OR[or.level] || or.level) + (why ? ': ' + _plEsc(why) : '') + '</span>');
    if (d.acwrStatus === 'spike') chips.push('<span class="pf-chip pf-chip--bad">ACWR boven de spikegrens</span>');
  }
  document.getElementById('coChips').innerHTML = chips.join('');

  // Legenda in de kop van Belasting en vorm (geen losse KPI-rij): elk cijfer één keer
  const sw = col => '<i class="co-sw" style="background:var(' + col + ')"></i>';
  const term = (key, lbl, val) => window.PFTip ? PFTip.term(key, lbl, val) : lbl;
  const k = (lbl, val, sub) => '<span class="vd-k"><span class="vd-k-l">' + lbl + '</span><b>' + val + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
  const opt = d.optimalTSB || { min: -10, max: 5 };
  const dist = d.distribution;
  document.getElementById('coKpis').innerHTML = [
    k(sw('--text') + 'Deze week', d.load?.current?.tss ?? '–', 'TSS t/m ' + dayNames[dow]),
    k(sw('--accent') + term('tsb', 'Vorm', _coNum(d.tsb)), _coNum(d.tsb),
      '<i class="co-sw co-sw--band"></i>' + (d.optimalIsDefault ? 'standaard ' : 'optimum ') + _coNum(opt.min) + ' tot ' + (opt.max > 0 ? '+' : '') + _coNum(opt.max)),
    k(term('acwr', 'ACWR', _coNum(d.acwr, 2)), _coNum(d.acwr, 2), d.acwrStatus ? CO_ACWR[d.acwrStatus] : d.tooShort ? 'vanaf 28 dagen' : ''),
    k('Verdeling ' + (dist ? dist.weeks : 8) + ' wk', dist ? (CO_MODEL[dist.model] || dist.model) : '–',
      dist ? 'laag ' + dist.lowPct + ' · midden ' + dist.midPct + ' · hoog ' + dist.highPct + ' %' : 'te weinig duurtraining'),
  ].join('');

  // Rail: aanpassingen van de engine
  const dn = iso => ['Zo','Ma','Di','Wo','Do','Vr','Za'][new Date(iso + 'T12:00:00Z').getUTCDay()];
  const adj = d.adjustments || [];
  document.getElementById('coAdj').innerHTML = adj.length
    ? adj.map(a => '<div class="co-adj"><span class="co-adj-d">' + dn(a.date) + '</span><div><s>' +
        _plEsc([a.type === 'gym' ? 'Kracht' : a.type === 'cycling' ? 'Fiets' : a.type, a.split, a.title].filter(Boolean).join(' · ')) + '</s><br>' +
        _plEsc(a.suggestion) + (a.reason ? '<small>' + _plEsc(a.reason) + '</small>' : '') + '</div></div>').join('')
    : '<p class="pl-note" style="margin:0">Geen aanpassingen: je weekplan past bij je huidige staat.</p>';

  const src = d.sources || {};
  document.getElementById('coSources').innerHTML =
    '<div class="pl-row"><span>Activiteiten</span><b>' + src.activities90 + ' in 90 dagen</b></div>' +
    '<div class="pl-row"><span>Kracht</span><b>' + (src.hevyRecent ? 'Hevy, ' + src.hevyRecent + ' recente sessies' : 'geen Hevy-data') + '</b></div>' +
    '<div class="pl-row"><span>Voeding</span><b>' + src.nutritionDays + ' van 7 dagen gelogd</b></div>';

  const svg = document.getElementById('coChart');
  drawCoachChart(svg);
  if (!_coChartObs) { _coChartObs = new ResizeObserver(() => drawCoachChart(svg)); _coChartObs.observe(svg); }

  renderCoachReport(d.report, d.reportTs, d.reportReason, !d.fresh);
  if (!d.fresh && d.hasApiKey) generateCoachReport('');
  if (!d.hasApiKey && !d.report) {
    document.getElementById('coReport').innerHTML = '<p class="pl-empty">Geen Anthropic-sleutel ingesteld. De berekende cijfers hierboven werken wel.</p>';
  }
  loadCoachChat();
  loadCoachMemory();
}

// Oordeelkop (G6). Zwaar: het belangrijkste signaal van de engine (overreaching,
// ACWR-spike, aanpassingen in je weekplan, anders je vorm ten opzichte van je
// optimum). Licht: wat de zware zin nog niet zegt, zonder getallen; die staan
// één keer in de legenda van Belasting en vorm.
function coRenderVerdict(d) {
  const or = d.overreaching || {};
  const opt = d.optimalTSB || { min: -10, max: 5 };
  const n = (d.adjustments || []).length;
  const words = ['Geen', 'één', 'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven'];
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  let form = d.tsbJudge == null ? null
    : d.tsbJudge < opt.min ? 'je bent vermoeider dan je optimum'
    : d.tsbJudge > opt.max ? 'je bent frisser dan je optimum'
    : 'je vorm zit in je optimum';
  let heavy;
  if (or.level && or.level !== 'none') heavy = 'Je lichaam geeft signalen van overreaching';
  else if (d.acwrStatus === 'spike') heavy = 'Je belasting stijgt sneller dan je gewend bent';
  else if (n) heavy = 'De engine past ' + (words[n] || n) + (n === 1 ? ' sessie' : ' sessies') + ' van je week aan';
  else if (form) { heavy = cap(form); form = null; }
  else heavy = 'Nog te weinig training voor een oordeel';
  const light = [];
  if (form) light.push(form);
  const rel = { laag: 'ligt onder', normaal: 'ligt in lijn met', verhoogd: 'ligt boven' }[d.acwrStatus];
  if (rel && d.acwr) {
    const t = window.PFTip ? PFTip.term('acwr', 'chronische niveau', _coNum(d.acwr, 2)) : 'chronische niveau';
    light.push('je belasting ' + rel + ' je ' + t);
  }
  if (!n && !(or.level && or.level !== 'none') && d.acwrStatus !== 'spike') light.push('je weekplan blijft zoals het is');
  const lt = light.length ? cap(light.slice(0, 2).join(', ')) + '.' : '';
  document.getElementById('coTitle').innerHTML = _plEsc(heavy) + '.' + (lt ? ' <span class="pf-verdict__light">' + pfGlueTerm(lt) + '</span>' : '');
}

function _coRich(text, cls = 'co-fact') {
  return _plEsc(text).replace(/\[\[(.+?)\]\]/g, '<span class="' + cls + '">$1</span>');
}

function renderCoachReport(report, ts, reason, stale) {
  const box = document.getElementById('coReport');
  const meta = document.getElementById('coReportMeta');
  const prio = document.getElementById('coPrio');
  if (!report) {
    prio.textContent = '';
    box.innerHTML = _coGenerating || stale ? '<div class="co-gen"><span class="pf-skel" style="height:18px;width:70%"></span><span class="pf-skel" style="height:18px;width:90%"></span><span class="pf-skel" style="height:18px;width:60%"></span><span class="pl-note">De coach schrijft je weekrapport…</span></div>' : '';
    meta.textContent = '';
    return;
  }
  prio.innerHTML = _coRich(report.prioriteit || '');
  const when = ts ? new Date(ts) : null;
  const dayNames = ['zo','ma','di','wo','do','vr','za'];
  meta.textContent = stale ? 'wordt bijgewerkt…'
    : 'weekrapport bijgewerkt ' + (when ? dayNames[when.getDay()] + ' ' + when.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : '') + (reason ? ', ' + reason : '');
  box.innerHTML = report.secties.map((s, i) =>
    '<details class="co-sec"' + (i === 0 ? ' open' : '') + '><summary><span class="co-num">' + (i + 1) + '</span><span class="co-sec-t"><b>' + _plEsc(s.titel) +
    '</b><span>' + _coRich(s.samenvatting) + '</span></span></summary><div class="co-sec-b">' +
    (s.tekst ? s.tekst.split(/\n\s*\n/).map(p => '<p>' + _coRich(p.trim()) + '</p>').join('') : '') +
    (s.actie ? '<div class="co-act"><b>Actie</b><span>' + _coRich(s.actie) + '</span></div>' : '') +
    '</div></details>').join('');
  box.classList.toggle('is-stale', !!stale);
}

async function generateCoachReport(note) {
  if (_coGenerating) return;
  _coGenerating = true;
  if (!_coData?.report) renderCoachReport(null, null, null, true);
  else document.getElementById('coReportMeta').textContent = 'wordt bijgewerkt…';
  try {
    const r = await api('/api/coach/report', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note, athlete: S.athlete ? { firstname: S.athlete.firstname, lastname: S.athlete.lastname } : null })
    });
    if (_coData) Object.assign(_coData, { report: r.report, reportTs: r.reportTs, reportReason: r.reportReason, fresh: true });
    _coGenerating = false;
    renderCoachReport(r.report, r.reportTs, r.reportReason, false);
  } catch (e) {
    _coGenerating = false;
    if (_coData?.report) renderCoachReport(_coData.report, _coData.reportTs, _coData.reportReason, false);
    else document.getElementById('coReport').innerHTML = '';
    document.getElementById('coReportMeta').innerHTML = '<span role="alert" style="color:var(--red)">' + _plEsc(e.message) + '</span>';
  } finally {
    _coGenerating = false;
  }
}

// ── Coachgesprek (M6b) ──────────────────────────────────────────────────────
// Berichten staan in coach_messages (GET/POST /api/coach/chat). Een activiteit
// als onderwerp komt binnen via /coach?activiteit=ID ("Verdiep in Coach").
// Een voorstel van de coach is al door de server gevalideerd tegen het
// weekplan; de kaart toont alleen wat de server teruggeeft, nooit eigen cijfers.
// Gesprekken (M6h): _coChat.conversation is het open gesprek (null = nieuw,
// nog zonder berichten; de server maakt het aan bij het eerste bericht).
// fresh houdt een leeg nieuw gesprek vast als de tab opnieuw opent.
let _coTopicId = null;
let _coChat = { messages: [], topic: null, starters: [], sending: false, hasApiKey: true, conversation: null, fresh: false, archive: null, archiveOpen: false };
const CO_DAY = ['Zo','Ma','Di','Wo','Do','Vr','Za'];

async function loadCoachChat() {
  try {
    // Een nieuw onderwerp ("Verdiep in Coach") begint een eigen gesprek.
    if (_coTopicId && _coChat.topic?.id !== _coTopicId) { _coChat.conversation = null; _coChat.fresh = true; }
    const p = new URLSearchParams();
    if (_coTopicId) p.set('activity', _coTopicId);
    if (_coChat.conversation) p.set('conversation', _coChat.conversation.id);
    else if (_coChat.fresh) p.set('new', '1');
    const q = p.toString() ? '?' + p : '';
    const r = await api('/api/coach/chat' + q);
    _coChat = { ..._coChat, conversation: r.conversation || null, messages: r.messages || [], topic: r.topic || null, starters: r.starters || [], hasApiKey: r.hasApiKey };
    if (_coTopicId && !r.topic) _coTopicId = null;
  } catch (e) {
    console.error('[coach chat]', e);
    // Gesprek verdwenen (bijv. andere sessie): terug naar een nieuw gesprek.
    if (_coChat.conversation) { _coChat.conversation = null; _coChat.fresh = true; _coChat.messages = []; }
  }
  renderCoachChat();
  const input = document.getElementById('coInput');
  if (input && !input.dataset.bound) {
    input.dataset.bound = '1';
    input.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); sendCoachMessage(); }
    });
    input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; });
  }
}

function newCoachConversation() {
  if (_coChat.sending) return;
  _coChat = { ..._coChat, conversation: null, fresh: true, messages: [], error: null, archiveOpen: false };
  _coTopicId = null;
  _coChat.topic = null;
  if (location.search) history.replaceState(null, '', location.pathname);
  renderCoachChat();
  loadCoachChat();
  document.getElementById('coInput')?.focus();
}

async function openCoachConversation(id) {
  if (_coChat.sending) return;
  if (_coChat.conversation?.id === id) { _coChat.archiveOpen = false; renderCoachChat(); return; }
  _coChat = { ..._coChat, conversation: { id }, fresh: false, messages: [], error: null, archiveOpen: false };
  _coTopicId = null;
  _coChat.topic = null;
  if (location.search) history.replaceState(null, '', location.pathname);
  renderCoachChat();
  await loadCoachChat();
  document.getElementById('coInput')?.focus();
}

async function toggleCoachArchive() {
  _coChat.archiveOpen = !_coChat.archiveOpen;
  renderCoachChat();
  if (!_coChat.archiveOpen) return;
  try {
    const r = await api('/api/coach/conversations');
    _coChat.archive = r.conversations || [];
  } catch (e) {
    _coChat.archive = { error: e.message };
  }
  renderCoachChat();
  document.querySelector('#coArchive button')?.focus();
}

// Datum in het archief: vandaag, gisteren, weekdag binnen een week, anders 12 dec (met jaar als het een ander jaar is).
function _coConvDate(ts) {
  const d = new Date(ts), now = new Date();
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return 'vandaag ' + d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  if (diff === 1) return 'gisteren';
  if (diff > 1 && diff < 7) return d.toLocaleDateString('nl-NL', { weekday: 'long' });
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

function _coArchiveHtml() {
  const a = _coChat.archive;
  if (a === null) return '<p class="pl-note">Gesprekken laden…</p>';
  if (a.error) return '<p class="co-err" role="alert">' + _plEsc(a.error) + '</p>';
  if (!a.length) return '<p class="pl-note">Nog geen eerdere gesprekken. Je gesprekken verschijnen hier zodra je iets aan de coach vraagt.</p>';
  return '<ul class="co-arch-list">' + a.map(c => {
    const cur = _coChat.conversation?.id === c.id;
    return '<li><button type="button" class="co-arch-item"' + (cur ? ' aria-current="true"' : '') + ' onclick="openCoachConversation(' + c.id + ')">' +
      '<span class="co-arch-t">' + _plEsc(c.title || 'Gesprek zonder titel') + '</span>' +
      '<span class="co-arch-d">' + _plEsc(_coConvDate(c.last_active_at)) + '</span></button></li>';
  }).join('') + '</ul>';
}

function clearCoachTopic() {
  _coTopicId = null;
  _coChat.topic = null;
  if (location.search) history.replaceState(null, '', location.pathname);
  renderCoachChat();
  loadCoachChat();
}

function _coParas(text) {
  return String(text || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
    .map(p => '<p>' + _coRich(p, 'co-chat-num').replace(/\n/g, '<br>') + '</p>').join('');
}

function _coProposalHtml(m) {
  const p = m.proposal;
  const n = p.wijzigingen.length;
  const rows = p.wijzigingen.map(w => {
    const d = CO_DAY[new Date(w.datum + 'T12:00:00Z').getUTCDay()];
    const line = w.van
      ? '<s>' + _plEsc(w.van) + '</s><br>' + _plEsc(w.naar)
      : _plEsc(w.naar);
    return '<div class="co-adj"><span class="co-adj-d">' + d + '</span><div>' + line + (w.reden ? '<small>' + _plEsc(w.reden) + '</small>' : '') + '</div></div>';
  }).join('');
  let foot;
  const busy = _coChat.deciding === m.id;
  const err = _coChat.propErr && _coChat.propErr.id === m.id
    ? '<small class="co-err" role="alert">' + _plEsc(_coChat.propErr.text) + '</small>' : '';
  if (p.status === 'open') {
    foot = '<div class="co-prop-acts">' +
      '<button type="button" class="pf-btn-soft pf-btn-soft--primary"' + (busy ? ' disabled' : '') + ' onclick="decideCoachProposal(' + m.id + ',\'toepassen\')">' + (busy ? 'Bezig…' : 'Toepassen') + '</button>' +
      '<button type="button" class="pf-btn-soft"' + (busy ? ' disabled' : '') + ' onclick="decideCoachProposal(' + m.id + ',\'afwijzen\')">Niet doen</button></div>' +
      '<small>Bij Toepassen bouwt de planner de sessies opnieuw op, met het fietsplafond rond je beentraining. Vaste sessies blijven staan.</small>' + err;
  } else if (p.status === 'toegepast') {
    const notes = (p.toepassing?.notities || []).map(n => '<small>' + _plEsc(n) + '</small>').join('');
    foot = '<div class="co-prop-acts"><span class="pf-chip pf-chip--sm pf-chip--ok">Toegepast</span>' +
      (p.toepassing ? '<button type="button" class="pf-btn-text"' + (busy ? ' disabled' : '') + ' onclick="decideCoachProposal(' + m.id + ',\'ongedaan\')">Ongedaan maken</button>' : '') +
      '</div>' + notes + err;
  } else {
    foot = '<span class="pf-chip pf-chip--sm">' + (p.status === 'teruggedraaid' ? 'Ongedaan gemaakt' : 'Niet gedaan') + '</span>';
  }
  return '<div class="co-prop' + (p.status !== 'open' ? ' is-closed' : '') + '">' +
    '<div class="co-prop-h"><b>Voorstel voor je schema</b><span class="pf-chip pf-chip--sm pf-chip--info">' + n + (n === 1 ? ' wijziging' : ' wijzigingen') + '</span></div>' +
    '<p class="co-prop-s">' + _plEsc(p.samenvatting) + '</p>' + rows + foot + '</div>';
}

function renderCoachChat() {
  const log = document.getElementById('coLog');
  if (!log) return;
  const c = _coChat;

  const arch = document.getElementById('coArchive'), archBtn = document.getElementById('coArchiveBtn');
  if (arch) {
    arch.classList.toggle('hidden', !c.archiveOpen);
    arch.innerHTML = c.archiveOpen ? _coArchiveHtml() : '';
    archBtn.setAttribute('aria-expanded', c.archiveOpen ? 'true' : 'false');
  }
  const meta = document.getElementById('coConvMeta');
  if (meta) meta.textContent = c.conversation?.started_at ? 'Gestart ' + _coConvDate(c.conversation.started_at) : (c.messages.length ? '' : 'Nieuw gesprek');
  const newBtn = document.getElementById('coNewBtn');
  if (newBtn) newBtn.disabled = c.sending;

  const ctx = document.getElementById('coCtx');
  if (c.topic) {
    ctx.classList.remove('hidden');
    ctx.innerHTML = '<span class="pl-note">Over</span><span class="co-ctx-chip">' + _plEsc(c.topic.label) +
      '<button type="button" onclick="clearCoachTopic()" aria-label="Onderwerp verwijderen">' +
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg></button></span>';
  } else {
    ctx.classList.add('hidden');
    ctx.innerHTML = '';
  }

  let html = '';
  if (!c.messages.length) {
    const hello = c.topic
      ? 'Wat wil je weten over je ' + c.topic.noun + '? Ik heb de cijfers van de engine en je week erbij.'
      : 'Vraag me alles over je training, of vertel hoe je je voelt. Als je schema anders moet, stel ik een wijziging voor en beslis jij.';
    html += '<div class="co-msg co"><p>' + _plEsc(hello) + '</p></div>';
  }
  let lastTopic = null;
  for (const m of c.messages) {
    if (m.role === 'user') {
      if (m.activity_label && m.activity_label !== lastTopic) html += '<div class="co-topic">Over ' + _plEsc(m.activity_label) + '</div>';
      lastTopic = m.activity_label || lastTopic;
      const q = m.quote ? '<div class="co-msg-quote"><small>Uit ' + _plEsc(m.quote.source) + '</small><span>' + _plEsc(m.quote.text) + '</span></div>' : '';
      html += '<div class="co-msg me">' + q + _plEsc(m.content).replace(/\n/g, '<br>') + '</div>';
    } else {
      html += '<div class="co-msg co">' + _coParas(m.content) + '</div>';
      html += _coDataNoteHtml(m);
      if (m.proposal) html += _coProposalHtml(m);
      if (m.settings_proposal) html += _coSettingsProposalHtml(m);
      html += _coMemNoteHtml(m);
    }
  }
  if (c.sending) html += '<div class="co-msg co co-typing" aria-label="De coach typt"><i></i><i></i><i></i></div>';
  if (c.error) html += '<p class="co-err" role="alert">' + _plEsc(c.error) + '</p>';
  log.innerHTML = html;
  log.scrollTop = log.scrollHeight;

  const topicAsked = c.topic && c.messages.some(m => m.role === 'user' && m.activity_id === c.topic.id);
  const showStarters = !c.sending && c.hasApiKey && (!c.messages.length || (c.topic && !topicAsked));
  document.getElementById('coStarters').innerHTML = showStarters
    ? c.starters.map((q, i) => '<button type="button" class="co-starter" data-i="' + i + '">' + _plEsc(q) + '</button>').join('')
    : '';
  document.querySelectorAll('#coStarters .co-starter').forEach(b => {
    b.onclick = () => sendCoachMessage(null, c.starters[Number(b.dataset.i)]);
  });

  const qEl = document.getElementById('coQuote');
  if (qEl) {
    qEl.classList.toggle('hidden', !c.quote);
    qEl.innerHTML = c.quote
      ? '<div class="pf-quote__body"><span class="pf-quote__src">Citaat uit ' + _plEsc(c.quote.source) + '</span><p class="pf-quote__text">' + _plEsc(c.quote.text) + '</p></div>' +
        '<button type="button" class="pf-quote__x" onclick="clearCoachQuote()" aria-label="Citaat verwijderen">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg></button>'
      : '';
  }

  const input = document.getElementById('coInput'), send = document.getElementById('coSend');
  if (c.hasApiKey) input.placeholder = c.quote ? 'Wat wil je hierover vragen of zeggen?' : 'Vraag of vertel iets';
  input.disabled = !c.hasApiKey;
  send.disabled = c.sending || !c.hasApiKey;
  if (!c.hasApiKey) input.placeholder = 'Geen Anthropic-sleutel ingesteld';
}

async function sendCoachMessage(ev, preset) {
  if (ev) ev.preventDefault();
  if (_coChat.sending) return;
  const input = document.getElementById('coInput');
  const text = (preset || input.value).trim();
  if (!text) { input.focus(); return; }
  const quote = _coChat.quote || null;
  const optimistic = { id: 'tmp', role: 'user', content: text, quote, activity_id: _coChat.topic?.id ?? null, activity_label: _coChat.topic?.label ?? null };
  _coChat.messages = [..._coChat.messages, optimistic];
  _coChat.sending = true; _coChat.error = null;
  // Het citaat hoort bij dit bericht: direct uit het invoerveld, terug bij een fout.
  if (_coChat.quote === quote) _coChat.quote = null;
  if (!preset) { input.value = ''; input.style.height = 'auto'; }
  renderCoachChat();
  try {
    const r = await api('/api/coach/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text, conversationId: _coChat.conversation?.id ?? null, activityId: _coChat.topic?.id ?? null, quote,
        athlete: S.athlete ? { firstname: S.athlete.firstname } : null,
      }),
    });
    _coChat.messages = _coChat.messages.filter(m => m !== optimistic).concat(r.messages || []);
    if (r.conversation) { _coChat.conversation = r.conversation; _coChat.fresh = false; _coChat.archive = null; }
    const coachMsg = (r.messages || []).find(m => m.role === 'assistant');
    if (coachMsg) rememberFromCoachMessage(coachMsg.id);
    if (coachMsg?.data_log?.length) _coRefreshAfterData();
  } catch (e) {
    _coChat.messages = _coChat.messages.filter(m => m !== optimistic);
    // Was er al iets vastgelegd, dan staat de bon toch in het gesprek.
    if (Array.isArray(e.body?.messages) && e.body.messages.length) {
      _coChat.messages = _coChat.messages.concat({ ...optimistic, id: 'tmp-' + Date.now() }, e.body.messages);
      _coRefreshAfterData();
    }
    // Het bericht kan al in een (nieuw) gesprek staan: daar blijven bij opnieuw proberen.
    if (e.body?.conversation) { _coChat.conversation = e.body.conversation; _coChat.fresh = false; _coChat.archive = null; }
    _coChat.error = e.message;
    if (!_coChat.quote) _coChat.quote = quote;
    if (!preset) input.value = text;
  } finally {
    _coChat.sending = false;
    renderCoachChat();
    input.focus();
  }
}

// ── Gegevens uit het gesprek (M6j) ──────────────────────────────────────────
// Metingen (gewicht, slaap, voedingsregel) legt de coach direct vast; onder het
// antwoord staat een bon met Ongedaan maken. Instellingen en doelen komen als
// kaart met Toepassen of Niet doen. Teksten en oude waarden maakt de server.
// Andere tabs lezen S.data en de engine-staat: na een wijziging opnieuw laden.
function _coRefreshAfterData() {
  Promise.allSettled([loadUserData(), loadFullState()]);
}

function _coDataNoteHtml(m) {
  const log = Array.isArray(m.data_log) ? m.data_log : [];
  if (!log.length) return '';
  const err = _coChat.dataErr && _coChat.dataErr.id === m.id
    ? '<small class="co-err" role="alert">' + _plEsc(_coChat.dataErr.text) + '</small>' : '';
  return log.map(e => {
    const busy = _coChat.dataBusy === m.id + ':' + e.id;
    const done = e.status === 'ongedaan';
    const was = !done && e.was ? ' <small>(was ' + _plEsc(e.was) + ')</small>' : '';
    const btn = done ? '' : '<button type="button" class="pf-btn-text"' + (busy ? ' disabled' : '') +
      ' onclick="undoCoachData(' + m.id + ',\'' + e.id + '\')" aria-label="Ongedaan maken: ' + _plEsc(e.tekst) + '">' + (busy ? 'Bezig…' : 'Ongedaan maken') + '</button>';
    return '<div class="co-mem-note co-data-note' + (done ? ' is-undone' : '') + '">' +
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (done ? '<path d="M9 14l-4-4 4-4M5 10h9a5 5 0 0 1 0 10h-2"/>' : '<path d="M20 6L9 17l-5-5"/>') + '</svg>' +
      '<span><b>' + (done ? 'Ongedaan gemaakt:' : 'Vastgelegd:') + '</b> ' + _plEsc(e.tekst) + was + '</span>' + btn + '</div>';
  }).join('') + err;
}

async function undoCoachData(id, entry) {
  if (_coChat.dataBusy) return;
  _coChat.dataBusy = id + ':' + entry; _coChat.dataErr = null;
  renderCoachChat();
  try {
    const r = await api('/api/coach/data/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entry }) });
    if (r.message) _coChat.messages = _coChat.messages.map(m => (m.id === id ? r.message : m));
    _coRefreshAfterData();
  } catch (e) {
    _coChat.dataErr = { id, text: e.message };
  } finally {
    _coChat.dataBusy = null;
  }
  renderCoachChat();
}

function _coSettingsProposalHtml(m) {
  const p = m.settings_proposal;
  const n = p.wijzigingen.length;
  const rows = p.wijzigingen.map(w =>
    '<div class="co-adj co-adj--field"><span class="co-adj-f">' + _plEsc(w.label) + '</span><div>' + (w.oud == null ? '<span class="co-adj-new">Nog niet ingesteld</span>' : '<s>' + _plEsc(w.van) + '</s>') + '<br>' + _plEsc(w.naar) +
    (w.reden ? '<small>' + _plEsc(w.reden) + '</small>' : '') + '</div></div>').join('');
  const busy = _coChat.deciding === 's' + m.id;
  const err = _coChat.propErr && _coChat.propErr.id === 's' + m.id
    ? '<small class="co-err" role="alert">' + _plEsc(_coChat.propErr.text) + '</small>' : '';
  let foot;
  if (p.status === 'open') {
    foot = '<div class="co-prop-acts">' +
      '<button type="button" class="pf-btn-soft pf-btn-soft--primary"' + (busy ? ' disabled' : '') + ' onclick="decideCoachSettings(' + m.id + ',\'toepassen\')">' + (busy ? 'Bezig…' : 'Toepassen') + '</button>' +
      '<button type="button" class="pf-btn-soft"' + (busy ? ' disabled' : '') + ' onclick="decideCoachSettings(' + m.id + ',\'afwijzen\')">Niet doen</button></div>' +
      '<small>De engine rekent daarna met de nieuwe waarden. Je kunt het altijd terugzetten in Instellingen.</small>' + err;
  } else if (p.status === 'toegepast') {
    foot = '<div class="co-prop-acts"><span class="pf-chip pf-chip--sm pf-chip--ok">Toegepast</span>' +
      '<button type="button" class="pf-btn-text"' + (busy ? ' disabled' : '') + ' onclick="decideCoachSettings(' + m.id + ',\'ongedaan\')">Ongedaan maken</button></div>' + err;
  } else {
    foot = '<span class="pf-chip pf-chip--sm">' + (p.status === 'teruggedraaid' ? 'Ongedaan gemaakt' : 'Niet gedaan') + '</span>';
  }
  return '<div class="co-prop' + (p.status !== 'open' ? ' is-closed' : '') + '">' +
    '<div class="co-prop-h"><b>Voorstel voor je gegevens</b><span class="pf-chip pf-chip--sm pf-chip--info">' + n + (n === 1 ? ' wijziging' : ' wijzigingen') + '</span></div>' +
    '<p class="co-prop-s">' + _plEsc(p.samenvatting) + '</p>' + rows + foot + '</div>';
}

async function decideCoachSettings(id, besluit) {
  if (_coChat.deciding) return;
  _coChat.deciding = 's' + id; _coChat.propErr = null;
  renderCoachChat();
  try {
    const r = await api('/api/coach/settings-proposal/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ besluit }) });
    if (r.message) _coChat.messages = _coChat.messages.map(m => (m.id === id ? r.message : m));
    if (besluit !== 'afwijzen') _coRefreshAfterData();
  } catch (e) {
    _coChat.propErr = { id: 's' + id, text: e.message };
  } finally {
    _coChat.deciding = null;
  }
  renderCoachChat();
}

// ── Geheugen van de coach (M6i) ─────────────────────────────────────────────
// Na elk coachantwoord vraagt de tab de server om te bepalen wat er te
// onthouden valt (POST /api/coach/chat/:id/memory). Het antwoord wacht daar
// niet op; de melding "Onthouden: …" verschijnt eronder zodra het klaar is.
// De lijst in de rail is de volledige inhoud van het geheugen, aan te passen
// en te verwijderen. Alleen woorden van de atleet, nooit engine-cijfers.
let _coMem = { items: null, categories: ['blessure', 'voorkeur', 'afspraak', 'gevoel', 'doel'], editing: null, error: null, busy: null };
const CO_MEM_LABEL = { blessure: 'Blessure', voorkeur: 'Voorkeur', afspraak: 'Afspraak', gevoel: 'Gevoel', doel: 'Doel', lichaam: 'Lichaam en drempels', beschikbaarheid: 'Beschikbaarheid', achtergrond: 'Achtergrond' };

async function loadCoachMemory() {
  try {
    const r = await api('/api/coach/memory');
    _coMem.items = r.memory || [];
    if (r.categories) _coMem.categories = r.categories;
    _coMem.error = null;
  } catch (e) {
    _coMem.error = e.message;
    if (!_coMem.items) _coMem.items = [];
  }
  renderCoachMemory();
}

async function rememberFromCoachMessage(id) {
  try {
    const r = await api('/api/coach/chat/' + id + '/memory', { method: 'POST' });
    const m = _coChat.messages.find(x => x.id === id);
    if (m) m.memory_notes = r.notes || [];
    if (r.memory) { _coMem.items = r.memory; renderCoachMemory(); }
    if (r.notes && r.notes.length) renderCoachChat();
  } catch (e) {
    console.warn('[coach geheugen]', e.message);
  }
}

function _coMemNoteHtml(m) {
  const notes = Array.isArray(m.memory_notes) ? m.memory_notes : [];
  if (!notes.length) return '';
  const add = notes.filter(n => n.op !== 'schrappen').map(n => n.fact);
  const del = notes.filter(n => n.op === 'schrappen').map(n => n.fact);
  const parts = [];
  if (add.length) parts.push('<b>Onthouden:</b> ' + add.map(_plEsc).join('; '));
  if (del.length) parts.push('<b>Vergeten:</b> ' + del.map(_plEsc).join('; '));
  return '<div class="co-mem-note"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6c0 2.2 1.2 3.6 2.4 4.8.8.8 1.6 1.7 1.6 3.2h4c0-1.5.8-2.4 1.6-3.2C16.8 12.6 18 11.2 18 9a6 6 0 0 0-6-6zM10 21h4"/></svg>' +
    '<span>' + parts.join(' · ') + '</span>' +
    '<button type="button" class="pf-btn-text" onclick="focusCoachMemory()">Bekijk</button></div>';
}

function focusCoachMemory() {
  const t = document.getElementById('coMemTile');
  if (!t) return;
  t.scrollIntoView({ behavior: 'smooth', block: 'start' });
  t.querySelector('h2')?.setAttribute('tabindex', '-1');
  t.querySelector('h2')?.focus({ preventScroll: true });
}

function renderCoachMemory() {
  const box = document.getElementById('coMem');
  if (!box) return;
  const items = _coMem.items;
  const count = document.getElementById('coMemCount');
  if (count) count.textContent = items && items.length ? items.length + (items.length === 1 ? ' punt' : ' punten') : '';
  if (items === null) { box.innerHTML = '<span class="pf-skel" style="height:40px"></span>'; return; }
  let html = '';
  if (!items.length) {
    html = '<p class="pl-note">Nog niets. Vertel de coach over blessures, voorkeuren of afspraken en hij onthoudt ze voor volgende gesprekken. Je ziet altijd wat hij onthoudt en kunt het hier aanpassen.</p>';
  } else {
    html = '<ul class="co-mem-list">' + items.map(f => {
      if (_coMem.editing === f.id) {
        const opts = _coMem.categories.map(c => '<option value="' + c + '"' + (c === f.category ? ' selected' : '') + '>' + (CO_MEM_LABEL[c] || c) + '</option>').join('');
        return '<li class="co-mem-item is-edit"><form onsubmit="saveCoachMemory(event,' + f.id + ')">' +
          '<label class="sr-only" for="coMemFact' + f.id + '">Wat de coach onthoudt</label>' +
          '<textarea id="coMemFact' + f.id + '" rows="2" maxlength="200">' + _plEsc(f.fact) + '</textarea>' +
          '<div class="co-mem-edit-row"><label class="sr-only" for="coMemCat' + f.id + '">Soort</label><select id="coMemCat' + f.id + '">' + opts + '</select>' +
          '<button type="submit" class="pf-btn-soft pf-btn-soft--primary"' + (_coMem.busy === f.id ? ' disabled' : '') + '>Opslaan</button>' +
          '<button type="button" class="pf-btn-text" onclick="editCoachMemory(null)">Annuleren</button></div></form></li>';
      }
      return '<li class="co-mem-item"><span class="pf-chip pf-chip--sm">' + _plEsc(CO_MEM_LABEL[f.category] || f.category) + '</span>' +
        '<p>' + _plEsc(f.fact) + '</p>' +
        '<div class="co-mem-acts">' +
        '<button type="button" class="pf-btn-text" onclick="editCoachMemory(' + f.id + ')" aria-label="Pas aan: ' + _plEsc(f.fact) + '">Aanpassen</button>' +
        '<button type="button" class="pf-btn-text"' + (_coMem.busy === f.id ? ' disabled' : '') + ' onclick="deleteCoachMemory(' + f.id + ')" aria-label="Verwijder: ' + _plEsc(f.fact) + '">Verwijderen</button>' +
        '</div></li>';
    }).join('') + '</ul>';
  }
  if (_coMem.error) html += '<p class="co-err" role="alert">' + _plEsc(_coMem.error) + '</p>';
  box.innerHTML = html;
  if (currentTab === 'geheugen') renderMemoryPage();
}

function editCoachMemory(id) {
  _coMem.editing = id; _coMem.error = null;
  renderCoachMemory();
  if (id != null) document.getElementById('coMemFact' + id)?.focus();
}

async function saveCoachMemory(ev, id) {
  ev.preventDefault();
  const fact = document.getElementById('coMemFact' + id).value;
  const category = document.getElementById('coMemCat' + id).value;
  _coMem.busy = id;
  try {
    const r = await api('/api/coach/memory/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fact, category }) });
    _coMem.items = _coMem.items.map(f => (f.id === id ? r.fact : f));
    _coMem.editing = null; _coMem.error = null;
  } catch (e) {
    _coMem.error = e.message;
  } finally {
    _coMem.busy = null;
    renderCoachMemory();
  }
}

async function deleteCoachMemory(id) {
  _coMem.busy = id;
  renderCoachMemory();
  try {
    await api('/api/coach/memory/' + id, { method: 'DELETE' });
    _coMem.items = _coMem.items.filter(f => f.id !== id);
    _coMem.error = null;
  } catch (e) {
    _coMem.error = e.message;
  } finally {
    _coMem.busy = null;
    renderCoachMemory();
  }
}

// ── Coach › Geheugen (M6m) ──────────────────────────────────────────────────
// Subpagina met links de kaart (overzicht en filter) en rechts de volledige
// lijst; het geselecteerde punt staat onder de kaart en is daar te bewerken:
// tekst en soort, koppelingen (PUT /links, server toetst tegen vaste lijsten),
// vervaldatum, vergeten. Deelt _coMem met de rail op de Coach-tab.
const GH_KIND_LABEL = { oefening: 'Oefening', spiergroep: 'Spiergroep', sessietype: 'Sessietype', sport: 'Sport', weekdag: 'Weekdag', doel: 'Doel', gesprek: 'Gesprek', punt: 'Ander punt' };
let _gh = { targets: null, profile: null, profileError: null, sel: null, filter: null, editing: false, confirmDel: false, addKind: 'oefening', busy: false, error: null, loading: false };

// Coachprofiel (P2): de kaart toont alle knopen van GET /api/coach/profile.
// Site-regels zijn live gelezen en alleen-lezen (link naar de bronpagina);
// geheugenregels komen uit _coMem en zijn hier te bewerken.
function _ghNodeKeys() { return _gh.profile?.nodes?.length ? _gh.profile.nodes.map(n => n.key) : _coMem.categories; }
function _ghNodeLabel(k) { return _gh.profile?.nodes?.find(n => n.key === k)?.label || CO_MEM_LABEL[k] || k; }
function _ghSiteLines() {
  const out = [];
  for (const n of _gh.profile?.nodes || []) for (const l of n.lines || []) {
    if (l.origin === 'site') out.push({ idx: out.length, node: n.key, text: l.display || l.text, href: l.href || '' });
  }
  return out;
}
function _ghHrefLabel(href) { const t = tabFromPath(href); return (t && TAB_TITLES[t]) || href; }
// Link naar een bronpagina binnen de SPA zonder herladen.
function ghGo(ev, href) {
  const t = tabFromPath(href);
  if (!t) return;
  ev.preventDefault();
  showTab(t);
  window.scrollTo(0, 0);
}

function openCoachMemoryPage() { showTab('geheugen'); window.scrollTo(0, 0); }

function _ghDate(iso) {
  if (!iso) return '';
  const d = new Date(String(iso).length <= 10 ? iso + 'T12:00:00' : iso);
  return isNaN(d) ? '' : d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }).replace('.', '');
}
function _ghTodayISO() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function _ghConvLabel(id) {
  const hit = (_gh.targets?.gesprek || []).find(t => String(t.target) === String(id));
  return hit ? hit.label : 'Gesprek ' + id;
}
function _ghItem(id) { return (_coMem.items || []).find(f => f.id === id) || null; }

async function renderMemoryPage(reload) {
  if (reload && !_gh.loading) {
    _gh.loading = true;
    const [, t, prof] = await Promise.all([
      loadCoachMemory(),
      api('/api/coach/memory/targets').catch(e => { _gh.error = e.message; return null; }),
      api('/api/coach/profile').catch(e => { _gh.profileError = e.message; return null; }),
    ]);
    if (t && t.targets) _gh.targets = t.targets;
    if (prof && prof.nodes) { _gh.profile = prof; _gh.profileError = null; }
    _gh.loading = false;
  }
  const items = _coMem.items;
  if (!document.getElementById('ghTitle')) return;
  if (items === null) return;
  if (_gh.sel?.type === 'pt' && !_ghItem(_gh.sel.id)) _gh.sel = null;
  if (_gh.sel?.type === 'st' && !_ghSiteLines()[Number(_gh.sel.key)]) _gh.sel = null;
  _ghRenderHead(items);
  _ghRenderMap(items);
  _ghRenderDetail();
  _ghRenderList(items);
}

function _ghRenderHead(items) {
  const n = items.length;
  const exp = items.filter(f => f.expired).length;
  const linked = items.filter(f => (f.links || []).length).length;
  const injuries = items.filter(f => f.category === 'blessure' && !f.expired).length;
  const siteN = _ghSiteLines().length;
  const memN = n - exp;
  const empty = _ghNodeKeys().filter(k => !_ghSiteLines().some(l => l.node === k) && !items.some(f => f.category === k && !f.expired)).map(_ghNodeLabel);
  let heavy, light;
  if (!n && !siteN) {
    heavy = 'De coach weet nog niets van je';
    light = 'Vul je doelen en instellingen in en vertel hem in het gesprek over blessures, voorkeuren of afspraken.';
  } else {
    const total = siteN + memN;
    heavy = 'De coach kent ' + total + (total === 1 ? ' ding' : ' dingen') + ' over je';
    const parts = [];
    if (siteN) parts.push(siteN + ' uit de site, live bijgewerkt');
    parts.push(memN ? memN + ' uit gesprekken of door jou toegevoegd' : 'nog niets uit gesprekken');
    light = parts.join(', ') + '.';
    if (exp) light += exp === 1 ? ' Eén punt is verlopen en telt niet meer mee.' : ' ' + exp + ' punten zijn verlopen en tellen niet meer mee.';
    else if (injuries) light += injuries === 1 ? ' Eén blessurepunt, dat hij meeneemt bij elke sessie die eraan gekoppeld is.' : ' ' + injuries + ' blessurepunten, die hij meeneemt bij de sessies die eraan gekoppeld zijn.';
    if (empty.length) light += ' Nog leeg: ' + empty.join(', ') + '.';
  }
  document.getElementById('ghTitle').innerHTML = _plEsc(heavy) + '. <span class="pf-verdict__light">' + _plEsc(light) + '</span>';
  const chips = [];
  if (exp) chips.push('<span class="pf-chip pf-chip--warn">' + exp + ' verlopen</span>');
  const dated = items.filter(f => f.expires_at && !f.expired).length;
  if (dated) chips.push('<span class="pf-chip">' + dated + ' met vervaldatum</span>');
  if (n) chips.push('<span class="pf-chip">' + linked + ' van ' + n + ' gekoppeld</span>');
  if (_gh.profileError) chips.push('<span class="pf-chip pf-chip--warn">Site-regels niet geladen</span>');
  document.getElementById('ghChips').innerHTML = chips.join('');
}

// Welke kaartknopen horen bij de huidige selectie (voor oplichten en dimmen).
function _ghFocus(items, lay) {
  const sel = _gh.sel;
  if (!sel) return null;
  const on = new Set();
  if (sel.type === 'cat') {
    on.add('cat:' + sel.key);
    items.filter(f => f.category === sel.key).forEach(f => on.add('pt:' + f.id));
  } else if (sel.type === 'tg') {
    on.add('tg:' + sel.key);
    const t = lay.targets.find(x => x.key === sel.key);
    (t ? t.ids : []).forEach(id => on.add('pt:' + id));
  } else if (sel.type === 'st') {
    const l = _ghSiteLines()[Number(sel.key)];
    on.add('pt:s' + sel.key);
    if (l) on.add('cat:' + l.node);
  } else if (sel.type === 'pt') {
    on.add('pt:' + sel.id);
    for (const e of lay.edges) {
      if (e.from === 'pt:' + sel.id) on.add(e.to);
      if (e.to === 'pt:' + sel.id) on.add(e.from);
    }
  }
  return on;
}

function _ghRenderMap(items) {
  const svg = document.getElementById('ghMap');
  const narrow = (svg.parentElement?.clientWidth || 800) < 560;
  const siteItems = _ghSiteLines().map(l => ({ id: 's' + l.idx, category: l.node, site: true, links: [] }));
  const lay = PFMemoryMap.layout([...siteItems, ...items], { size: narrow ? 'narrow' : 'wide', categories: _ghNodeKeys(), catLabel: _ghNodeLabel, convLabel: _ghConvLabel });
  svg.setAttribute('viewBox', '0 0 ' + lay.W + ' ' + lay.H);
  svg.classList.toggle('is-narrow', narrow);
  const pos = new Map();
  lay.cats.forEach(c => pos.set('cat:' + c.key, c));
  lay.points.forEach(p => pos.set('pt:' + p.id, p));
  lay.targets.forEach(t => pos.set('tg:' + t.key, t));
  const on = _ghFocus(items, lay);
  const st = id => on ? (on.has(id) ? ' is-on' : ' is-dim') : '';
  let edges = '', nodes = '';
  for (const e of lay.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) continue;
    const hot = on && on.has(e.from) && on.has(e.to) && (_gh.sel.type !== 'pt' || e.from === 'pt:' + _gh.sel.id || e.to === 'pt:' + _gh.sel.id || e.type === 'cat');
    const cls = 'gh-e gh-e--' + e.type + (on ? (hot ? ' is-on' : ' is-dim') : '');
    if (e.type === 'punt') {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 30;
      edges += '<path class="' + cls + '" d="M' + a.x.toFixed(1) + ' ' + a.y.toFixed(1) + ' Q' + mx.toFixed(1) + ' ' + my.toFixed(1) + ' ' + b.x.toFixed(1) + ' ' + b.y.toFixed(1) + '"/>';
    } else {
      edges += '<line class="' + cls + '" x1="' + a.x.toFixed(1) + '" y1="' + a.y.toFixed(1) + '" x2="' + b.x.toFixed(1) + '" y2="' + b.y.toFixed(1) + '"/>';
    }
  }
  for (const t of lay.targets) {
    const id = 'tg:' + t.key;
    const kind = GH_KIND_LABEL[t.kind] || t.kind;
    nodes += '<g class="gh-n gh-n-tg gh-n-tg--' + (t.kind === 'gesprek' ? 'conv' : 'link') + st(id) + '" tabindex="0" role="button" data-sel="' + _plEsc(id) + '" aria-pressed="' + (_gh.sel?.type === 'tg' && _gh.sel.key === t.key) + '" aria-label="' + _plEsc(kind + ': ' + t.label + ', ' + t.count + (t.count === 1 ? ' punt' : ' punten')) + '">' +
      '<title>' + _plEsc(kind + ': ' + t.label) + '</title>' +
      '<rect x="' + (t.x - t.w / 2).toFixed(1) + '" y="' + (t.y - 13).toFixed(1) + '" width="' + t.w + '" height="26" rx="13"/>' +
      '<text x="' + t.x.toFixed(1) + '" y="' + (t.y + 4).toFixed(1) + '" text-anchor="middle">' + _plEsc(t.short) + '</text></g>';
  }
  for (const c of lay.cats) {
    const id = 'cat:' + c.key;
    nodes += '<g class="gh-n gh-n-cat' + (c.count ? '' : ' is-empty') + st(id) + '" tabindex="0" role="button" data-sel="' + id + '" aria-pressed="' + (_gh.sel?.type === 'cat' && _gh.sel.key === c.key) + '" aria-label="' + _plEsc(c.label + ', ' + c.count + (c.count === 1 ? ' punt' : ' punten') + '; filter de lijst') + '">' +
      '<circle cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="' + PFMemoryMap.CAT_R + '"/>' +
      (() => {
        const lines = PFMemoryMap.labelLines(c.label);
        const y0 = c.y - (lines.length === 1 ? 1 : 8);
        return lines.map((t, i) => '<text x="' + c.x.toFixed(1) + '" y="' + (y0 + i * 13).toFixed(1) + '" text-anchor="middle">' + _plEsc(t) + '</text>').join('') +
          '<text class="gh-n-cnt" x="' + c.x.toFixed(1) + '" y="' + (y0 + lines.length * 13 + 1).toFixed(1) + '" text-anchor="middle">' + c.count + '</text>';
      })() + '</g>';
  }
  const siteLines = _ghSiteLines();
  for (const p of lay.points) {
    const id = 'pt:' + p.id;
    if (p.site) {
      const l = siteLines[Number(String(p.id).slice(1))];
      const pressed = _gh.sel?.type === 'st' && 's' + _gh.sel.key === p.id;
      const lbl = (l?.text || '') + ' (uit de site)';
      const r = pressed ? 6.5 : 5;
      nodes += '<g class="gh-n gh-n-pt gh-n-pt--site' + st(id) + '" tabindex="0" role="button" data-sel="st:' + String(p.id).slice(1) + '" aria-pressed="' + pressed + '" aria-label="' + _plEsc(lbl) + '">' +
        '<title>' + _plEsc(lbl) + '</title>' +
        '<circle class="gh-hit" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="14"/>' +
        '<rect x="' + (p.x - r).toFixed(1) + '" y="' + (p.y - r).toFixed(1) + '" width="' + (2 * r) + '" height="' + (2 * r) + '" rx="2.5"/></g>';
      continue;
    }
    const f = _ghItem(p.id);
    nodes += '<g class="gh-n gh-n-pt' + (p.expired ? ' is-exp' : '') + st(id) + '" tabindex="0" role="button" data-sel="' + id + '" aria-pressed="' + (_gh.sel?.type === 'pt' && _gh.sel.id === p.id) + '" aria-label="' + _plEsc((f?.fact || '') + (p.expired ? ' (verlopen)' : '')) + '">' +
      '<title>' + _plEsc((f?.fact || '') + (p.expired ? ' (verlopen)' : '')) + '</title>' +
      '<circle class="gh-hit" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="14"/>' +
      '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (_gh.sel?.type === 'pt' && _gh.sel.id === p.id ? 9 : 7) + '"/></g>';
  }
  svg.innerHTML = '<g class="gh-edges">' + edges + '</g>' + nodes;
  const note = document.getElementById('ghMapNote');
  note.textContent = lay.hidden ? 'Nog ' + lay.hidden + (lay.hidden === 1 ? ' koppeling staat' : ' koppelingen staan') + ' niet op de kaart om hem leesbaar te houden; je ziet ze bij het punt zelf.' : '';
  note.classList.toggle('hidden', !lay.hidden);
  if (!svg._ghBound) {
    svg._ghBound = true;
    new ResizeObserver(() => {
      const n = (svg.parentElement?.clientWidth || 800) < 560;
      if (n !== svg.classList.contains('is-narrow') && currentTab === 'geheugen') _ghRenderMap(_coMem.items || []);
    }).observe(svg.parentElement);
    const pick = el => {
      const g = el.closest('[data-sel]');
      if (!g) return;
      const v = g.getAttribute('data-sel');
      const kind = v.slice(0, v.indexOf(':')), key = v.slice(v.indexOf(':') + 1);
      ghSelect(kind === 'pt' ? { type: 'pt', id: Number(key) } : { type: kind, key }, { focusMap: v, toDetail: kind === 'st' || kind === 'pt' });
    };
    svg.addEventListener('click', e => pick(e.target));
    svg.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e.target); } });
  }
}

// Selecteren: categorie of koppeling filtert de lijst; een punt opent het in het detail.
// Nogmaals klikken op hetzelfde heft de selectie op.
function ghSelect(sel, opts = {}) {
  const same = _gh.sel && sel && _gh.sel.type === sel.type && (sel.type === 'pt' ? _gh.sel.id === sel.id : _gh.sel.key === sel.key);
  if (same && !opts.keep) sel = null;
  _gh.sel = sel;
  _gh.editing = false; _gh.confirmDel = false; _gh.error = null; _gh.adding = null; _gh.draft = null;
  if (!sel) _gh.filter = null;
  else if (sel.type === 'cat' || sel.type === 'tg') _gh.filter = sel;
  renderMemoryPage();
  if (opts.focusMap) document.querySelector('#ghMap [data-sel="' + CSS.escape(opts.focusMap) + '"]')?.focus();
  if (opts.toDetail) {
    const d = document.getElementById('ghDetail');
    if (d && window.innerWidth < 1060) d.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    d?.focus({ preventScroll: true });
  }
}

function _ghRenderSiteDetail(box, l) {
  const where = _ghHrefLabel(l.href);
  box.innerHTML = '<div class="pl-tile-h"><h2 class="pf-label" id="ghDetailH">Geselecteerd · ' + _plEsc(_ghNodeLabel(l.node)) + '</h2><span class="pf-chip pf-chip--sm">Uit de site</span></div>' +
    '<p class="gh-fact">' + _plEsc(l.text) + '</p>' +
    '<p class="gh-meta">Live gelezen uit PeakForm: de coach leest dit bij elk gesprek in de laatste stand. Je past het niet hier aan maar op de plek waar het staat.</p>' +
    (l.href ? '<div class="gh-row"><a class="pf-btn-soft" href="' + _plEsc(l.href) + '" onclick="ghGo(event,this.getAttribute(\'href\'))">Aanpassen in ' + _plEsc(where) + '</a></div>' : '');
}

function _ghRenderDetail() {
  const box = document.getElementById('ghDetail');
  if (_gh.sel?.type === 'st') {
    const l = _ghSiteLines()[Number(_gh.sel.key)];
    if (l) return _ghRenderSiteDetail(box, l);
  }
  if (_gh.adding) return _ghRenderAddForm(box);
  const f = _gh.sel?.type === 'pt' ? _ghItem(_gh.sel.id) : null;
  if (!f) {
    const n = (_coMem.items || []).length;
    const cat = _gh.sel?.type === 'cat' ? _gh.sel.key : null;
    box.innerHTML = '<div class="pl-tile-h"><h2 class="pf-label" id="ghDetailH">' + (cat ? 'Geselecteerd · ' + _plEsc(_ghNodeLabel(cat)) : 'Geselecteerd punt') + '</h2></div>' +
      '<p class="pl-note">' + (n ? 'Kies een punt in de kaart of de lijst. Wat de coach onthoudt, kun je hier bewerken, koppelen of een vervaldatum geven; regels uit de site pas je aan op hun eigen pagina.' : 'Zodra de coach iets onthoudt uit een gesprek, of je zelf iets toevoegt, verschijnt het hier. Regels uit de site pas je aan op hun eigen pagina.') + '</p>' +
      '<div class="gh-row"><button type="button" class="pf-btn-soft pf-btn-soft--primary" onclick="ghStartAdd(' + (cat ? "'" + cat + "'" : 'null') + ')">' + (cat ? 'Punt toevoegen aan ' + _plEsc(_ghNodeLabel(cat)) : 'Zelf een punt toevoegen') + '</button></div>';
    return;
  }
  const cat = CO_MEM_LABEL[f.category] || f.category;
  let html = '<div class="pl-tile-h"><h2 class="pf-label" id="ghDetailH">Geselecteerd punt · ' + _plEsc(cat) + '</h2>' +
    (f.expired ? '<span class="pf-chip pf-chip--warn pf-chip--sm">Verlopen</span>' : '') + '</div>';
  html += '<div class="gh-det">';
  // Linkerkolom: tekst, bron, bewerken en vergeten
  html += '<div class="gh-det-main">';
  if (_gh.editing) {
    const opts = _coMem.categories.map(c => '<option value="' + c + '"' + (c === f.category ? ' selected' : '') + '>' + _plEsc(CO_MEM_LABEL[c] || c) + '</option>').join('');
    html += '<form class="gh-edit" onsubmit="ghSaveFact(event,' + f.id + ')">' +
      '<label class="gh-lbl" for="ghFact">Wat de coach onthoudt</label>' +
      '<textarea id="ghFact" rows="3" maxlength="200">' + _plEsc(f.fact) + '</textarea>' +
      '<div class="gh-row"><label class="gh-lbl" for="ghCat">Soort</label><select id="ghCat">' + opts + '</select></div>' +
      '<div class="gh-row"><button type="submit" class="pf-btn-soft pf-btn-soft--primary"' + (_gh.busy ? ' disabled' : '') + '>Opslaan</button>' +
      '<button type="button" class="pf-btn-text" onclick="ghEdit(false)">Annuleren</button></div></form>';
  } else {
    html += '<p class="gh-fact' + (f.expired ? ' is-exp' : '') + '">' + _plEsc(f.fact) + '</p>';
    const src = f.source_conversation_id != null ? ' uit <b>' + _plEsc(_ghConvLabel(f.source_conversation_id)) + '</b>' : '';
    const upd = f.updated_at && _ghDate(f.updated_at) !== _ghDate(f.created_at) ? ' Bijgewerkt op ' + _ghDate(f.updated_at) + '.' : '';
    html += '<p class="gh-meta">' + (f.added_by === 'atleet' ? 'Zelf toegevoegd op ' + _ghDate(f.created_at) : 'Onthouden op ' + _ghDate(f.created_at) + src) + '.' + upd + '</p>';
    html += '<div class="gh-row">';
    html += '<button type="button" class="pf-btn-soft" onclick="ghEdit(true)">Bewerken</button>';
    html += _gh.confirmDel
      ? '<span class="gh-confirm" role="group" aria-label="Bevestig vergeten"><span>Echt vergeten? Dit kan niet terug.</span><button type="button" class="pf-btn-soft gh-btn-bad"' + (_gh.busy ? ' disabled' : '') + ' onclick="ghForget(' + f.id + ')">Ja, vergeten</button><button type="button" class="pf-btn-text" onclick="ghConfirmForget(false)">Nee</button></span>'
      : '<button type="button" class="pf-btn-soft" onclick="ghConfirmForget(true)">Vergeten</button>';
    html += '</div>';
  }
  html += '</div>';

  // Rechterkolom: vervaldatum en koppelingen
  html += '<div class="gh-det-side">';
  html += '<h3 class="gh-h3">Vervaldatum</h3>';
  let expTxt;
  if (!f.expires_at) expTxt = 'Blijft staan tot je het zelf vergeet.';
  else if (f.expired) expTxt = 'Verlopen op ' + _ghDate(f.expires_at) + '. De coach gebruikt dit punt niet meer; wis de datum of zet een nieuwe om het terug te halen.';
  else expTxt = 'Geldt tot en met ' + _ghDate(f.expires_at) + ', daarna laat de coach het los.';
  html += '<p class="gh-meta">' + expTxt + '</p>';
  html += '<form class="gh-row" onsubmit="ghSaveExpiry(event,' + f.id + ')"><label class="sr-only" for="ghExp">Vervaldatum</label>' +
    '<input type="date" id="ghExp" min="' + _ghTodayISO() + '" value="' + _plEsc(f.expired ? '' : (f.expires_at || '')) + '">' +
    '<button type="submit" class="pf-btn-soft"' + (_gh.busy ? ' disabled' : '') + '>Zet datum</button>' +
    (f.expires_at ? '<button type="button" class="pf-btn-text" onclick="ghClearExpiry(' + f.id + ')">Wissen</button>' : '') + '</form>';

  html += '<h3 class="gh-h3">Koppelingen</h3>';
  const links = f.links || [];
  if (links.length) {
    html += '<ul class="gh-links">' + links.map((l, i) => {
      const label = l.label || (l.kind === 'punt' ? (_ghItem(Number(l.target))?.fact || 'punt ' + l.target) : l.target);
      return '<li><span class="gh-link-k">' + _plEsc(GH_KIND_LABEL[l.kind] || l.kind) + '</span><span class="gh-link-l">' + _plEsc(label) + '</span>' +
        '<button type="button" class="gh-x" onclick="ghRemoveLink(' + f.id + ',' + i + ')" aria-label="Koppeling weghalen: ' + _plEsc(label) + '"' + (_gh.busy ? ' disabled' : '') + '><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>';
    }).join('') + '</ul>';
  } else {
    html += '<p class="gh-meta">Nog nergens aan gekoppeld. Een koppeling zorgt dat de coach dit punt naar voren haalt bij die oefening, sessie, dag of dat doel.</p>';
  }
  if (_gh.targets) {
    const kinds = Object.keys(GH_KIND_LABEL).filter(k => (_gh.targets[k] || []).length);
    if (!kinds.includes(_gh.addKind)) _gh.addKind = kinds[0] || 'oefening';
    const have = new Set(links.map(l => l.kind + '|' + l.target));
    const opts = (_gh.targets[_gh.addKind] || []).filter(t => !have.has(_gh.addKind + '|' + t.target) && !(_gh.addKind === 'punt' && String(t.target) === String(f.id)))
      .slice().sort((a, b) => String(a.label).localeCompare(String(b.label), 'nl'));
    html += '<form class="gh-row gh-add" onsubmit="ghAddLink(event,' + f.id + ')">' +
      '<label class="sr-only" for="ghAddKind">Soort koppeling</label><select id="ghAddKind" onchange="_gh.addKind=this.value;_ghRenderDetail()">' +
      kinds.map(k => '<option value="' + k + '"' + (k === _gh.addKind ? ' selected' : '') + '>' + GH_KIND_LABEL[k] + '</option>').join('') + '</select>' +
      '<label class="sr-only" for="ghAddTarget">Koppelen aan</label><select id="ghAddTarget"' + (opts.length ? '' : ' disabled') + '>' +
      (opts.length ? opts.map(t => '<option value="' + _plEsc(t.target) + '">' + _plEsc(String(t.label).length > 60 ? String(t.label).slice(0, 59) + '…' : t.label) + '</option>').join('') : '<option>Niets meer te koppelen</option>') + '</select>' +
      '<button type="submit" class="pf-btn-soft"' + (opts.length && !_gh.busy && links.length < 12 ? '' : ' disabled') + '>Koppel</button></form>';
    if (links.length >= 12) html += '<p class="gh-meta">Maximaal 12 koppelingen per punt.</p>';
  }
  html += '</div></div>';
  if (_gh.error) html += '<p class="co-err" role="alert">' + _plEsc(_gh.error) + '</p>';
  box.innerHTML = html;
}

function _ghRenderList(items) {
  const box = document.getElementById('ghList');
  const siteLines = _ghSiteLines();
  const total = items.length + siteLines.length;
  document.getElementById('ghListCount').textContent = total ? total + (total === 1 ? ' regel' : ' regels') : '';
  const flt = _gh.filter;
  let shown = items, shownSite = siteLines;
  let fltLabel = '';
  if (flt?.type === 'cat') { shown = items.filter(f => f.category === flt.key); shownSite = siteLines.filter(l => l.node === flt.key); fltLabel = _ghNodeLabel(flt.key); }
  if (flt?.type === 'tg') {
    const [kind, target] = [flt.key.slice(0, flt.key.indexOf('|')), flt.key.slice(flt.key.indexOf('|') + 1)];
    shown = items.filter(f => (f.links || []).some(l => l.kind === kind && String(l.target) === target) || (kind === 'gesprek' && String(f.source_conversation_id) === target));
    shownSite = [];
    const lbl = (_gh.targets?.[kind] || []).find(t => String(t.target) === target)?.label || (kind === 'gesprek' ? _ghConvLabel(target) : target);
    fltLabel = (GH_KIND_LABEL[kind] || kind) + ': ' + lbl;
  }
  document.getElementById('ghFilter').innerHTML = flt
    ? '<div class="gh-filter"><span>Gefilterd op <b>' + _plEsc(fltLabel) + '</b></span><button type="button" class="pf-btn-text" onclick="ghSelect(null)">Toon alles</button></div>' : '';
  const err = _gh.profileError ? '<p class="co-err" role="alert">Regels uit de site konden niet geladen worden: ' + _plEsc(_gh.profileError) + '</p>' : '';
  // Elke knoop een groep in kaartvolgorde, ook als hij leeg is (dan zie je wat de
  // coach nog mist); bij een koppelingsfilter alleen de groepen met treffers.
  const groups = _ghNodeKeys().map(c => ({ c, site: shownSite.filter(l => l.node === c), rows: shown.filter(f => f.category === c) }))
    .filter(g => (flt?.type === 'cat' ? g.c === flt.key : flt?.type === 'tg' ? g.rows.length : true));
  const siteRow = l => {
    const on = _gh.sel?.type === 'st' && Number(_gh.sel.key) === l.idx;
    return '<li><a class="gh-item gh-item--site' + (on ? ' is-on' : '') + '" href="' + _plEsc(l.href) + '" onclick="ghGo(event,this.getAttribute(\'href\'))">' +
      '<span class="gh-item-t">' + _plEsc(l.text) + '</span>' +
      '<span class="gh-item-m"><span class="gh-src-site">Uit de site</span><span>Aanpassen in ' + _plEsc(_ghHrefLabel(l.href)) + ' ›</span></span></a></li>';
  };
  const memRow = f => {
    const on = _gh.sel?.type === 'pt' && _gh.sel.id === f.id;
    const meta = ['<span class="gh-src-mem">' + (f.added_by === 'atleet' ? 'Zelf toegevoegd' : 'Uit gesprek') + '</span>'];
    if (f.expired) meta.push('<span class="pf-chip pf-chip--warn pf-chip--sm">Verlopen</span>');
    else if (f.expires_at) meta.push('<span>tot ' + _ghDate(f.expires_at) + '</span>');
    if ((f.links || []).length) meta.push('<span>' + f.links.length + (f.links.length === 1 ? ' koppeling' : ' koppelingen') + '</span>');
    return '<li><button type="button" class="gh-item' + (on ? ' is-on' : '') + (f.expired ? ' is-exp' : '') + '" aria-pressed="' + on + '" onclick="ghSelect({type:\'pt\',id:' + f.id + '},{keep:true,toDetail:true})">' +
      '<span class="gh-item-t">' + _plEsc(f.fact) + '</span>' +
      '<span class="gh-item-m"><span>' + _ghDate(f.updated_at || f.created_at) + '</span>' + meta.join('') + '</span></button></li>';
  };
  box.innerHTML = err + (groups.map(g => {
    const isCat = _gh.sel?.type === 'cat' && _gh.sel.key === g.c;
    const n = g.site.length + g.rows.length;
    const lbl = _ghNodeLabel(g.c);
    return '<div class="gh-grp' + (isCat ? ' is-on' : '') + (n ? '' : ' is-empty') + '"><div class="gh-grp-h"><h3>' + _plEsc(lbl) + '</h3><span class="gh-grp-n">' + n + '</span>' +
      '<button type="button" class="gh-grp-add" onclick="ghStartAdd(\'' + g.c + '\')" aria-label="' + _plEsc('Punt toevoegen aan ' + lbl) + '"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Toevoegen</button></div>' +
      (n ? '<ul>' + g.site.map(siteRow).join('') + g.rows.map(memRow).join('') + '</ul>'
         : '<p class="gh-grp-empty">Nog niets. Voeg het zelf toe of vertel het de coach in het gesprek.</p>') + '</div>';
  }).join('') || '<p class="pl-note">Geen punten bij dit filter.</p>');
}

function ghEdit(on) { _gh.editing = !!on; _gh.error = null; _ghRenderDetail(); if (on) document.getElementById('ghFact')?.focus(); }
function ghConfirmForget(on) { _gh.confirmDel = !!on; _ghRenderDetail(); }

// Zelf een punt toevoegen (P3 coachprofiel). Het formulier staat in het
// detailvak; de server (POST /api/coach/memory) toetst alles opnieuw.
function _ghRenderAddForm(box) {
  const cat = _gh.adding;
  const d = _gh.draft || {};
  const opts = _ghNodeKeys().map(c => '<option value="' + c + '"' + (c === cat ? ' selected' : '') + '>' + _plEsc(_ghNodeLabel(c)) + '</option>').join('');
  box.innerHTML = '<div class="pl-tile-h"><h2 class="pf-label" id="ghDetailH">Zelf toevoegen · ' + _plEsc(_ghNodeLabel(cat)) + '</h2></div>' +
    '<form class="gh-edit gh-new" onsubmit="ghSaveNew(event)" novalidate>' +
    '<label class="gh-lbl" for="ghNewFact">Wat moet de coach weten?</label>' +
    '<textarea id="ghNewFact" rows="3" maxlength="200" placeholder="' + _plEsc(GH_ADD_HINT[cat] || 'In je eigen woorden, één ding per punt') + '" oninput="_gh.draft={..._gh.draft,fact:this.value};ghCountNew()" aria-describedby="ghNewHelp ghNewCount">' + _plEsc(d.fact || '') + '</textarea>' +
    '<p class="gh-meta gh-new-help" id="ghNewHelp"><span>Eén ding per punt, in je eigen woorden. Wat PeakForm zelf berekent (FTP, belasting, vorm) leest de coach al vers.</span><span id="ghNewCount" aria-live="polite">' + (d.fact || '').length + '/200</span></p>' +
    '<div class="gh-new-grid">' +
    '<div class="gh-field"><label class="gh-lbl" for="ghNewCat">Knoop</label><select id="ghNewCat" onchange="_gh.adding=this.value;_gh.draft={..._gh.draft,fact:document.getElementById(\'ghNewFact\').value};_ghRenderDetail()">' + opts + '</select></div>' +
    '<div class="gh-field"><label class="gh-lbl" for="ghNewExp">Geldt tot (leeg = blijft staan)</label><input type="date" id="ghNewExp" min="' + _ghTodayISO() + '" value="' + _plEsc(d.exp || '') + '" onchange="_gh.draft={..._gh.draft,exp:this.value}"></div>' +
    '</div>' +
    '<div class="gh-row"><button type="submit" class="pf-btn-soft pf-btn-soft--primary"' + (_gh.busy ? ' disabled' : '') + '>Toevoegen</button>' +
    '<button type="button" class="pf-btn-text" onclick="ghCancelAdd()">Annuleren</button></div>' +
    '<p class="gh-meta">Koppelen aan een oefening, sessie, dag of doel kan direct na het toevoegen.</p>' +
    '</form>' + (_gh.error ? '<p class="co-err" role="alert">' + _plEsc(_gh.error) + '</p>' : '');
}
// Voorbeeld per knoop als placeholder; bewust zonder getallen die de engine levert.
const GH_ADD_HINT = {
  doel: 'Bijv. Ik wil de Amstel Gold toertocht uitrijden zonder af te stappen',
  lichaam: 'Bijv. Ik ben 1,84 m lang',
  beschikbaarheid: 'Bijv. Op dinsdag werk ik tot 19:00',
  voorkeur: 'Bijv. Liever buiten fietsen dan op de rollen',
  achtergrond: 'Bijv. Ik fiets sinds 2019 en heb een tijdritfiets',
  blessure: 'Bijv. Linkerknie zeurt bij diepe squats',
  gevoel: 'Bijv. Lange intervallen vind ik mentaal zwaar',
  afspraak: 'Bijv. Zaterdagrit met de club blijft altijd staan',
};
function ghCountNew() {
  const t = document.getElementById('ghNewFact'), c = document.getElementById('ghNewCount');
  if (t && c) c.textContent = t.value.length + '/200';
}
function ghStartAdd(cat) {
  _gh.adding = cat && _ghNodeKeys().includes(cat) ? cat : (_gh.sel?.type === 'cat' ? _gh.sel.key : _ghNodeKeys()[0]);
  _gh.draft = {}; _gh.editing = false; _gh.confirmDel = false; _gh.error = null;
  if (_gh.sel?.type !== 'cat' || _gh.sel.key !== _gh.adding) { _gh.sel = { type: 'cat', key: _gh.adding }; _gh.filter = _gh.sel; }
  renderMemoryPage();
  const d = document.getElementById('ghDetail');
  if (d && window.innerWidth < 1060) d.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  document.getElementById('ghNewFact')?.focus({ preventScroll: true });
}
function ghCancelAdd() { _gh.adding = null; _gh.draft = null; _gh.error = null; _ghRenderDetail(); }
function ghSaveNew(ev) {
  ev.preventDefault();
  const fact = document.getElementById('ghNewFact').value.trim();
  const category = document.getElementById('ghNewCat').value;
  const exp = document.getElementById('ghNewExp').value;
  if (fact.length < 3) { _gh.error = 'Schrijf minstens een paar woorden.'; _ghRenderDetail(); document.getElementById('ghNewFact')?.focus(); return; }
  return _ghRun(async () => {
    const r = await api('/api/coach/memory', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fact, category, expires_at: exp || null }) });
    const row = r.fact;
    _coMem.items = [...(_coMem.items || []), row];
    if (_gh.targets) _gh.targets.punt = [...(_gh.targets.punt || []), { target: String(row.id), label: row.fact }];
    _gh.adding = null; _gh.draft = null;
    _gh.sel = { type: 'pt', id: row.id }; _gh.filter = { type: 'cat', key: row.category };
  });
}

function _ghReplace(row) {
  if (!row) return;
  _coMem.items = _coMem.items.map(f => (f.id === row.id ? { ...f, ...row, links: row.links || f.links, expired: !!(row.expires_at && row.expires_at < _ghTodayISO()) } : f));
}

async function _ghRun(fn) {
  _gh.busy = true; _gh.error = null; _ghRenderDetail();
  try { await fn(); } catch (e) { _gh.error = e.message; }
  _gh.busy = false;
  renderCoachMemory();
}

function ghSaveFact(ev, id) {
  ev.preventDefault();
  const fact = document.getElementById('ghFact').value, category = document.getElementById('ghCat').value;
  return _ghRun(async () => {
    const r = await api('/api/coach/memory/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fact, category }) });
    _ghReplace(r.fact); _gh.editing = false;
  });
}

function _ghPatchExpiry(id, value) {
  return _ghRun(async () => {
    const r = await api('/api/coach/memory/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expires_at: value }) });
    _ghReplace(r.fact);
  });
}
function ghSaveExpiry(ev, id) {
  ev.preventDefault();
  const v = document.getElementById('ghExp').value;
  if (!v) { _gh.error = 'Kies eerst een datum, of gebruik Wissen.'; _ghRenderDetail(); return; }
  return _ghPatchExpiry(id, v);
}
function ghClearExpiry(id) { return _ghPatchExpiry(id, null); }

function _ghPutLinks(id, links) {
  return _ghRun(async () => {
    const r = await api('/api/coach/memory/' + id + '/links', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ links: links.map(l => ({ kind: l.kind, target: l.target })) }) });
    _coMem.items = _coMem.items.map(f => (f.id === id ? { ...f, links: r.links || [] } : f));
  });
}
function ghAddLink(ev, id) {
  ev.preventDefault();
  const f = _ghItem(id);
  const target = document.getElementById('ghAddTarget').value;
  if (!f || !target) return;
  return _ghPutLinks(id, [...(f.links || []), { kind: _gh.addKind, target }]);
}
function ghRemoveLink(id, i) {
  const f = _ghItem(id);
  if (!f) return;
  return _ghPutLinks(id, (f.links || []).filter((_, j) => j !== i));
}

function ghForget(id) {
  return _ghRun(async () => {
    await api('/api/coach/memory/' + id, { method: 'DELETE' });
    // Koppelingen van andere punten naar dit punt verdwijnen in de database mee (ON DELETE CASCADE).
    _coMem.items = _coMem.items.filter(f => f.id !== id).map(f => ({ ...f, links: (f.links || []).filter(l => !(l.kind === 'punt' && Number(l.target) === id)) }));
    _gh.sel = null; _gh.confirmDel = false;
    if (_gh.targets?.punt) _gh.targets.punt = _gh.targets.punt.filter(t => Number(t.target) !== id);
  });
}

// "Reageer op coach" (pf-quote.js): geselecteerde tekst gaat als citaat mee
// naar het gesprek. Het is losse context; de coach rekent er niets uit na.
function setCoachQuote(q) {
  if (!q || !q.text) return;
  _coChat.quote = { text: String(q.text).slice(0, 1500), source: String(q.source || 'PeakForm').slice(0, 60) };
  const from = currentTab;
  if (from !== 'analyse') {
    if (from && TAB_TITLES[from]) _coachReturnContext = { label: TAB_TITLES[from], action: () => showTab(from) };
    showTab('analyse', document.querySelector('.nav-item[onclick*="analyse"]'));
  }
  renderCoachChat();
  const input = document.getElementById('coInput');
  if (input) {
    document.getElementById('coComposer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => input.focus({ preventScroll: true }), from !== 'analyse' ? 350 : 0);
  }
}

function clearCoachQuote() {
  _coChat.quote = null;
  renderCoachChat();
  document.getElementById('coInput')?.focus();
}

async function decideCoachProposal(id, besluit) {
  if (_coChat.deciding) return;
  _coChat.deciding = id; _coChat.propErr = null;
  renderCoachChat();
  try {
    const r = await api('/api/coach/proposal/' + id, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ besluit }),
    });
    if (r.message) _coChat.messages = _coChat.messages.map(m => m.id === id ? r.message : m);
    _coChat.error = null;
    if (r.weekPlan && S.data) {
      // Week, Planning en Vandaag lezen S.data en de engine-staat: meteen verversen.
      S.data.weekPlan = r.weekPlan;
      if (r.cyclingCeilings) S.data.cyclingCeilings = r.cyclingCeilings;
      if (r.patterns) { S.data.patterns = r.patterns; S.data.fixedConflicts = r.fixedConflicts; S.data.fixedRoles = r.fixedRoles; }
      if (S.data.aiInsights) ['vandaag_ai', 'voeding', 'activiteiten', 'trends', 'voortgang_ai'].forEach(k => delete S.data.aiInsights[k]);
      Promise.allSettled([loadUserData(), loadFullState(), loadAvailabilitySlots()]).then(() => {
        if (typeof renderWeekGrid === 'function') renderWeekGrid();
      });
    }
  } catch (e) {
    _coChat.propErr = { id, text: e.message };
  } finally {
    _coChat.deciding = null;
  }
  renderCoachChat();
}

function drawCoachChart(svg) {
  const d = _coData;
  if (!svg || !d || !svg.clientWidth) return;
  const W = svg.clientWidth, narrow = W < 520;
  const left = 34, right = 2, top = 14, barH = narrow ? 120 : 150, gap = 34, laneH = narrow ? 60 : 80, bot = 8;
  const past = d.load?.past || [], cur = d.load?.current || { tss: 0 };
  const n = past.length + 1, slot = (W - left - right) / n, bw = Math.max(6, slot * (narrow ? 0.62 : 0.5));
  const raw = Math.max(...past.map(p => p.tss), cur.tss, 1);
  const step = raw > 800 ? 500 : raw > 300 ? 250 : 100;
  const max = Math.ceil(raw / step) * step;
  const y = v => top + barH - (v / max) * barH;
  const x = i => left + i * slot + (slot - bw) / 2;
  const bar = (x0, v, r) => { const yt = y(v), yb = top + barH; r = Math.min(r, bw / 2, yb - yt);
    return 'M' + x0 + ',' + yb + 'V' + (yt + r) + 'Q' + x0 + ',' + yt + ' ' + (x0 + r) + ',' + yt + 'H' + (x0 + bw - r) + 'Q' + (x0 + bw) + ',' + yt + ' ' + (x0 + bw) + ',' + (yt + r) + 'V' + yb + 'Z'; };
  let s = '';
  for (let g = step; g <= max; g += step) {
    s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + y(g) + '" y2="' + y(g) + '" style="stroke:var(--divider)" stroke-dasharray="2 4"/>' +
         '<text x="' + (left - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + '</text>';
  }
  s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + (top + barH) + '" y2="' + (top + barH) + '" style="stroke:var(--divider)"/>';
  past.forEach((p, i) => {
    if (p.tss > 0) s += '<path d="' + bar(x(i), p.tss, 4) + '" style="fill:var(--chart-alt)" opacity="0.55"><title>Week van ' + _plDate(p.week_start, true) + ': ' + p.tss + ' TSS</title></path>';
    if (!narrow || i % 2 === 0) s += '<text x="' + (x(i) + bw / 2) + '" y="' + (top + barH + 14) + '" text-anchor="middle">' + _plDate(p.week_start) + '</text>';
  });
  const ti = past.length;
  if (cur.tss > 0) s += '<path d="' + bar(x(ti), Math.min(cur.tss, max), 3) + '" style="fill:var(--text)"><title>Deze week tot nu: ' + cur.tss + ' TSS</title></path>';
  s += '<text x="' + (x(ti) + bw / 2) + '" y="' + (top + barH + 14) + '" text-anchor="middle" style="fill:var(--text);font-weight:700">nu</text>';

  // Vorm per dag met het optimum als band
  const ser = (d.tsbSeries || []);
  const vals = ser.map(p => p.tsb).filter(v => v != null);
  const opt = d.optimalTSB || { min: -10, max: 5 };
  const lo = Math.floor(Math.min(-20, opt.min - 5, ...vals) / 10) * 10, hi = Math.ceil(Math.max(10, opt.max + 5, ...vals) / 10) * 10;
  const lt = top + barH + gap, ly = v => lt + laneH - ((v - lo) / (hi - lo)) * laneH;
  const lx = i => left + (ser.length > 1 ? i / (ser.length - 1) : 0) * (W - left - right);
  s += '<rect x="' + left + '" y="' + ly(opt.max) + '" width="' + (W - left - right) + '" height="' + (ly(opt.min) - ly(opt.max)) + '" rx="8" style="fill:var(--ok-soft)"><title>' +
    (d.optimalIsDefault ? 'Standaardband ' : 'Jouw optimum ') + opt.min + ' tot ' + opt.max + '</title></rect>';
  s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + ly(0) + '" y2="' + ly(0) + '" style="stroke:var(--divider)" stroke-dasharray="2 4"/>' +
       '<text x="' + (left - 8) + '" y="' + (ly(0) + 4) + '" text-anchor="end">0</text>' +
       '<text x="' + (left - 8) + '" y="' + (ly(lo) + 4) + '" text-anchor="end">' + _coNum(lo) + '</text>';
  let path = '', pen = false;
  ser.forEach((p, i) => { if (p.tsb == null) { pen = false; return; } path += (pen ? 'L' : 'M') + lx(i).toFixed(1) + ',' + ly(p.tsb).toFixed(1); pen = true; });
  if (path) s += '<path d="' + path + '" fill="none" style="stroke:var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
  const lastI = ser.map(p => p.tsb != null).lastIndexOf(true);
  if (lastI >= 0) s += '<circle cx="' + lx(lastI) + '" cy="' + ly(ser[lastI].tsb) + '" r="4" style="fill:var(--accent)"><title>Vorm vandaag: ' + _coNum(ser[lastI].tsb) + '</title></circle>';
  const H = lt + laneH + bot;
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('height', H);
  svg.innerHTML = s;
  if (window.PFChartTip) {
    const weeks = past.map((p, i) => ({ x: x(i) + bw / 2, title: 'Week van ' + _plDate(p.week_start, true),
      rows: [{ label: 'Gereden', value: p.tss + ' TSS', color: '--chart-alt' }] }));
    weeks.push({ x: x(ti) + bw / 2, title: 'Deze week', rows: [{ label: 'Gereden tot nu', value: cur.tss + ' TSS', color: '--text' }] });
    const band = (d.optimalIsDefault ? 'Standaardband ' : 'Jouw optimum ') + opt.min + ' tot ' + opt.max;
    const days = ser.map((p, i) => ({ x: lx(i), title: _plDate(p.date, true),
      rows: [{ label: 'Vorm (TSB)', value: _coNum(p.tsb), color: '--accent', y: p.tsb == null ? null : ly(p.tsb) }], note: band }));
    PFChartTip.attach(svg, { lanes: [
      { y0: top, y1: top + barH, slot, points: weeks },
      { y0: lt, y1: lt + laneH, maxDist: Math.max(8, (W - left - right) / Math.max(1, ser.length - 1)), points: days },
    ] });
  }
}

// ── Tabs ──────────────────────────────────────────────────────────────────────
let currentTab = 'overview';

const TAB_INSIGHTS = {
  overview:    ['vandaag'],
  activiteiten:['activiteiten'],
  nutrition:   ['voeding'],
  voortgang:   ['trends'],
};

const TAB_SLUGS = {
  overview: '', week: 'week', activiteiten: 'activiteiten', nutrition: 'voeding',
  analyse: 'coach', planning: 'doelen', voortgang: 'voortgang', instellingen: 'instellingen',
  geheugen: 'coach/geheugen', welkom: 'start', planmaken: 'plan'
};
const TAB_TITLES = {
  overview: 'Vandaag', week: 'Week', activiteiten: 'Activiteiten', nutrition: 'Voeding',
  analyse: 'Coach', planning: 'Doelen', voortgang: 'Voortgang', instellingen: 'Instellingen',
  geheugen: 'Coachgeheugen', welkom: 'Welkom', planmaken: 'Maak je plan'
};
const SLUG_TABS = { ...Object.fromEntries(Object.entries(TAB_SLUGS).map(([k, v]) => [v, k])), trends: 'voortgang' }; // oude /trends-links blijven werken
function tabPath(name) { return '/' + (TAB_SLUGS[name] || ''); }
function tabFromPath(pathname) {
  const slug = (pathname || '/').replace(/^\/+|\/+$/g, '');
  const name = SLUG_TABS[slug];
  return (name && document.getElementById('tab-' + name)) ? name : null;
}

let _suppressUrlPush = false;

function showTab(name, btn) {
  if (name !== currentTab) PFPlanDoel.leave();
  document.querySelectorAll('[id^="tab-"]').forEach(el=>el.classList.add('hidden'));
  document.querySelectorAll('.nav-item, .nav-item-small, .nav-sm, .bn-item').forEach(el=>el.classList.remove('active'));
  document.getElementById('tab-'+name).classList.remove('hidden');
  // Sync actief-status op tabnaam zodat sidebar EN bottom-nav correct oplichten
  document.querySelectorAll('[data-tab="'+(name === 'geheugen' ? 'analyse' : name)+'"]').forEach(el=>el.classList.add('active'));
  currentTab = name;
  const _p = tabPath(name);
  if (!_suppressUrlPush && location.pathname !== _p) history.pushState(null, '', _p);
  document.title = TAB_TITLES[name] ? TAB_TITLES[name] + ' — PeakForm' : 'PeakForm';
  if (name === 'activiteiten') renderActivitiesTab();
  if (name === 'instellingen') renderInstellingenTab();
  if (name === 'week') renderWeekGrid();
  if (name === 'week' || name === 'overview') PFPlanDoel.load();
  if (name === 'planning') renderPlanningTab();
  if (name === 'analyse') renderCoachTab();
  if (name === 'nutrition') renderNutritionTab();
  if (name === 'geheugen') renderMemoryPage(true);
  document.body.classList.toggle('pf-welkom-on', name === 'welkom' || name === 'planmaken');
  if (name === 'planmaken' && window.PFPlanMaken) PFPlanMaken.open(); // plan-maken.js laadt na app.js en opent zelf bij de eerste keer
  if (name === 'welkom' && typeof openWelkom === 'function') openWelkom(); // welkom.js laadt na app.js en opent zelf bij de eerste keer
  if (name !== 'analyse') {
    _coachReturnContext = null;
    _coTopicId = null;
  } else {
    const tabEl = document.getElementById('tab-analyse');
    const existing = tabEl.querySelector('.ap-back-btn');
    if (existing) existing.remove();
    if (_coachReturnContext) {
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'pf-btn-soft ap-back-btn co-back';
      backBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>Terug naar ' + _plEsc(_coachReturnContext.label);
      backBtn.onclick = () => { const ctx = _coachReturnContext; _coachReturnContext = null; ctx.action(); };
      const root = document.getElementById('coRoot') || tabEl;
      root.insertBefore(backBtn, root.firstChild);
    }
  }
  // Voortgang laadt vanzelf bij het eerste bezoek
  if (name === 'voortgang' && !S._chartsLoaded) {
    S._chartsLoaded = true;
    loadCharts();
  }

  // Load AI insights for this tab (once per session unless forced)
  const pages = TAB_INSIGHTS[name] || [];
  pages.forEach(p => { if (!S.insightLoaded[p]) loadInsight(p); });
}

function showTabFromUrl(name) {
  _suppressUrlPush = true;
  try { showTab(name); } finally { _suppressUrlPush = false; }
}

async function loadInsight(page, force = false) {
  if (page === 'vandaag') return loadVandaagCoach(force);
  if (page === 'activiteiten') return loadActiviteitenCoach(force);
  if (page === 'trends') return loadVoortgangCoach(force);
  const textEl = document.getElementById('insight-text-' + page);
  const metaEl = document.getElementById('insight-meta-' + page);
  if (!textEl) return;
  const cached = !force && S.data && S.data.aiInsights && S.data.aiInsights[page];
  if (cached && cached.text) {
    textEl.innerHTML = renderMarkdown(cached.text);
    if (metaEl) metaEl.textContent = 'Gecached · vernieuwen...';
  } else {
    textEl.innerHTML = '<div class="insight-loading">AI-inzicht laden...</div>';
    if (metaEl) metaEl.textContent = '';
  }
  try {
    const result = await api('/api/insights/' + page, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force })
    });

    if (result.empty) {
      textEl.textContent = result.text;
      textEl.style.color = 'var(--muted)';
      if (metaEl) metaEl.textContent = '';
    } else {
      textEl.innerHTML = renderMarkdown(result.text);
      textEl.style.color = '';
      textEl.parentElement.querySelectorAll('.ap-coach-link').forEach(el => el.remove());
      const coachBtn = document.createElement('button');
      coachBtn.className = 'ap-coach-link';
      coachBtn.textContent = 'Verdiep in Coach →';
      coachBtn.onclick = () => {
        _coachReturnContext = { label: 'Vandaag', action: () => showTab('overview') };
        showTab('analyse', document.querySelector('.nav-item[onclick*="analyse"]'));
      };
      textEl.parentElement.appendChild(coachBtn);
      if (metaEl) metaEl.textContent = result.cached
        ? `Gecached · ${new Date(result.cachedAt).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'})}`
        : 'Zojuist gegenereerd';
      S.insightLoaded[page] = true;
    }
  } catch(e) {
    textEl.textContent = 'Briefing laden mislukt: ' + e.message;
    textEl.style.color = 'var(--muted)';
  }
}

// Zet een veilige markdown-subset om naar HTML. Escapet eerst alle HTML-tekens,
// zodat AI-tekst nooit rauwe HTML/script kan injecteren (zelfde XSS-principe als renderVdCoach).
function renderMarkdown(raw) {
  if (!raw) return '';
  const esc = String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const lines = esc.split('\n');
  const out = [];
  let inList = false;
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };

  for (let line of lines) {
    const t = line.trim();
    if (t === '') { closeList(); continue; }

    // Koppen
    let m;
    if ((m = t.match(/^###\s+(.*)$/))) { closeList(); out.push('<h4>' + inline(m[1]) + '</h4>'); continue; }
    if ((m = t.match(/^##\s+(.*)$/)))  { closeList(); out.push('<h3>' + inline(m[1]) + '</h3>'); continue; }
    if ((m = t.match(/^#\s+(.*)$/)))   { closeList(); out.push('<h3>' + inline(m[1]) + '</h3>'); continue; }

    // Lijst-items
    if ((m = t.match(/^[-*]\s+(.*)$/))) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push('<li>' + inline(m[1]) + '</li>');
      continue;
    }

    // Gewone alinea-regel
    closeList();
    out.push('<p>' + inline(t) + '</p>');
  }
  closeList();
  return out.join('');

  // Inline-opmaak binnen een regel: vet en cursief. Input is al HTML-geëscaped.
  function inline(s) {
    return s
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  }
}

// Coachkaart op Vandaag (AI-blok via aiBlock.js): kop plus vergelijking,
// plaatsing en advies. Getallen tussen [[ ]] komen uit de engine en worden
// benadrukt. Alles via textContent/createElement, zodat AI-tekst nooit HTML
// kan injecteren.
function vdCoachFacts(el, text) {
  String(text || '').split(/(\[\[.+?\]\])/g).forEach(part => {
    const m = part.match(/^\[\[(.+)\]\]$/);
    if (m) { const b = document.createElement('b'); b.textContent = m[1]; el.appendChild(b); }
    else if (part) el.appendChild(document.createTextNode(part));
  });
}

function renderVdCoach(el, r, returnCtx = null) {
  el.textContent = '';
  if (r.verdict) { const p = document.createElement('p'); p.textContent = r.verdict; el.appendChild(p); }
  if (Array.isArray(r.sections) && r.sections.length) {
    const box = document.createElement('div');
    box.className = 'vd-secs';
    r.sections.forEach(sec => {
      const d = document.createElement('div');
      const l = document.createElement('span'); l.textContent = sec.label;
      const p = document.createElement('p'); vdCoachFacts(p, sec.text);
      d.append(l, p); box.appendChild(d);
    });
    el.appendChild(box);
  }
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'ap-coach-link'; btn.textContent = 'Verdiep in Coach →';
  btn.onclick = () => { _coachReturnContext = returnCtx ? returnCtx() : { label: 'Vandaag', action: () => showTab('overview') }; showTab('analyse'); };
  el.appendChild(btn);
}

// Coachkaarten op aiBlock (AI3 Activiteiten, AI4 Voortgang): zelfde opbouw als
// Vandaag (kop plus onderdelen), getallen tussen [[ ]] uit de engine.
// page = insightpagina en element-id, cacheKey = sleutel in ai_insights.
async function loadAiBlockCard(page, cacheKey, back, force = false) {
  const el = document.getElementById('insight-text-' + page);
  const metaEl = document.getElementById('insight-meta-' + page);
  if (!el) return;
  const cached = !force && S.data?.aiInsights?.[cacheKey];
  if (cached && cached.sections) { renderVdCoach(el, cached, back); if (metaEl) metaEl.textContent = 'Gecached · vernieuwen...'; }
  else { el.innerHTML = '<div class="insight-loading">Coachkaart laden...</div>'; if (metaEl) metaEl.textContent = ''; }
  try {
    const r = await api('/api/insights/' + page, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force }) });
    if (r.empty || !r.sections) {
      el.innerHTML = '<p class="vd-empty"></p>';
      el.firstChild.textContent = r.text || 'Geen coachtekst beschikbaar.';
      if (metaEl) metaEl.textContent = '';
      return;
    }
    renderVdCoach(el, r, back);
    if (metaEl) metaEl.textContent = r.cached
      ? 'Gecached · ' + new Date(r.cachedAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
      : 'Zojuist gegenereerd';
    S.insightLoaded[page] = true;
  } catch (e) {
    if (!(cached && cached.sections)) { el.innerHTML = '<p class="vd-empty"></p>'; el.firstChild.textContent = 'Coachkaart laden mislukt: ' + e.message; }
  }
}

function loadActiviteitenCoach(force = false) {
  return loadAiBlockCard('activiteiten', 'activiteiten', () => ({ label: 'Activiteiten', action: () => showTab('activiteiten') }), force);
}

function loadVoortgangCoach(force = false) {
  return loadAiBlockCard('trends', 'voortgang_ai', () => ({ label: 'Voortgang', action: () => showTab('voortgang') }), force);
}

async function loadVandaagCoach(force = false) {
  const el = document.getElementById('insight-text-vandaag');
  const metaEl = document.getElementById('insight-meta-vandaag');
  if (!el) return;
  const cached = !force && S.data?.aiInsights?.vandaag_ai;
  if (cached && cached.sections) { renderVdCoach(el, cached); if (metaEl) metaEl.textContent = 'Gecached · vernieuwen...'; }
  try {
    const r = await api('/api/insights/vandaag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force }) });
    if (r.empty || !r.sections) {
      el.innerHTML = '<p class="vd-empty"></p>';
      el.firstChild.textContent = r.text || 'Geen coachtekst beschikbaar.';
      if (metaEl) metaEl.textContent = '';
      return;
    }
    renderVdCoach(el, r);
    if (metaEl) metaEl.textContent = r.cached
      ? 'Gecached · ' + new Date(r.cachedAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
      : 'Zojuist gegenereerd';
    S.insightLoaded.vandaag = true;
  } catch (e) {
    if (!cached) { el.innerHTML = '<p class="vd-empty"></p>'; el.firstChild.textContent = 'Coachkaart laden mislukt: ' + e.message; }
  }
}

async function saveSettingsMeals() {
  const btn = document.getElementById('btnSaveMeals');
  btn.textContent = 'Opslaan...'; btn.disabled = true;
  try {
    const mealTimes = {
      weekdayBreakfast: document.getElementById('mtWdBreakfast').value,
      weekdaySnack:     document.getElementById('mtWdSnack').value,
      weekdayLunch:     document.getElementById('mtWdLunch').value,
      weekdayDinner:    document.getElementById('mtWdDinner').value,
      weekdayBedtime:   document.getElementById('mtWdBedtime').value,
      weekendBreakfast: document.getElementById('mtWeBreakfast').value,
      weekendSnack:     document.getElementById('mtWeSnack').value,
      weekendLunch:     document.getElementById('mtWeLunch').value,
      weekendDinner:    document.getElementById('mtWeDinner').value,
      weekendBedtime:   document.getElementById('mtWeBedtime').value,
    };
    await saveDataPartial({ settings: { mealTimes } });
    btn.textContent = 'Opslaan'; btn.disabled = false;
    renderMealTimes();
    toggleMealEdit(false);
  } catch(e) {
    btn.textContent = 'Fout: ' + e.message; btn.disabled = false;
  }
}

// Maaltijdtijden staan bij de maaltijden in de dagkaart van Voeding (uit
// GET /api/food-log, server getMealTimings). Na opslaan de dag opnieuw laden.
function renderMealTimes() {
  if (currentTab === 'nutrition' && _nu.day) nuLoadDay();
}
function toggleMealEdit(open) {
  const panel = document.getElementById('nuMealEdit');
  const btn = document.getElementById('btnEditMeals');
  const show = open ?? panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !show);
  btn.setAttribute('aria-expanded', String(show));
  btn.textContent = show ? 'Sluiten' : 'Tijden wijzigen';
  if (show) document.getElementById('mtWdBreakfast').focus({ preventScroll: true });
  else btn.focus({ preventScroll: true });
}

// ── Help modal ────────────────────────────────────────────────────────────────
const HELP_TEXTS = {
  overview: { title: 'Vandaag — Help', content: `<strong>Readiness score (0–100)</strong><br>Samengesteld uit TSB, ACWR, monotony, voedingsstatus en krachtstatus.<br><br><strong>ATL</strong> — Acute Training Load: gemiddelde belasting afgelopen 7 dagen.<br><strong>CTL</strong> — Chronic Training Load: gemiddelde belasting afgelopen 42 dagen.<br><strong>TSB</strong> — Training Stress Balance: CTL − ATL. Positief = uitgerust, negatief = vermoeid.<br><strong>ACWR</strong> — Acute:Chronic Workload Ratio. Boven 1.5 = verhoogd blessurerisico.<br><strong>Monotony</strong> — Maat voor trainingsafwisseling. Boven 2.0 = te eentonig.` },
  week: { title: 'Week — Help', content: `<strong>Weekplanning</strong><br>Plan trainingen door op de + knoppen te klikken.<br><br><strong>Sessietypen</strong><br>🏋️ Gym — kracht (Push / Pull / Legs / Full Body)<br>🚴 Wielrennen — duur of intervaltraining<br>🏃 Hardlopen — easy run of intervallen<br>✏️ Overig — zwemmen, yoga, etc.<br><br>Gebruik de pijlen om naar andere weken te navigeren.` },
  activiteiten: { title: 'Activiteiten — Help', content: `<strong>Logboek</strong><br>Al je Strava-activiteiten en Hevy-workouts samen, per week gegroepeerd. Zoek op naam en filter op sport en periode.<br><br><strong>Belasting per sessie</strong><br>Het getal rechts is de duurbelasting die de engine voor die sessie rekent, met de bron eronder: vermogen, hartslag, rTSS of schatting. Kracht krijgt geen TSS, omdat krachtbelasting niet optelt bij duurbelasting. Daar staan werksets, volume (kg), gemiddelde RPE en de beenbelasting (licht tot zeer zwaar), dezelfde klasse waarmee de planner fietsen na beenwerk begrenst.<br><br><strong>Plan-chip</strong><br>Bij een sessie die de planner gekoppeld heeft staat de score van 1 tot 10: groen vanaf 8, geel van 5 tot 8, rood onder 5. Grijs is een sessie op een geplande dag die niet in het plan stond. Plan tegenover gedaan per week staat op Week.` },
  nutrition: { title: 'Voeding — Help', content: `<strong>Je dag per maaltijd</strong><br>Ontbijt, tussendoor, lunch en voor het slapen log je hier met een product en een hoeveelheid. Kcal en macro's volgen uit het product en zijn niet met de hand aan te passen. Het diner plan en log je in je kookboek; dat komt hier alleen-lezen binnen.<br><br><strong>Kerncijfers</strong><br>Volle balk: gegeten. Lichte balk: gepland. Streep: je doel uit Doelen (eiwit 2,0 g/kg, vet 25 %, koolhydraten de rest).<br><br><strong>Verloop</strong><br>Calorieën en eiwit per dag over 14 tot 60 dagen. Tik op een dag en open hem om de maaltijden te zien of aan te vullen.` },
  analyse: { title: 'Coach — Help', content: `<strong>AI Coach</strong><br>Genereert gepersonaliseerd trainingsadvies op basis van al je data.<br><br><strong>Wat wordt meegenomen</strong><br>• Trainingsgeschiedenis (Strava)<br>• Gym workouts (Hevy)<br>• Voeding en gewicht<br>• Doelen en weekpatronen<br>• Literatuur (wetenschappelijke context)<br><br><strong>Tip</strong><br>Voeg een notitie toe voor specifieke vragen of aanvullingen (blessures, afwijkingen).` },
  planning: { title: 'Doelen — Help', content: `<strong>Doelen met prioriteit</strong><br>• A: je piek. De periodisering werkt ernaartoe met een taper van twee weken; de week erna is herstel.<br>• B: korte taper. Twee rustige dagen ervoor, één erna, weekdoel 20% lager.<br>• C: doortrainen. De wedstrijd telt als de harde sessie van die week.<br><br><strong>Doelen instellen</strong><br>Stel je primaire trainingsdoel in. Dit wordt meegenomen in de AI-analyse.<br><br><strong>Velden</strong><br>• Primair doel — wat wil je bereiken?<br>• Doelgewicht — streefgewicht in kg<br>• Tijdlijn — wanneer bereikt?<br>• Extra context — blessures, events, beperkingen<br><br><strong>Vaste sessies</strong><br>Wekelijks terugkerende trainingen; de weekplanner plant eromheen.` },
  voortgang: { title: 'Trends — Help', content: `<strong>Grafieken</strong><br>Visualiseer je trainingsdata over tijd.<br><br><strong>Beschikbare grafieken</strong><br>• <strong>Gewicht</strong> — trend over de geselecteerde periode<br>• <strong>ATL / CTL / TSB</strong> — trainingsbelasting (volgt periodeselectie)<br>• <strong>Wekelijks volume</strong> — uren en sessies per week<br>• <strong>Voeding</strong> — calorieën en eiwit per dag<br>• <strong>Vermogen</strong> — gemiddeld wattage per maand<br><br>Selecteer een periode en klik op Laden.` },
  instellingen: { title: 'Settings — Help', content: `<strong>Instellingen</strong><br>Configureer je dashboard en trainingszones.<br><br><strong>Secties</strong><br>• Trainingszones — FTP-percentages per zone<br>• Fysiologie — max hartslag, gewichtsverlies doel<br>• Krachttraining — standaard RPE<br>• Alertdrempels — wanneer worden waarschuwingen getoond?<br>• Powermeter & FTP — onbetrouwbare periode en handmatige FTP<br>• Gewicht importeren — Garmin CSV import` },
};

function openHelp() {
  const h = HELP_TEXTS[currentTab] || { title: 'Help', content: 'Geen helptekst beschikbaar voor deze pagina.' };
  document.getElementById('helpTitle').textContent = h.title;
  document.getElementById('helpContent').innerHTML = h.content;
  document.getElementById('helpOverlay').classList.remove('hidden');
}

function closeHelp(e) {
  if (e && e.target !== document.getElementById('helpOverlay')) return;
  document.getElementById('helpOverlay').classList.add('hidden');
}

// ── Activiteiten-tab (M2): logboek ────────────────────────────────────────────
// Puur logboek: plan tegenover gedaan staat op Week. Alle belastingcijfers komen
// van de server (etl en tssSource per activiteit, enduranceMetrics, load-series);
// hier wordt alleen opgeteld en opgemaakt.
let currentActivityFilter = 'alles';
let activityWindowDays = 21; // 0 = alles
let activitySearch = '';
let _acLimit = 60;
let _acLoadSeries;     // undefined = nog niet geladen, null = mislukt
let _acChartObs = null;
let _acWeeks = [];
const AC_SPORT = { bike: ['Fiets', '--accent2'], run: ['Lopen', '--chart-hr'], gym: ['Kracht', '--chart-cad'] };
const AC_LINK_TYPES = new Set(['Ride', 'VirtualRide', 'Run', 'TrailRun']);
// Beenbelastingsklasse uit engine.computeLegLoad (LEG_LOAD_CLASSES)
const AC_LEG = { light: 'licht', moderate: 'matig', heavy: 'zwaar', very_heavy: 'zeer zwaar' };
// Hevy levert de routinenaam als title; name bestaat in de Hevy-data niet
const _acGymName = w => w.title || w.name || 'Workout';
const AC_SRC = { power: 'vermogen', power_unverified: 'vermogen, onbevestigd', hr: 'hartslag', rtss: 'rTSS', fallback: 'schatting' };

function setActivityWindow(days) {
  activityWindowDays = days;
  _acLimit = 60;
  document.querySelectorAll('#actWindowSeg .vg-seg').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.days) === days)));
  renderActivityFeed();
}
function filterActivities(type) {
  currentActivityFilter = type;
  _acLimit = 60;
  document.querySelectorAll('#acSportSeg .vg-seg').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sport === type)));
  renderActivityFeed();
}
function setActivitySearch(q) {
  activitySearch = q;
  _acLimit = 60;
  renderActivityFeed();
}
function showMoreActivities() { _acLimit += 100; renderActivityFeed(); }

function _last7Cut() { return Date.now() - 7 * 86400000; }
function _hevyDurMin(w) {
  if (w.end_time && w.start_time) {
    const d = Math.round((new Date(w.end_time) - new Date(w.start_time)) / 60000);
    return (d > 0 && d < 600) ? d : null;
  }
  return null;
}
function _hevySetCount(w) {
  return (w.exercises || []).reduce((n, e) => n + (e.sets || []).filter(s => s.reps != null).length, 0);
}
const _acIsRide = a => a.type === 'Ride' || a.type === 'VirtualRide';
const _acIsRun = a => a.type === 'Run' || a.type === 'TrailRun';
const _acNorm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const _acNl = (v, dec = 0) => Number(v).toFixed(dec).replace('.', ',');
const _acDur = sec => { if (!sec) return '–'; const m = Math.round(sec / 60), h = Math.floor(m / 60); return h ? h + 'u' + String(m % 60).padStart(2, '0') : m + ' min'; };

const PF_SPORT_ICONS = {
  bike: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>',
  run:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/><path d="M16 17h4"/><path d="M4 13h4"/></svg>',
  gym:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z"/><path d="m2.5 21.5 1.4-1.4"/><path d="m20.1 3.9 1.4-1.4"/><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z"/><path d="m9.6 14.4 4.8-4.8"/></svg>',
};

// 90-dagen-best: dezelfde /api/state/mmp-curve aggregatie als Voortgang
function _nearestSample(arr, targetDur) {
  if (!arr || !arr.length) return null;
  let best = null, bestDiff = Infinity;
  for (const p of arr) {
    if (p.watts == null) continue;
    const diff = Math.abs(p.dur - targetDur);
    if (diff < bestDiff) { bestDiff = diff; best = p; }
  }
  return (best && bestDiff <= Math.max(2, targetDur * 0.15)) ? best : null;
}
// Per duur de houder van de beste waarde over 90 dagen (recent én 31-90 d).
function buildMmpBests(curve) {
  if (!curve) return [];
  const targets = [{ s: 1200, l: '20 min' }, { s: 300, l: '5 min' }, { s: 60, l: '1 min' }, { s: 5, l: '5 sec' }];
  const out = [];
  for (const t of targets) {
    const r = _nearestSample(curve.recent, t.s);
    const p = _nearestSample(curve.previous, t.s);
    let holder = null, w = 0;
    if (r) { holder = r.activityId; w = r.watts; }
    if (p && p.watts > w) { holder = p.activityId; w = p.watts; }
    if (holder != null && w > 0) out.push({ id: String(holder), label: t.l, watts: Math.round(w), rank: t.s });
  }
  return out;
}
function buildMmpBadgeMap(curve) {
  const map = {};
  for (const b of buildMmpBests(curve)) {
    const cur = map[b.id];
    if (!cur || b.rank > cur.rank) map[b.id] = b;
  }
  return map;
}
async function ensureMmpCurve() {
  if (S._mmpBadgeMap !== undefined) return;
  S._mmpBadgeMap = null; // 'in behandeling', voorkomt dubbele fetch
  try {
    const d = await api('/api/state/mmp-curve');
    S._mmpBests = buildMmpBests(d);
    S._mmpBadgeMap = buildMmpBadgeMap(d);
  } catch (e) {
    S._mmpBests = [];
    S._mmpBadgeMap = {};
  }
}
async function _acEnsureLoadSeries() {
  if (_acLoadSeries !== undefined) return;
  _acLoadSeries = null;
  try { _acLoadSeries = (await api('/api/state/load-series?days=100')).series || []; }
  catch (e) { _acLoadSeries = []; }
}

// Plan-koppeling uit het weekplan: score bij een gekoppelde sessie, 'unplanned'
// voor een sessie op een dag waarvoor de planner iets had, anders niets.
function _acPlanIndex() {
  const wp = S.data?.weekPlan || {};
  const act = {}, wo = {}, unpl = new Set(), planned = new Set();
  for (const [date, sessions] of Object.entries(wp)) {
    for (const s of sessions || []) {
      if (s.unplanned) { if (s.stravaId != null) unpl.add(String(s.stravaId)); continue; }
      planned.add(date);
      if (s.missed || s.completionScore == null) continue;
      if (s.matchedActivityId != null) act[String(s.matchedActivityId)] = s.completionScore;
      if (s.matchedWorkoutId != null) wo[String(s.matchedWorkoutId)] = s.completionScore;
    }
  }
  return { act, wo, unpl, planned };
}
function _acPlanChip(score) {
  if (score === undefined) return '';
  if (score === 'unplanned') return '<span class="pf-chip pf-chip--sm">Ongepland</span>';
  const tone = score >= 8 ? 'ok' : score >= 5 ? 'warn' : 'bad';
  return '<span class="pf-chip pf-chip--sm pf-chip--' + tone + '">Plan ' + _acNl(score, 1) + '</span>';
}

function _acSportOf(item) { return item.kind === 'gym' ? 'gym' : _acIsRun(item.a) ? 'run' : 'bike'; }
function _unifiedFeed() {
  const items = [];
  (S.recentActs || []).forEach(a => items.push({ kind: 'strava', date: a.start_date, a }));
  (S.hevyWorkouts || []).forEach(w => items.push({ kind: 'gym', date: w.start_time, w }));
  items.sort((x, y) => new Date(y.date) - new Date(x.date));
  return items;
}
function _filterFeed(items, type) {
  if (type === 'fietsen') return items.filter(i => i.kind === 'strava' && _acIsRide(i.a));
  if (type === 'lopen')   return items.filter(i => i.kind === 'strava' && _acIsRun(i.a));
  if (type === 'gym')     return items.filter(i => i.kind === 'gym');
  return items;
}
// ISO-week: maandag in lokale tijd als sleutel
function _acMonday(d) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - (x.getDay() + 6) % 7);
  return x;
}
function _acIsoWeek(mon) {
  const t = new Date(mon); t.setDate(t.getDate() + 3);
  const jan4 = new Date(t.getFullYear(), 0, 4);
  return 1 + Math.round(((t - jan4) / 86400000 - 3 + (jan4.getDay() + 6) % 7) / 7);
}
const _acKey = d => { const m = _acMonday(d); return m.getFullYear() + '-' + String(m.getMonth() + 1).padStart(2, '0') + '-' + String(m.getDate()).padStart(2, '0'); };
const _acDayMon = d => d.getDate() + ' ' + PL_MON[d.getMonth()];
const _acDurSec = item => item.kind === 'gym' ? (_hevyDurMin(item.w) || 0) * 60 : (item.a.moving_time || 0);

function feedRow(item, plan) {
  const badgeMap = S._mmpBadgeMap || {};
  const sport = _acSportOf(item);
  const col = AC_SPORT[sport][1];
  let name, href = null, meta, cols, chip;
  const when = new Date(item.date);
  const dateStr = fmtD(item.date) + ' · ' + when.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const dim = v => v === '–' ? ' is-dim' : '';
  if (item.kind === 'gym') {
    const w = item.w, f = w.feed || {};
    name = _acGymName(w);
    if (w.id) href = '/workout/' + encodeURIComponent(w.id);
    const sets = f.workingSets ?? _hevySetCount(w);
    meta = dateStr + (sets ? ' · ' + sets + ' werksets' : '');
    const dur = _hevyDurMin(w);
    chip = plan.wo[String(w.id)] ?? (plan.planned.has(String(w.start_time).slice(0, 10)) ? 'unplanned' : undefined);
    cols = [[dur ? _acDur(dur * 60) : '–', 'duur', 1],
            [f.tonnage ? Math.round(f.tonnage).toLocaleString('nl-NL') + ' kg' : '–', 'volume', 1],
            [f.avgRPE != null ? _acNl(f.avgRPE, 1) : '–', 'gem. RPE', 1],
            [f.legLoadClass ? AC_LEG[f.legLoadClass] : '–', f.legLoadClass ? 'beenbelasting' : 'geen beenwerk', 0]];
  } else {
    const a = item.a;
    name = a.name || 'Activiteit';
    if (AC_LINK_TYPES.has(a.type)) href = '/activity/' + a.id;
    const run = _acIsRun(a), ride = _acIsRide(a);
    let p = '–';
    if (ride && a.average_watts) p = Math.round(a.average_watts) + ' W';
    if (run && a.distance > 0 && a.moving_time) {
      const sec = a.moving_time / (a.distance / 1000);
      p = Math.floor(sec / 60) + ':' + String(Math.round(sec % 60)).padStart(2, '0') + ' /km';
    }
    const b = ride ? badgeMap[String(a.id)] : null;
    meta = dateStr + (b ? '<span class="ac-best"> · beste ' + b.label + '</span>' : '');
    const d = String(a.start_date).slice(0, 10);
    chip = plan.act[String(a.id)] ?? ((plan.unpl.has(String(a.id)) || ((ride || run) && plan.planned.has(d))) ? 'unplanned' : undefined);
    cols = [[_acDur(a.moving_time), 'duur', 1], [a.distance > 0 ? _acNl(a.distance / 1000, 1) + ' km' : '–', 'afstand', 1],
            [p, run ? 'tempo' : 'gem.', 1], [a.etl != null ? String(a.etl) : '–', a.etl != null ? (AC_SRC[a.tssSource] || 'TSS') : 'TSS', 0]];
  }
  const tag = href ? 'a' : 'div';
  return '<' + tag + ' class="ac-row"' + (href ? ' href="' + href + '"' : '') + '>' +
    '<span class="ac-ico" style="color:var(' + col + ');background:color-mix(in srgb,var(' + col + ') 12%,transparent)">' + PF_SPORT_ICONS[sport] + '</span>' +
    '<span class="ac-main"><b>' + _plEsc(name) + '</b><span class="ac-meta">' + meta + _acPlanChip(chip) + '</span></span>' +
    '<span class="ac-cols">' + cols.map(([v, l, x]) => '<span class="' + (x ? 'ac-x' : 'ac-tss') + dim(v) + '">' + v + '<small>' + l + '</small></span>').join('') + '</span>' +
    '</' + tag + '>';
}

function renderActivityFeed() {
  const el = document.getElementById('allActs');
  if (!el) return;
  let items = _filterFeed(_unifiedFeed(), currentActivityFilter);
  if (activityWindowDays > 0) {
    const cutoff = Date.now() - activityWindowDays * 86400000;
    items = items.filter(i => new Date(i.date).getTime() >= cutoff);
  }
  const q = _acNorm(activitySearch.trim());
  if (q) items = items.filter(i => _acNorm(i.kind === 'gym' ? _acGymName(i.w) : i.a.name).includes(q));
  if (!items.length) {
    el.innerHTML = '<div class="pl-empty">' + (q ? 'Geen activiteiten met "' + _plEsc(activitySearch.trim()) + '" in deze periode' : 'Geen activiteiten in deze periode') + '</div>';
    return;
  }
  const plan = _acPlanIndex();
  // weektotalen over de hele gefilterde set, ook voorbij de toonlimiet
  const tot = {};
  items.forEach(i => { const k = _acKey(i.date); (tot[k] ??= { n: 0, sec: 0 }); tot[k].n++; tot[k].sec += _acDurSec(i); });
  let html = '', lastKey = null;
  items.slice(0, _acLimit).forEach(i => {
    const k = _acKey(i.date);
    if (k !== lastKey) {
      lastKey = k;
      const mon = _acMonday(i.date), sun = new Date(mon); sun.setDate(sun.getDate() + 6);
      html += '<div class="ac-wk" id="ac-wk-' + k + '"><b>Week ' + _acIsoWeek(mon) + ' · ' + _acDayMon(mon) + ' tot ' + _acDayMon(sun) + '</b><span>' +
        tot[k].n + (tot[k].n === 1 ? ' sessie' : ' sessies') + ' · ' + _acDur(tot[k].sec) + '</span></div>';
    }
    html += feedRow(i, plan);
  });
  if (items.length > _acLimit) html += '<div class="pl-acts"><button type="button" class="pf-btn-soft" onclick="showMoreActivities()">Meer tonen (' + (items.length - _acLimit) + ' over)</button></div>';
  el.innerHTML = html;
}

// Oordeelkop en legenda (G4): laatste zeven dagen. Belasting is duurbelasting uit de
// engine (enduranceMetrics.weeklyLoad, dezelfde reeks als ACWR en TSB), zonder kracht.
// Geen AI: zwaar = aantal sessies, licht = ACWR-band. De uren per sport staan als
// legenda in de kop van Volume per week, elk cijfer één keer.
function renderActKpis() {
  const cut = _last7Cut();
  const acts = (S.recentActs || []).filter(a => new Date(a.start_date).getTime() >= cut);
  const gym = (S.hevyWorkouts || []).filter(w => new Date(w.start_time).getTime() >= cut);
  const em = S.fullState?.enduranceMetrics || S.fullState?.metrics || null;
  const rides = acts.filter(_acIsRide), runs = acts.filter(_acIsRun);
  const sum = (arr, f) => arr.reduce((t, x) => t + (f(x) || 0), 0);
  const n = rides.length + runs.length + gym.length + acts.filter(a => !_acIsRide(a) && !_acIsRun(a)).length;
  const words = ['Geen', 'Eén', 'Twee', 'Drie', 'Vier', 'Vijf', 'Zes', 'Zeven', 'Acht', 'Negen', 'Tien'];
  const dayNames = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const now = new Date();
  const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.innerHTML = v; };
  setTxt('acDate', 'Activiteiten · ' + dayNames[now.getDay()] + ' ' + now.getDate() + ' ' + PL_MON[now.getMonth()] + ' ' + now.getFullYear());
  const heavy = (words[n] || n) + (n === 1 ? ' sessie' : ' sessies') + ' in zeven dagen.';
  let light = 'Strava en Hevy samen.';
  if (em && em.acwr) {
    const term = window.PFTip ? PFTip.term('acwr', 'ACWR ' + _acNl(em.acwr, 2), _acNl(em.acwr, 2)) : 'ACWR ' + _acNl(em.acwr, 2);
    light = (em.acwr > 1.3 ? 'Je belasting ligt boven je chronische niveau'
      : em.acwr < 0.8 ? 'Je belasting ligt onder je chronische niveau'
      : 'Je belasting ligt in lijn met je chronische niveau') + ', ' + term + '.';
  }
  const niets = !(S.recentActs || []).length && !(S.hevyWorkouts || []).length;
  if (niets) light = 'Koppel Strava of Hevy in Instellingen, dan vult je logboek zich.';
  setTxt('acTitle', niets ? 'Nog geen activiteiten. <span class="pf-verdict__light">' + light + '</span>'
    : _plEsc(heavy) + ' <span class="pf-verdict__light">' + pfGlueTerm(light) + '</span>');
  const dur = sec => { const m = Math.round(sec / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'u' + String(m % 60).padStart(2, '0'); };
  const k = (sw, lbl, val, sub) => '<span class="vd-k"><span class="vd-k-l">' + sw + lbl + '</span><b>' + val + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
  const dot = c => '<i class="ac-sw" style="background:var(' + c + ')"></i>';
  const km = arr => _acNl(sum(arr, a => a.distance) / 1000, 0) + ' km';
  const kp = [];
  if (rides.length) kp.push(k(dot(AC_SPORT.bike[1]), 'Fiets', dur(sum(rides, a => a.moving_time)), km(rides)));
  if (gym.length) kp.push(k(dot(AC_SPORT.gym[1]), 'Kracht', dur(sum(gym, w => (_hevyDurMin(w) || 0) * 60)), sum(gym, w => w.feed?.workingSets ?? _hevySetCount(w)) + ' werksets'));
  if (runs.length) kp.push(k(dot(AC_SPORT.run[1]), 'Lopen', dur(sum(runs, a => a.moving_time)), _acNl(sum(runs, a => a.distance) / 1000, 1) + ' km'));
  if (em && em.weeklyLoad != null) kp.push(k('<i class="ac-sw ac-sw--ln"></i>', window.PFTip ? PFTip.term('tss', 'Belasting', em.weeklyLoad + ' TSS') : 'Belasting', em.weeklyLoad, 'TSS'));
  document.getElementById('acKpis').innerHTML = kp.join('') || '<span class="vd-k">Geen sessies in zeven dagen</span>';
}

// Volume per week: uren per sport (Strava en Hevy) en de duurbelasting per week
// uit /api/state/load-series, dezelfde reeks als Planning.
function _acBuildWeeks() {
  const thisMon = _acMonday(new Date());
  const weeks = [];
  for (let i = 12; i >= 0; i--) { const m = new Date(thisMon); m.setDate(m.getDate() - 7 * i); weeks.push({ mon: m, key: _acKey(m), bike: 0, run: 0, gym: 0, load: null }); }
  const byKey = Object.fromEntries(weeks.map(w => [w.key, w]));
  _unifiedFeed().forEach(i => {
    const w = byKey[_acKey(i.date)];
    if (!w) return;
    if (i.kind === 'strava' && !_acIsRide(i.a) && !_acIsRun(i.a)) return;
    w[_acSportOf(i)] += _acDurSec(i) / 3600;
  });
  if (_acLoadSeries && _acLoadSeries.length) {
    _acLoadSeries.forEach(p => { const w = byKey[_acKey(p.date + 'T12:00:00')]; if (w) w.load = (w.load || 0) + (p.load || 0); });
    weeks.forEach(w => { if (w.load != null) w.load = Math.round(w.load); });
  }
  return weeks;
}
function drawActivityChart(svg) {
  if (!svg || !svg.clientWidth) return;
  const W = svg.clientWidth, narrow = W < 520, H = narrow ? 200 : 260;
  const top = 18, bot = 24, left = 30, right = 36, ch = H - top - bot;
  const d = _acWeeks.slice(-(narrow ? 9 : 13)), n = d.length;
  if (!n) { svg.innerHTML = ''; return; }
  const slot = (W - left - right) / n, bw = Math.max(6, slot * (narrow ? 0.6 : 0.5));
  const rawH = Math.max(1, ...d.map(w => w.bike + w.run + w.gym));
  const stepH = rawH > 12 ? 5 : rawH > 6 ? 4 : 2, maxH = Math.ceil(rawH / stepH) * stepH;
  const loads = d.map(w => w.load).filter(v => v != null);
  const rawL = Math.max(1, ...loads), stepL = rawL > 800 ? 500 : rawL > 300 ? 250 : 100, maxL = Math.ceil(rawL / stepL) * stepL;
  const y = v => top + ch - (v / maxH) * ch, yl = v => top + ch - (v / maxL) * ch, x = i => left + i * slot + (slot - bw) / 2;
  const fmtH = h => { const m = Math.round(h * 60); return Math.floor(m / 60) + 'u' + String(m % 60).padStart(2, '0'); };
  let s = '';
  for (let g = stepH; g <= maxH; g += stepH)
    s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + y(g) + '" y2="' + y(g) + '" style="stroke:var(--divider)" stroke-dasharray="2 4"/><text x="' + (left - 8) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + ' u</text>';
  s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + (top + ch) + '" y2="' + (top + ch) + '" style="stroke:var(--divider)"/>';
  d.forEach((w, i) => {
    const now = i === n - 1;
    let acc = 0;
    s += '<g class="ac-bar" tabindex="0" role="button" data-wk="' + w.key + '" aria-label="Week van ' + _acDayMon(w.mon) + ' in het logboek tonen"><title>Week van ' + _acDayMon(w.mon) + ': fiets ' + fmtH(w.bike) + ', kracht ' + fmtH(w.gym) + ', lopen ' + fmtH(w.run) +
      (w.load != null ? ', belasting ' + w.load + ' TSS' : '') + (now ? ' (lopende week)' : '') + '</title>';
    s += '<rect x="' + (left + i * slot) + '" y="' + top + '" width="' + slot + '" height="' + ch + '" fill="transparent"/>';
    [['bike', w.bike], ['gym', w.gym], ['run', w.run]].forEach(([k, v], j) => {
      if (!v) return;
      const y0 = y(acc), y1 = y(acc + v); acc += v;
      s += '<rect x="' + x(i) + '" y="' + (y1 + 1) + '" width="' + bw + '" height="' + Math.max(1, y0 - y1 - 1) + '" rx="' + (j === 0 ? 3 : 2) + '" style="fill:var(' + AC_SPORT[k][1] + ')" opacity="' + (now ? 0.55 : 1) + '"/>';
    });
    s += '</g>';
    if (i % (narrow ? 2 : 1) === (n - 1) % (narrow ? 2 : 1) || now)
      s += '<text x="' + (x(i) + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle"' + (now ? ' style="fill:var(--text);font-weight:700"' : '') + '>' + (now ? 'nu' : _acDayMon(w.mon)) + '</text>';
  });
  const pts = d.map((w, i) => w.load == null ? null : [x(i) + bw / 2, yl(w.load)]).filter(Boolean);
  if (pts.length > 1) s += '<polyline fill="none" style="stroke:var(--text)" stroke-width="1.5" stroke-linejoin="round" opacity=".55" points="' + pts.map(p => p.join(',')).join(' ') + '"/>';
  pts.forEach(p => { s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2.5" style="fill:var(--surface);stroke:var(--text)" stroke-width="1.5" opacity=".7" pointer-events="none"/>'; });
  if (loads.length) for (let g = stepL; g <= maxL; g += stepL) s += '<text x="' + (W - right + 6) + '" y="' + (yl(g) + 4) + '">' + g + '</text>';
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('height', H);
  svg.innerHTML = s;
  if (window.PFChartTip) PFChartTip.attach(svg, { slot, y0: top, y1: top + ch, points: d.map((w, i) => ({
    x: x(i) + bw / 2, title: 'Week van ' + _acDayMon(w.mon) + (i === n - 1 ? ' (lopend)' : ''),
    rows: [
      { label: 'Fiets', value: fmtH(w.bike), color: AC_SPORT.bike[1] },
      { label: 'Kracht', value: fmtH(w.gym), color: AC_SPORT.gym[1] },
      { label: 'Lopen', value: fmtH(w.run), color: AC_SPORT.run[1] },
      w.load != null ? { label: 'Belasting', value: w.load + ' TSS', color: '--text', y: yl(w.load) } : null,
    ] })) });
}
function _acJumpToWeek(key) {
  const ageDays = (Date.now() - new Date(key + 'T00:00:00').getTime()) / 86400000;
  if (activityWindowDays > 0 && ageDays > activityWindowDays - 7) setActivityWindow(ageDays > 83 ? 0 : 90);
  let el = document.getElementById('ac-wk-' + key);
  while (!el && document.querySelector('#allActs .pf-btn-soft')) { _acLimit += 100; renderActivityFeed(); el = document.getElementById('ac-wk-' + key); }
  if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
function renderActivityChart() {
  const svg = document.getElementById('acChart');
  if (!svg) return;
  _acWeeks = _acBuildWeeks();
  drawActivityChart(svg);
  if (!_acChartObs) {
    _acChartObs = new ResizeObserver(() => drawActivityChart(svg));
    _acChartObs.observe(svg);
    const go = e => { const g = e.target.closest('.ac-bar'); if (g) _acJumpToWeek(g.dataset.wk); };
    svg.addEventListener('click', go);
    svg.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
  }
}

function renderActivityBests() {
  const el = document.getElementById('acBest');
  if (!el || S._mmpBadgeMap === null || S._mmpBadgeMap === undefined) return;
  const bests = S._mmpBests || [];
  if (!bests.length) { el.innerHTML = '<div class="pl-empty">Nog geen vermogensdata in de laatste 90 dagen.</div>'; return; }
  const byId = Object.fromEntries((S.recentActs || []).map(a => [String(a.id), a]));
  el.innerHTML = bests.map(b => {
    const a = byId[b.id];
    const inner = '<span class="ac-best-d">' + b.label + '</span><span><b>' + _plEsc(a?.name || 'Rit') + '</b><small>' + (a ? fmtD(a.start_date) : '') + '</small></span>' +
      '<span class="ac-best-w">' + b.watts + '<small>watt</small></span>';
    return a ? '<a class="ac-best-row" href="/activity/' + a.id + '">' + inner + '</a>' : '<div class="ac-best-row">' + inner + '</div>';
  }).join('');
}

function renderActivitiesTab() {
  renderActKpis();
  renderActivityFeed();
  renderActivityChart();
  renderActivityBests();
  ensureMmpCurve().then(() => { renderActivityFeed(); renderActivityBests(); });
  _acEnsureLoadSeries().then(renderActivityChart);
}


// ── Gewicht CSV import ────────────────────────────────────────────────────────
wuz = document.getElementById('weightUploadZone');
wuz.addEventListener('dragover', e=>{e.preventDefault();wuz.classList.add('over');});
wuz.addEventListener('dragleave', ()=>wuz.classList.remove('over'));
wuz.addEventListener('drop', e=>{e.preventDefault();wuz.classList.remove('over');handleWeightImport(e.dataTransfer.files[0]);});

async function handleWeightImport(file) {
  if (!file) return;
  const msg = document.getElementById('weightImportMsg');
  msg.className = 'alert alert-info mt-2';
  msg.textContent = '⚖️ Bestand verwerken...';

  const fd = new FormData();
  fd.append('csvfile', file);
  try {
    const r = await fetch('/api/weight/import', { method: 'POST', body: fd }).then(res => res.json());
    if (r.error) throw new Error(r.error);
    msg.className = 'alert alert-success mt-2';
    msg.innerHTML = `✓ <strong>${r.imported} metingen geïmporteerd</strong> (${r.unit})<br>
      Periode: ${r.oldest} t/m ${r.newest}<br>
      Totaal in log: ${r.total} datums${r.skipped > 0 ? ` · ${r.skipped} regels overgeslagen` : ''}`;
    // Reload data to reflect new weight log
    await loadUserData();
  } catch(e) {
    msg.className = 'alert alert-error mt-2';
    msg.textContent = '✗ Import mislukt: ' + e.message;
  }
}

// ── Literatuur ────────────────────────────────────────────────────────────────
async function loadLiterature() {
  try {
    const lit = await api('/api/literature');
    renderLiterature(lit);
  } catch {}
}

// Literatuur staat in de rail van Coach: titel en bron per regel, de tekst
// opent per bron. Alleen de AI-analyse leest de inhoud.
function renderLiterature(lit) {
  const el = document.getElementById('litList');
  document.getElementById('litCount').textContent = lit.length ? `${lit.length} bron${lit.length > 1 ? 'nen' : ''}` : '';
  if (!lit.length) { el.innerHTML = '<p class="pl-note">Geen literatuur toegevoegd.</p>'; return; }
  el.innerHTML = lit.map(l => {
    const kind = /\.pdf$/i.test(l.source || '') ? 'PDF' : 'TXT';
    return `<details class="co-lit">
      <summary class="st-src"><span class="st-src-d">${kind}</span><span>${_esc(l.title)}<small>${_esc(l.addedDate || '')}${l.source ? ' · ' + _esc(l.source) : ''}</small></span><button type="button" class="pf-btn-text" onclick="event.preventDefault();deleteLit('${_esc(l.id)}')" aria-label="${_esc(l.title)} verwijderen">Verwijderen</button></summary>
      <div class="co-lit-body">${_esc(l.content || '')}</div>
    </details>`;
  }).join('');
}

function toggleLitAdd(open) {
  const panel = document.getElementById('litAdd');
  const btn = document.getElementById('btnLitAdd');
  const show = open ?? panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !show);
  btn.classList.toggle('hidden', show);
  btn.setAttribute('aria-expanded', String(show));
  if (show) document.getElementById('litUploadTitle').focus({ preventScroll: true });
  else btn.focus({ preventScroll: true });
}

function _flagFieldError(el) {
  el.classList.add('field-error');
  el.focus();
  el.addEventListener('input', () => el.classList.remove('field-error'), { once: true });
}

async function deleteLit(id) {
  try {
    await api('/api/literature/' + id, { method: 'DELETE' });
    await loadLiterature();
  } catch(e) {
    document.getElementById('litList').insertAdjacentHTML('afterbegin', `<div class="alert alert-error">${e.message}</div>`);
  }
}

async function saveLitPaste() {
  const titleEl = document.getElementById('litPasteTitle');
  const contentEl = document.getElementById('litPasteContent');
  const title = titleEl.value.trim();
  const content = contentEl.value.trim();
  if (!title || !content) { _flagFieldError(!title ? titleEl : contentEl); return; }
  const btn = document.getElementById('btnLitPaste');
  btn.textContent = 'Opslaan...'; btn.disabled = true;
  try {
    await api('/api/literature', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, content }) });
    titleEl.value = '';
    contentEl.value = '';
    await loadLiterature();
    btn.textContent = '✓ Toegevoegd';
    setTimeout(() => { btn.textContent = 'Toevoegen'; btn.disabled = false; }, 2000);
  } catch(e) {
    btn.textContent = 'Toevoegen'; btn.disabled = false;
    const msg = document.getElementById('litPasteMsg');
    msg.classList.remove('hidden');
    msg.innerHTML = `<div class="alert alert-error">${e.message}</div>`;
  }
}

const luz = document.getElementById('litUploadZone');
luz.addEventListener('dragover', e => { e.preventDefault(); luz.classList.add('over'); });
luz.addEventListener('dragleave', () => luz.classList.remove('over'));
luz.addEventListener('drop', e => { e.preventDefault(); luz.classList.remove('over'); handleLitUpload(e.dataTransfer.files[0]); });

async function handleLitUpload(file) {
  if (!file) return;
  const titleEl = document.getElementById('litUploadTitle');
  const title = titleEl.value.trim();
  if (!title) { _flagFieldError(titleEl); return; }
  const msg = document.getElementById('litUploadMsg');
  msg.className = 'alert alert-info mt-2';
  msg.textContent = file.type === 'application/pdf' ? '📄 PDF verwerken via AI...' : '📄 Bestand inlezen...';
  const fd = new FormData(); fd.append('file', file); fd.append('title', title);
  try {
    await fetch('/api/literature/upload', { method: 'POST', body: fd }).then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error); return d; }));
    document.getElementById('litUploadTitle').value = '';
    msg.className = 'alert alert-success mt-2';
    msg.textContent = '✓ Toegevoegd' + (file.type === 'application/pdf' ? ' (PDF samengevat)' : '');
    await loadLiterature();
  } catch(e) { msg.className = 'alert alert-error mt-2'; msg.textContent = '✗ ' + e.message; }
}

// ── Charts ────────────────────────────────────────────────────────────────────
let chartInstances = {};

// Theme-aware chart-tokens: leest de live CSS-variabelen uit theme.css zodat
// grafieken correct renderen in light (crème) én dark mode. Vervangt de
// hardcoded rgba(255,255,255,0.06)/#666-waarden die in light mode onzichtbaar zijn.
function _chartTheme() {
  const cs = getComputedStyle(document.documentElement);
  const gridColor = cs.getPropertyValue('--border').trim() || '#d8d1bf';
  const tickColor = cs.getPropertyValue('--muted').trim() || '#4a5375';
  const textColor = cs.getPropertyValue('--text').trim() || tickColor;
  return { gridColor, tickColor, textColor };
}

function _baseChartOpts() {
  const { gridColor, tickColor, textColor } = _chartTheme();
  return {
    responsive: true,
    plugins: { legend: { labels: { color: textColor, font: { size: 11 } } }, tooltip: { mode: 'index', intersect: false } },
    scales: {
      x: { grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 10 }, maxTicksLimit: 12 } },
      y: { grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 11 } } }
    }
  };
}

function destroyChart(id) {
  if (chartInstances[id]) { chartInstances[id].destroy(); delete chartInstances[id]; }
}

function makeChart(id, config) {
  destroyChart(id);
  const ctx = document.getElementById(id).getContext('2d');
  chartInstances[id] = new Chart(ctx, config);
}

// ── Voortgang-tab (M5) ────────────────────────────────────────────────────────
// Beantwoordt eerst "word ik fitter?". Elk cijfer komt uit de engine of een
// bestaand endpoint; hier gebeurt alleen opmaak, filtering op periode en een
// verschil tussen twee punten van dezelfde reeks. Grafieken zijn SVG in de
// stijl van Planning (drawPlanningChart) en tekenen opnieuw bij elke resize.
const VG_PERIODS = [['3m', 90], ['6m', 180], ['1j', 365], ['Alles', Infinity]];
const VG_DAY = 86400000;
const VG = { seg: 'fiets', period: { ftp: '1j', pmc: '6m', wt: '1j' }, vol: 'maand', data: {}, charts: {}, liftVis: null };
const VG_LIFT_COLS = ['--accent', '--chart-speed', '--chart-hr', '--chart-cad', '--chart-grade', '--accent2', '--chart-alt'];
const VG_MUSCLE = [['lower_body', 'Onderlichaam', '--accent2'], ['push', 'Push', '--chart-hr'], ['pull', 'Pull', '--chart-speed'], ['core', 'Core', '--chart-cad'], ['other', 'Overig', '--chart-alt']];
const VG_DISC = [['fiets', 'cycling', 'Fiets', '--accent2'], ['loop', 'running', 'Loop', '--chart-hr'], ['kracht', 'strength', 'Kracht', '--chart-cad'], ['overig', 'other', 'Overig', '--chart-alt']];
const VG_MODEL = { 'polarized': 'Pol', 'pyramidal': 'Pyr', 'threshold-heavy': 'Thr', 'volume-only': 'Vol', 'gemengd': 'Gem', 'mixed/onbekend': '–' };
const PP_CAT_NL = {
  'Untrained': 'Ongetraind', 'Fair': 'Beginner', 'Moderate': 'Amateur', 'Good': 'Gevorderd',
  'Very Good': 'Wedstrijdklasse', 'Excellent': 'Elite', 'Exceptional': 'Top amateur', 'World Class': 'Wereldklasse',
};
let _vgObs = null;

function formatDur(s) {
  if (s < 60) return s + 's';
  if (s < 3600) { const m = Math.floor(s / 60), r = s % 60; return m + 'm' + (r ? String(r).padStart(2,'0') + 's' : ''); }
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h + 'u' + (m ? m + 'm' : '');
}

const _vgNl = (v, dec) => (dec != null ? Number(v).toFixed(dec) : String(v)).replace('.', ',').replace('-', '−');
const _vgSigned = (v, dec) => (v > 0 ? '+' : v < 0 ? '−' : '') + _vgNl(Math.abs(v), dec);
const _vgThousands = v => Math.round(v).toLocaleString('nl-NL');
const _vgMs = iso => Date.parse(String(iso).slice(0, 10) + 'T12:00:00Z');
const _vgCut = key => { const d = VG_PERIODS.find(p => p[0] === VG.period[key])[1]; return d === Infinity ? -Infinity : Date.now() - d * VG_DAY; };
function _vgGet(key, url) {
  if (!VG.data[key]) VG.data[key] = api(url).catch(e => { delete VG.data[key]; throw e; });
  return VG.data[key];
}
// Punt uit een datumreeks op of vlak voor t (binnen tolerantie), anders null.
function _vgAt(arr, t, tolDays = 21) {
  let best = null;
  for (const p of arr) { if (p.t <= t) best = p; else break; }
  return best && t - best.t <= tolDays * VG_DAY ? best : null;
}

// Vandaag-afhankelijke reeksen uit de gecachte endpoints, met een ms-tijdstempel.
async function _vgSeries() {
  const [pt, ls] = await Promise.all([
    _vgGet('pt', '/api/charts/power-trends'),
    _vgGet('ls', '/api/state/load-series?days=9999'),
  ]);
  return {
    ftp: (pt.ftpSeries || []).map(p => ({ ...p, t: _vgMs(p.date) })),
    cp: (pt.cpSeries || []).map(p => ({ ...p, t: _vgMs(p.date) })),
    load: (ls.series || []).map(p => ({ ...p, t: _vgMs(p.date) })),
  };
}

// ── Ingang: tab openen, sync of themawissel ──
async function loadCharts() {
  VG.data = {};
  _vgPeriodButtons();
  if (!_vgObs) {
    _vgObs = new ResizeObserver(es => es.forEach(e => _vgDraw(e.target.dataset.vg)));
    document.querySelectorAll('#tab-voortgang [data-vg]').forEach(svg => _vgObs.observe(svg));
  }
  vgRenderHead();
  await switchTrendSeg(VG.seg);
}

async function switchTrendSeg(seg) {
  VG.seg = seg;
  document.querySelectorAll('#vgSegs .vg-seg').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.seg === seg)));
  document.querySelectorAll('#tab-voortgang .vg-pane').forEach(p => p.classList.toggle('hidden', p.dataset.seg !== seg));
  const r = { fiets: _vgFiets, hardlopen: _vgHardlopen, kracht: _vgKracht, belasting: _vgBelasting, lichaam: _vgLichaam }[seg];
  if (r) await r().catch(e => console.error('[voortgang]', seg, e));
}

function _vgDraw(key) {
  const svg = key && document.querySelector('#tab-voortgang [data-vg="' + key + '"]');
  if (!svg || !svg.clientWidth || !VG.charts[key]) return;
  VG.charts[key](svg);
}

function _vgPeriodButtons() {
  document.querySelectorAll('#tab-voortgang [data-period]').forEach(box => {
    const key = box.dataset.period;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Periode');
    box.innerHTML = VG_PERIODS.map(([p]) => '<button type="button" class="vg-seg" aria-pressed="' + (VG.period[key] === p) +
      '" onclick="vgSetPeriod(\'' + key + '\',\'' + p + '\')">' + p + '</button>').join('');
  });
}
function vgSetPeriod(key, p) { VG.period[key] = p; _vgPeriodButtons(); _vgDraw(key); }

function vgOpenCoach() {
  _coachReturnContext = { label: 'Voortgang', action: () => showTab('voortgang') };
  showTab('analyse');
}

// ── Kop en legenda's (G8) ──
// Oordeelkop zonder AI: zwaar het FTP-oordeel over 90 dagen (drempel 2%, mockup M5),
// licht de verandering van FTP en fitheid (CTL over zes weken). De stand zelf staat
// als legenda in de kop van de grafiek waar hij bij hoort, elk cijfer één keer.
// TSB en ACWR staan hier niet: die toont Vandaag al.
async function vgRenderHead() {
  const fs = S.fullState;
  const now = new Date();
  const titleEl = document.getElementById('vgTitle');
  document.getElementById('vgDate').textContent = 'Voortgang · ' + now.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  let ser = null;
  try { ser = await _vgSeries(); } catch (e) {
    titleEl.textContent = 'Voortgang kon niet geladen worden. ';
    titleEl.insertAdjacentHTML('beforeend', '<span class="pf-verdict__light">' + _plEsc(e.message) + '</span>');
    return;
  }
  if (!fs) return;

  const ftpNow = fs.ftpInfo?.ftp ?? null;
  const ref = _vgAt(ser.ftp, Date.now() - 90 * VG_DAY);
  const dFtp = ftpNow != null && ref ? ftpNow - ref.ftp : null;
  const refMon = ref ? PL_MON[new Date(ref.t).getUTCMonth()] : '';
  const mon = { jan:'januari', feb:'februari', mrt:'maart', apr:'april', mei:'mei', jun:'juni', jul:'juli', aug:'augustus', sep:'september', okt:'oktober', nov:'november', dec:'december' }[refMon] || refMon;
  const em = fs.enduranceMetrics || {};
  const ctl6 = _vgAt(ser.load, Date.now() - 42 * VG_DAY, 2);
  const term = (k, lbl, v) => window.PFTip ? PFTip.term(k, lbl, v) : lbl;
  let heavy;
  const light = [];
  if (ftpNow == null && !ser.ftp.some(p => p.activityId)) {
    heavy = 'Nog geen FTP-meting.';
    light.push('Die volgt uit je eerste rit met vermogensmeter');
  } else if (ftpNow == null) {
    heavy = 'Geen recente FTP-meting.';
    light.push('Geen rit met vermogensmeter in de afgelopen 60 dagen');
  } else if (dFtp == null) {
    heavy = 'Nog te kort gemeten.';
    light.push('Er is nog geen FTP van 90 dagen geleden om mee te vergelijken');
  } else {
    const pct = dFtp / ref.ftp * 100;
    heavy = (pct > 2 ? 'Fitter dan in ' + mon : pct < -2 ? 'Minder fit dan in ' + mon : 'Stabiel sinds ' + mon) + '.';
    light.push(term('ftp', 'FTP', ftpNow + ' W') + ' ' + (Math.round(dFtp) ? _vgSigned(Math.round(dFtp)) + ' W in 90 dagen' : 'gelijk over 90 dagen'));
  }
  if (em.ctl != null && ctl6) {
    const dc = Math.round(em.ctl - ctl6.ctl);
    light.push('fitheid (' + term('ctl', 'CTL', _vgNl(Math.round(em.ctl))) + ') ' + (dc ? _vgSigned(dc) + ' in zes weken' : 'gelijk over zes weken'));
  }
  // Met FTP-verschil één zin ("FTP +8 W in 90 dagen, fitheid ..."), anders twee zinnen.
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const lt = dFtp != null ? light.join(', ') : light.map(cap).join('. ');
  const ftpLink = ftpNow == null && !S.data?.settings?.ftp
    ? ' <a href="/instellingen" style="color:var(--accent)" onclick="return openFtpInstelling()">Vul je FTP in bij Instellingen</a>.' : '';
  titleEl.innerHTML = _plEsc(heavy) + ' <span class="pf-verdict__light">' + pfGlueTerm(cap(lt) + '.') + ftpLink + '</span>';

  // Chips alleen bij een waarschuwing.
  const chips = [];
  // Duurplateaus elk een chip; krachtplateaus samen in één chip die naar Kracht
  // leidt, waar de lijst per spiergroep staat.
  (fs.plateaus || []).filter(p => p.domain !== 'strength').forEach(p => {
    const lbl = p.domain === 'cycling' ? 'Plateau: top-NP op de fiets' : 'Plateau: toptempo hardlopen';
    chips.push('<span class="pf-chip pf-chip--warn" title="' + _plEsc(p.detail) + '">' + _plEsc(lbl) + '</span>');
  });
  const strPl = (fs.plateaus || []).filter(p => p.domain === 'strength');
  if (strPl.length) {
    chips.push('<button type="button" class="pf-chip pf-chip--warn vg-chip-btn" onclick="switchTrendSeg(\'kracht\')">' +
      (strPl.length === 1 ? 'Plateau: e1RM ' + _plEsc(strPl[0].exercise) : strPl.length + ' oefeningen op plateau') + '</button>');
  }
  const ov = fs.overreaching;
  if (ov && ov.level && ov.level !== 'none') {
    chips.push('<span class="pf-chip pf-chip--warn" title="' + _plEsc((ov.flags || []).join(' · ')) + '">Overbelasting: ' +
      ({ mild: 'licht', moderate: 'matig', severe: 'zwaar' }[ov.level] || ov.level) + '</span>');
  }
  document.getElementById('vgChips').innerHTML = chips.join('');

  // Legenda FTP-verloop: de stip is de kleur van de lijn in de grafiek.
  const kg = fs.currentWeight;
  const cpLast = [...ser.cp].reverse().find(p => p.cp != null);
  const ftpVal = ftpNow ?? (S.data?.settings?.ftp || null);
  document.getElementById('vgFtpK').innerHTML = [
    ftpVal != null ? _vgK('--accent', 'FTP', ftpVal, ftpNow == null ? 'W, ingesteld' : 'W' + (kg ? ' · ' + _vgNl(ftpVal / kg, 2) + ' W/kg' : '')) : '',
    cpLast ? _vgK('--chart-speed', 'Critical power', Math.round(cpLast.cp), 'W' + (cpLast.wPrime != null ? ' · W′ ' + _vgNl(cpLast.wPrime / 1000, 1) + ' kJ' : '')) : '',
  ].join('');
  // Legenda belasting: stand van vandaag, de verandering staat in de kop.
  document.getElementById('vgPmcK').innerHTML = em.ctl == null ? '' : [
    _vgK('--accent', term('ctl', 'Fitheid', _vgNl(Math.round(em.ctl))), Math.round(em.ctl), 'CTL'),
    em.atl != null ? _vgK('--chart-hr', term('atl', 'Vermoeidheid', _vgNl(Math.round(em.atl))), Math.round(em.atl), 'ATL') : '',
  ].join('');
  vgRenderPrognosis(fs.ctlProjection, term);
}

// Prognosekaart (M5 stap 3): engine.projectCtl rekent, hier alleen tekst.
// Met A-doel: fitheid en vorm op de ochtend van de wedstrijd tegen de canonband;
// zonder A-doel: fitheid aan het eind van de macrocyclus.
function vgRenderPrognosis(pr, term) {
  const box = document.getElementById('vgWhy');
  if (!pr || !pr.daily?.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  const dt = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const d = Math.round(pr.deltaCtl);
  const diff = d === 0 ? 'gelijk aan nu' : (d > 0 ? d + ' hoger' : Math.abs(d) + ' lager') + ' dan nu';
  let p, warn = '';
  if (pr.atEvent) {
    const ev = pr.atEvent, b = pr.raceTsbBand;
    const name = pr.eventName ? ' (' + _plEsc(pr.eventName) + ')' : '';
    p = 'Volg je het plan, dan staat je ' + term('ctl', 'fitheid', _vgNl(Math.round(ev.ctl))) + ' op ' + dt(ev.date) + name + ' rond ' +
      Math.round(ev.ctl) + ', ' + diff + '. ' + cap1(term('tsb', 'vorm', _vgNl(Math.round(ev.tsb)))) + ' die ochtend ' + _vgSigned(Math.round(ev.tsb)) + ', ' +
      (ev.tsbVerdict === 'in_band' ? 'binnen' : ev.tsbVerdict === 'below' ? 'onder' : 'boven') + ' de racedagband van +' + b.min + ' tot +' + b.max + '.';
  } else {
    p = 'Volg je het plan, dan staat je ' + term('ctl', 'fitheid', _vgNl(Math.round(pr.end.ctl))) + ' op ' + dt(pr.end.date) + ' rond ' + Math.round(pr.end.ctl) + ', ' + diff + '. Er staat geen A-doel, dus geen wedstrijdvorm.';
  }
  // Daling richting het doel komt sinds C5n alleen nog door het urenbudget.
  const tp = S.fullState?.trainingPlan || {};
  if (d < 0 && pr.atEvent && pr.cappedWeeks) warn = '<p class="pl-note vg-prog-warn">Binnen ' +
    (tp.weeklyHours ? _vgNl(tp.weeklyHours) + ' uur duurtraining per week' : 'je urenbudget') + ' bouwt het plan je fitheid niet verder op.</p>';
  box.innerHTML = '<div class="pf-label">Prognose volgens plan</div><p>' + p + '</p>' + warn +
    '<small>Berekend door de engine met je weekschema en de geplande weekbelasting, niet door de AI' +
    (pr.cappedWeeks ? '. ' + pr.cappedWeeks + (pr.cappedWeeks === 1 ? ' week is' : ' weken zijn') + ' begrensd op je urenbudget' +
      (tp.budgetSource === 'recent' ? ' (gemiddelde van je laatste 8 weken plus 10%, stel het in bij Planning)' : '') : '') + '.</small>';
  box.classList.remove('hidden');
  function cap1(t) { return t.replace(/^(<[^>]*>)?([a-z])/, (m, tag, c) => (tag || '') + c.toUpperCase()); }
}
// Eén legenda-item: stip in de lijnkleur, label, waarde, eenheid.
function _vgK(col, lbl, val, unit) {
  return '<span class="vd-k"><span class="vd-k-l">' + (col ? '<i class="vg-dot-lbl" style="background:var(' + col + ')"></i>' : '') + lbl + '</span><b>' + val + '</b>' + (unit ? '<small>' + unit + '</small>' : '') + '</span>';
}

// ── Grafiekhulpjes ──
function _vgNice(lo, hi, n = 3) {
  if (!(hi > lo)) { hi = lo + 1; lo = lo - 1; }
  const raw = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
  const step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, ticks = [];
  for (let t = a; t <= b + step / 1e6; t += step) ticks.push(+t.toFixed(6));
  return { lo: a, hi: b, ticks };
}
function _vgFrame(svg, H, xr, yr, o = {}) {
  const W = svg.clientWidth, narrow = W < 520;
  const top = o.top ?? 14, bot = o.noX ? 6 : 22, left = o.left ?? 34, right = o.right ?? (narrow ? 6 : 12);
  const cw = W - left - right, ch = H - top - bot;
  const x = v => left + (xr[1] === xr[0] ? cw / 2 : (v - xr[0]) / (xr[1] - xr[0]) * cw);
  const y = v => top + ch - (v - yr.lo) / (yr.hi - yr.lo) * ch;
  let s = '';
  if (!o.noGrid) yr.ticks.forEach(g => {
    s += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + y(g).toFixed(1) + '" y2="' + y(g).toFixed(1) + '" style="stroke:var(--divider)" stroke-dasharray="2 4"/>' +
         '<text x="' + (left - 8) + '" y="' + (y(g) + 4).toFixed(1) + '" text-anchor="end">' + (yr.fmt || String)(g) + '</text>';
  });
  return { W, H, narrow, top, bot, left, right, cw, ch, x, y, s };
}
function _vgPath(pts) {
  let d = '', pen = false;
  pts.forEach(([X, Y]) => { if (Y == null || isNaN(Y)) { pen = false; return; } d += (pen ? 'L' : 'M') + X.toFixed(1) + ' ' + Y.toFixed(1); pen = true; });
  return d;
}
function _vgArea(pts, y0, col) {
  const p = pts.filter(q => q[1] != null && !isNaN(q[1]));
  if (p.length < 2) return '';
  const id = 'vgg' + Math.random().toString(36).slice(2, 8);
  return '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(' + col + ')" stop-opacity=".18"/><stop offset="1" style="stop-color:var(' + col + ')" stop-opacity="0"/></linearGradient></defs>' +
    '<path d="' + _vgPath(p) + 'L' + p[p.length - 1][0].toFixed(1) + ' ' + y0 + 'L' + p[0][0].toFixed(1) + ' ' + y0 + 'Z" fill="url(#' + id + ')"/>';
}
function _vgMonths(f, xr) {
  const d = new Date(xr[0]); d.setUTCDate(1); d.setUTCHours(12); d.setUTCMonth(d.getUTCMonth() + 1);
  const months = [];
  while (d.getTime() <= xr[1]) { months.push(d.getTime()); d.setUTCMonth(d.getUTCMonth() + 1); }
  const maxLbl = Math.max(2, Math.floor(f.cw / (f.narrow ? 52 : 64)));
  // Stappen die op januari uitkomen, zodat elk jaar zijn jaartal houdt; vanaf
  // een stap van een jaar alleen jaartallen.
  const need = months.length / maxLbl;
  const stepM = [1, 2, 3, 4, 6, 12].find(n => n >= need) || Math.ceil(need / 12) * 12;
  let s = '';
  months.forEach(t => {
    const dt = new Date(t), m = dt.getUTCMonth(), y = dt.getUTCFullYear();
    if ((y * 12 + m) % stepM) return;
    const lbl = stepM >= 12 ? y : PL_MON[m] + (m === 0 && months.length > 12 ? ' ' + String(y).slice(2) : '');
    s += '<text x="' + f.x(t).toFixed(1) + '" y="' + (f.H - 4) + '" text-anchor="middle">' + lbl + '</text>';
  });
  return s;
}
// tip: optionele grafiek-tooltip ({ points, slot, ... }, zie pf-charttip.js)
function _vgFinish(svg, f, s, tip) {
  svg.setAttribute('viewBox', '0 0 ' + f.W + ' ' + f.H); svg.setAttribute('height', f.H); svg.innerHTML = s;
  if (window.PFChartTip) PFChartTip.attach(svg, tip ? Object.assign({ y0: f.top, y1: f.top + f.ch }, tip) : { points: [] });
}
function _vgEmpty(svg, txt, H = 120) {
  if (window.PFChartTip) PFChartTip.attach(svg, { points: [] });
  const W = svg.clientWidth || 300;
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H);
  // SVG-tekst breekt niet zelf af: op een smal scherm per woord over regels verdelen.
  const max = Math.max(12, Math.floor(W / 7)), lines = [''];
  txt.split(' ').forEach(w => {
    const cur = lines[lines.length - 1];
    if (cur && (cur + ' ' + w).length > max) lines.push(w); else lines[lines.length - 1] = cur ? cur + ' ' + w : w;
  });
  const y0 = H / 2 - (lines.length - 1) * 9;
  svg.innerHTML = '<text text-anchor="middle" style="font-size:13px;fill:var(--muted)">' +
    lines.map((l, i) => '<tspan x="' + W / 2 + '" y="' + (y0 + i * 18) + '">' + _plEsc(l) + '</tspan>').join('') + '</text>';
}
// Onzichtbare hitcirkel met tooltip, plus een stip die verschijnt bij hover.
function _vgHit(X, Y, col, title, onclick) {
  return '<circle class="vg-hit' + (onclick ? ' is-link' : '') + '" cx="' + X.toFixed(1) + '" cy="' + Y.toFixed(1) + '" r="9" fill="transparent"' +
    (onclick ? ' onclick="' + onclick + '"' : '') + '><title>' + _plEsc(title) + '</title></circle>' +
    '<circle class="vg-dot" cx="' + X.toFixed(1) + '" cy="' + Y.toFixed(1) + '" r="4" style="fill:var(' + col + ');stroke:var(--surface)" stroke-width="2" pointer-events="none"/>';
}
function _vgEndDot(X, Y, col) { return '<circle cx="' + X.toFixed(1) + '" cy="' + Y.toFixed(1) + '" r="4.5" style="fill:var(' + col + ');stroke:var(--surface)" stroke-width="2"/>'; }
function _vgBar(x0, bw, yTop, yBot, r) {
  r = Math.max(0, Math.min(r, bw / 2, yBot - yTop));
  return 'M' + x0.toFixed(1) + ',' + yBot.toFixed(1) + 'V' + (yTop + r).toFixed(1) + 'Q' + x0.toFixed(1) + ',' + yTop.toFixed(1) + ' ' + (x0 + r).toFixed(1) + ',' + yTop.toFixed(1) +
    'H' + (x0 + bw - r).toFixed(1) + 'Q' + (x0 + bw).toFixed(1) + ',' + yTop.toFixed(1) + ' ' + (x0 + bw).toFixed(1) + ',' + (yTop + r).toFixed(1) + 'V' + yBot.toFixed(1) + 'Z';
}
// Gestapelde staven per week; rows = [{t, parts:[[waarde, kleurtoken, label]], title}]
function _vgStacked(svg, rows, H, unit) {
  if (!rows.length) return _vgEmpty(svg, 'Nog geen data in deze periode.');
  const tot = rows.map(r => r.parts.reduce((a, p) => a + (p[0] || 0), 0));
  const yr = _vgNice(0, Math.max(...tot, 1), 3); yr.fmt = v => _vgThousands(v);
  const W = svg.clientWidth, left = yr.hi >= 10000 ? 44 : 34;
  const f = _vgFrame(svg, H, [0, 1], yr, { left, right: 2 });
  const slot = f.cw / rows.length, bw = Math.max(3, slot * (f.narrow ? 0.66 : 0.6));
  let s = f.s;
  rows.forEach((r, i) => {
    const x0 = f.left + i * slot + (slot - bw) / 2;
    let acc = 0;
    const segs = r.parts.filter(p => p[0] > 0);
    segs.forEach((p, k) => {
      const yb = f.y(acc), yt = f.y(acc + p[0]);
      acc += p[0];
      const top = k === segs.length - 1;
      s += top ? '<path d="' + _vgBar(x0, bw, yt, yb, 4) + '" style="fill:var(' + p[1] + ')"/>'
               : '<rect x="' + x0.toFixed(1) + '" y="' + yt.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, yb - yt - 1).toFixed(1) + '" style="fill:var(' + p[1] + ')"/>';
    });
    s += '<rect x="' + (f.left + i * slot).toFixed(1) + '" y="' + f.top + '" width="' + slot.toFixed(1) + '" height="' + f.ch + '" fill="transparent"><title>' + _plEsc(r.title) + '</title></rect>';
  });
  let lastM = -1;
  rows.forEach((r, i) => {
    const dt = new Date(r.t), m = dt.getUTCMonth();
    if (m !== lastM && dt.getUTCDate() <= 7) { lastM = m; s += '<text x="' + (f.left + i * slot + 2).toFixed(1) + '" y="' + (H - 4) + '">' + PL_MON[m] + '</text>'; }
  });
  _vgFinish(svg, f, s, { slot, points: rows.map((r, i) => ({ x: f.left + i * slot + slot / 2, title: r.tipTitle,
    rows: [r.tipTotal ? { label: 'Totaal', value: r.tipTotal } : null]
      .concat(r.parts.filter(p => p[0] > 0).map(p => ({ label: p[2], value: unit ? unit(p[0]) : String(p[0]), color: p[1] }))),
    note: r.tipNote })) });
}

// ── Segment Fiets ──
async function _vgFiets() {
  _vgCoach();
  const [ser, mmp, prof] = await Promise.all([
    _vgSeries(),
    _vgGet('mmp', '/api/state/mmp-curve').catch(() => null),
    _vgGet('prof', '/api/state/power-profile').catch(() => null),
  ]);
  VG.charts.ftp = svg => _vgChartFtp(svg, ser);
  VG.charts.mmp = svg => _vgChartMmp(svg, mmp);
  VG.charts.ef = svg => _vgChartEf(svg);
  ['ftp', 'mmp', 'ef'].forEach(_vgDraw);

  // MMP berekenen blijft beschikbaar; de uitleg alleen als er nog niets is.
  const emptyTxt = document.getElementById('vgMmpEmptyText');
  const hasMmp = mmp && (mmp.recentCount || mmp.previousCount);
  emptyTxt.textContent = hasMmp ? '' : 'Bereken de MMP voor je ritten met vermogensmeter (' + (mmp?.totalActivities ?? 0) + ' in cache).';
  emptyTxt.classList.toggle('hidden', !!hasMmp);
  document.getElementById('vgMmpEmpty').classList.remove('hidden');

  // Aerobe efficiëntie: de trendregel boven de grafiek
  const aet = S.fullState?.aerobicEfficiencyTrend;
  const ps = aet?.powerSeries || [];
  const dir = { improving: 'stijgend', declining: 'dalend', stable: 'stabiel' }[aet?.powerTrend?.trendDirection] || 'te weinig ritten in 8 weken voor een richting';
  document.getElementById('vgEfTrend').innerHTML = ps.length >= 3
    ? '<b>' + _vgNl(ps[ps.length - 1].rollingEI, 2) + '</b><span>W/bpm, 28-daags gemiddelde, ' + dir + '</span>' : '';

  // Vermogensprofiel: beste inspanning per duur van de laatste 12 maanden, watt en Coggan-niveau uit dezelfde rit
  const box = document.getElementById('vgProfile');
  const bests = Object.fromEntries((prof?.durations || []).map(d => [d.key, d.best]));
  const leeg = !prof ? 'niet geladen' : prof.weightDataFrom ? 'geen bruikbare meting in 12 maanden' : 'geen gewicht bekend';
  const rows = [['5s', '5 s'], ['1min', '1 min'], ['5min', '5 min'], ['20min', '20 min']].map(([k, l]) => {
    const pr = bests[k];
    const meta = pr ? 'niveau ' + _vgNl(pr.level, 1) + ' van 8 · rit ' + _plDate(pr.date.slice(0, 10)) : leeg;
    const inner = '<span class="vg-prof-d">' + l + '</span><div><div class="vg-lvl"><i style="width:' + (pr ? pr.level / 8 * 100 : 0) + '%"></i></div><small>' + meta + '</small></div>' +
      '<b>' + (pr ? pr.watts + ' W' : '–') + '<small>' + (pr ? _vgNl(pr.wattsPerKg, 1) + ' W/kg' : '') + '</small></b>';
    return pr?.activityId
      ? '<button type="button" class="vg-prof" onclick="navigateToActivity(\'' + _plEsc(pr.activityId) + '\')" title="' + _plEsc(pr.name || '') + '">' + inner + '</button>'
      : '<div class="vg-prof">' + inner + '</div>';
  }).join('');
  const rt = prof?.riderType;
  box.innerHTML = prof && prof.measuredCount === 0
    ? '<p class="pl-note">Geen ritten met vermogensmeter. Het profiel vergelijkt alleen gemeten vermogen.</p>'
    : rows + '<div class="pl-row" style="margin-top:4px"><span>Rennertype</span><b' + (rt?.description ? ' title="' + _plEsc(rt.description) + '"' : '') + '>' + _plEsc(rt?.type || 'nog onbekend') + '</b></div>' +
      '<p class="pl-note">Niveau 0 tot 8 volgens Coggan, op je beste W/kg. Bij 20 min telt 95% van je vermogen, als maat voor je FTP.</p>';

}

function _vgCoach() {
  if (!S.insightLoaded.trends) loadInsight('trends');
}

function _vgChartFtp(svg, ser) {
  const cut = _vgCut('ftp');
  const F = ser.ftp.filter(p => p.t >= cut), C = ser.cp.filter(p => p.t >= cut);
  // Zonder meting vult de server elke week de ingestelde terugval in: dat is geen verloop.
  if (F.length < 2 || !F.some(p => p.activityId)) return _vgEmpty(svg, 'Nog te weinig ritten voor een FTP-verloop.', 200);
  const narrow = svg.clientWidth < 520, H = narrow ? 200 : 280;
  const xr = [F[0].t, Math.max(F[F.length - 1].t, ...C.map(c => c.t))];
  const vals = [...F.map(p => p.ftp), ...C.filter(c => c.cp != null).map(c => c.cp)];
  const yr = _vgNice(Math.min(...vals) - 4, Math.max(...vals) + 4, 3);
  const f = _vgFrame(svg, H, xr, yr);
  let s = f.s;
  const g90 = Date.now() - 90 * VG_DAY;
  if (g90 > xr[0]) s += '<line x1="' + f.x(g90).toFixed(1) + '" x2="' + f.x(g90).toFixed(1) + '" y1="' + f.top + '" y2="' + (f.top + f.ch) + '" style="stroke:var(--text)" opacity=".18"/><text x="' + (f.x(g90) + 6).toFixed(1) + '" y="' + (f.top + 10) + '">90 d</text>';
  const P = F.map(p => [f.x(p.t), f.y(p.ftp)]);
  s += _vgArea(P, f.top + f.ch, '--accent');
  s += '<path d="' + _vgPath(C.map(c => [f.x(c.t), c.cp == null ? null : f.y(c.cp)])) + '" fill="none" style="stroke:var(--chart-speed)" stroke-width="1.6" stroke-dasharray="5 4"/>';
  s += '<path d="' + _vgPath(P) + '" fill="none" style="stroke:var(--accent)" stroke-width="2.2" stroke-linejoin="round"/>';
  C.forEach(c => { if (c.cp != null) s += _vgHit(f.x(c.t), f.y(c.cp), '--chart-speed', _plDate(c.date, true) + ': CP ' + Math.round(c.cp) + ' W' + (c.wPrime != null ? ' · W′ ' + _vgNl(c.wPrime / 1000, 1) + ' kJ' : '')); });
  F.forEach((p, i) => {
    s += _vgHit(P[i][0], P[i][1], '--accent', _plDate(p.date, true) + ': FTP ' + p.ftp + ' W' + (p.wkg != null ? ' · ' + _vgNl(p.wkg, 2) + ' W/kg' : '') + (p.activityName ? ' · bepalende rit: ' + p.activityName : ''),
      p.activityId ? "navigateToActivity('" + _plEsc(p.activityId) + "')" : null);
  });
  s += _vgEndDot(P[P.length - 1][0], P[P.length - 1][1], '--accent');
  s += _vgMonths(f, xr);
  const Cv = C.filter(c => c.cp != null);
  _vgFinish(svg, f, s, { points: F.map((p, i) => {
    const c = _vgAt(Cv, p.t, 7);
    return { x: P[i][0], title: _plDate(p.date, true), rows: [
      { label: 'FTP', value: p.ftp + ' W' + (p.wkg != null ? ' · ' + _vgNl(p.wkg, 2) + ' W/kg' : ''), color: '--accent', y: P[i][1] },
      c ? { label: 'Critical power', value: Math.round(c.cp) + ' W' + (c.wPrime != null ? ' · W′ ' + _vgNl(c.wPrime / 1000, 1) + ' kJ' : ''), color: '--chart-speed', y: f.y(c.cp) } : null,
    ], note: p.activityName ? 'Bepalende rit: ' + p.activityName : null };
  }) });
}

function _vgChartMmp(svg, d) {
  if (!d || !(d.recentCount || d.previousCount)) return _vgEmpty(svg, 'Nog geen vermogenscurve.', 180);
  const lo = 5, hi = 3600, H = 180;
  const take = arr => (arr || []).filter(p => p.watts && p.dur >= lo && p.dur <= hi);
  const R = take(d.recent), Pv = take(d.previous);
  const vals = [...R, ...Pv].map(p => p.watts);
  if (!vals.length) return _vgEmpty(svg, 'Nog geen vermogenscurve.', H);
  const yr = _vgNice(Math.min(...vals) * 0.9, Math.max(...vals), 3);
  const L = v => Math.log(v);
  const f = _vgFrame(svg, H, [L(lo), L(hi)], yr);
  const pts = arr => arr.map(p => [f.x(L(p.dur)), f.y(p.watts)]);
  let s = f.s + _vgArea(pts(R), f.top + f.ch, '--accent');
  s += '<path d="' + _vgPath(pts(Pv)) + '" fill="none" style="stroke:var(--subtle)" stroke-width="1.6"/>';
  s += '<path d="' + _vgPath(pts(R)) + '" fill="none" style="stroke:var(--accent)" stroke-width="2.2"/>';
  const near = (arr, dur) => arr.reduce((b, p) => (!b || Math.abs(L(p.dur) - L(dur)) < Math.abs(L(b.dur) - L(dur)) ? p : b), null);
  [5, 15, 30, 60, 120, 300, 600, 1200, 2400, 3600].forEach(dur => {
    const r = near(R, dur), p = near(Pv, dur);
    const main = r || p;
    if (!main || Math.abs(L(main.dur) - L(dur)) > 0.2) return;
    const t = formatDur(dur) + ': ' + (r ? r.watts + ' W' : '–') + ' (31–90 d: ' + (p ? p.watts + ' W' : '–') + ')' + (r?.name ? ' · ' + r.name + (r.date ? ', ' + _plDate(r.date.slice(0, 10)) : '') : '');
    s += _vgHit(f.x(L(main.dur)), f.y(main.watts), r ? '--accent' : '--subtle', t, r?.activityId ? "navigateToActivity('" + _plEsc(r.activityId) + "')" : null);
  });
  [[5, '5s'], [60, '1m'], [300, '5m'], [1200, '20m'], [3600, '60m']].forEach(([du, l]) => { s += '<text x="' + f.x(L(du)).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle">' + l + '</text>'; });
  const base = R.length ? R : Pv;
  _vgFinish(svg, f, s, { points: base.map(b => {
    const r = R.find(q => q.dur === b.dur), p = Pv.find(q => q.dur === b.dur);
    return { x: f.x(L(b.dur)), title: formatDur(b.dur), rows: [
      { label: 'Laatste 30 dagen', value: r ? r.watts + ' W' : '–', color: '--accent', y: r ? f.y(r.watts) : null },
      { label: '31 tot 90 dagen', value: p ? p.watts + ' W' : '–', color: '--subtle', y: p ? f.y(p.watts) : null },
    ], note: r?.name ? r.name + (r.date ? ', ' + _plDate(r.date.slice(0, 10)) : '') : null };
  }) });
}

function _vgChartEf(svg) {
  const ps = (S.fullState?.aerobicEfficiencyTrend?.powerSeries || []).map(p => ({ ...p, t: _vgMs(p.date) }));
  if (ps.length < 3) return _vgEmpty(svg, 'Minimaal 3 ritten van 45+ min met vermogen en hartslag nodig.', 120);
  const H = 120, xr = [ps[0].t, ps[ps.length - 1].t];
  const vals = ps.flatMap(p => [p.ei, p.rollingEI]);
  const yr = _vgNice(Math.min(...vals), Math.max(...vals), 2); yr.fmt = v => _vgNl(v, 1);
  const f = _vgFrame(svg, H, xr, yr);
  let s = f.s;
  ps.forEach(p => { s += '<circle cx="' + f.x(p.t).toFixed(1) + '" cy="' + f.y(p.ei).toFixed(1) + '" r="3" style="fill:var(--subtle)"><title>' + _plEsc(_plDate(p.date) + ': ' + _vgNl(p.ei, 2) + ' W/bpm' + (p.name ? ' · ' + p.name : '')) + '</title></circle>'; });
  s += '<path d="' + _vgPath(ps.map(p => [f.x(p.t), f.y(p.rollingEI)])) + '" fill="none" style="stroke:var(--accent)" stroke-width="2.2"/>';
  s += _vgMonths(f, xr);
  _vgFinish(svg, f, s, { points: ps.map(p => ({ x: f.x(p.t), title: _plDate(p.date, true), rows: [
    { label: 'Rit', value: _vgNl(p.ei, 2) + ' W/bpm', color: '--subtle', y: f.y(p.ei) },
    { label: '28-daags gemiddelde', value: _vgNl(p.rollingEI, 2) + ' W/bpm', color: '--accent', y: f.y(p.rollingEI) },
  ], note: p.name || null })) });
}

// ── Segment Hardlopen ──
// Engine levert de reeks (computeRunningEfficiencyTrend); hier alleen tekenen.
// Het 28-daags gemiddelde staat één keer, als legenda in de kop van de grafiek.
async function _vgHardlopen() {
  const rt = S.fullState?.runningEfficiencyTrend || null;
  const ps = (rt?.series || []).map(p => ({ ...p, t: _vgMs(p.date) }));
  VG.charts.runef = svg => _vgChartRunEf(svg, ps, rt);
  const term = (k, lbl, v) => window.PFTip ? PFTip.term(k, lbl, v) : lbl;
  const dir = { improving: 'stijgend', declining: 'dalend', stable: 'stabiel' }[rt?.trend?.trendDirection];
  const last = ps[ps.length - 1];
  document.getElementById('vgRunEfK').innerHTML = !last ? '' :
    _vgK('--accent', term('run_ef', 'Loop-EF', _vgNl(last.rollingEF, 2)), _vgNl(last.rollingEF, 2), 'm/min per slag, 28 d') +
    _vgK('', 'Richting 8 weken', dir || '–', dir ? rt.trend.n + ' lopen' : 'minder dan 5 lopen') +
    _vgK('', 'Duurlopen', rt.n, 'in 180 dagen');
  document.getElementById('vgRunEfNote').textContent = rt
    ? 'Telt weglopen van minstens 20 minuten met een gemiddelde hartslag onder ' + rt.hrCap + ' bpm (' +
      (rt.hrBasis === 'lthr' ? '90% van je loop-LTHR' : '83% van je max hartslag; stel je loop-LTHR in voor een scherpere grens') +
      ') en hoogstens 15 m klim per km. Zonder hellingcorrectie, dus heuvels drukken de EF.'
    : '';
  _vgDraw('runef');
}

function _vgChartRunEf(svg, ps, rt) {
  if (ps.length < 3) return _vgEmpty(svg, rt?.n ? 'Nog ' + (3 - rt.n) + ' rustige duurloop' + (3 - rt.n > 1 ? 'en' : '') + ' nodig voor een trend.' : 'Minimaal 3 rustige duurlopen van 20+ min met hartslag nodig.', 160);
  const narrow = svg.clientWidth < 520, H = narrow ? 200 : 260;
  const xr = [ps[0].t, ps[ps.length - 1].t];
  const vals = ps.flatMap(p => [p.ef, p.rollingEF]);
  const yr = _vgNice(Math.min(...vals), Math.max(...vals), 3); yr.fmt = v => _vgNl(v, 2);
  const f = _vgFrame(svg, H, xr, yr, { left: 40 });
  let s = f.s;
  const fmtPace = sec => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') + ' /km';
  ps.forEach(p => {
    const X = f.x(p.t), Y = f.y(p.ef);
    s += '<circle cx="' + X.toFixed(1) + '" cy="' + Y.toFixed(1) + '" r="3.2" style="fill:var(--subtle)" pointer-events="none"/>';
    s += _vgHit(X, Y, '--subtle', _plDate(p.date) + ': ' + _vgNl(p.ef, 2) + (p.name ? ' · ' + p.name : ''), p.id ? "navigateToActivity('" + _plEsc(p.id) + "')" : null);
  });
  const P = ps.map(p => [f.x(p.t), f.y(p.rollingEF)]);
  s += _vgArea(P, f.top + f.ch, '--accent');
  s += '<path d="' + _vgPath(P) + '" fill="none" style="stroke:var(--accent)" stroke-width="2.2" stroke-linejoin="round"/>';
  s += _vgEndDot(P[P.length - 1][0], P[P.length - 1][1], '--accent');
  s += _vgMonths(f, xr);
  _vgFinish(svg, f, s, { points: ps.map((p, i) => ({ x: P[i][0], title: _plDate(p.date, true), rows: [
    { label: 'Loop', value: _vgNl(p.ef, 2), color: '--subtle', y: f.y(p.ef) },
    { label: '28-daags gemiddelde', value: _vgNl(p.rollingEF, 2), color: '--accent', y: P[i][1] },
  ], note: [p.name, p.durationMin + ' min', fmtPace(p.paceSecKm), p.avgHR + ' bpm'].filter(Boolean).join(' · ') })) });
}

// ── Segment Kracht ──
async function _vgKracht() {
  let d;
  try { d = await _vgGet('str', '/api/charts/strength-trends'); } catch (e) {
    document.getElementById('vgLifts').innerHTML = '<p class="pl-note">Krachttrends laden mislukt: ' + _plEsc(e.message) + '</p>';
    return;
  }
  const lifts = (d.e1rmSeries || []).filter(l => l.enough);
  if (!VG.liftVis) {
    const comp = lifts.map((l, i) => (l.compound ? i : -1)).filter(i => i >= 0);
    VG.liftVis = new Set((comp.length ? comp.slice(0, 6) : lifts.map((_, i) => i).slice(0, 4)).map(i => lifts[i].exercise));
  }
  VG.charts.e1rm = svg => _vgChartE1rm(svg, lifts);
  VG.charts.tonnage = svg => _vgStacked(svg, (d.muscleSeries || []).map(w => {
    const parts = VG_MUSCLE.map(([k, l, c]) => [w[k] || 0, c, l]);
    const tot = parts.reduce((a, p) => a + p[0], 0);
    return { t: _vgMs(w.week), parts, title: 'Week van ' + _plDate(w.week) + ': ' + _vgThousands(tot) + ' kg' + parts.filter(p => p[0]).map(p => ' · ' + p[2] + ' ' + _vgThousands(p[0])).join(''),
      tipTitle: 'Week van ' + _plDate(w.week, true), tipTotal: _vgThousands(tot) + ' kg' };
  }), 200, v => _vgThousands(v) + ' kg');
  document.getElementById('vgTonLegend').innerHTML = VG_MUSCLE.map(([, l, c]) => '<span><i style="background:var(' + c + ')"></i>' + l + '</span>').join('');
  const near = (d.e1rmSeries || []).filter(l => !l.enough && l.sessions.length);
  document.getElementById('vgE1rmNote').textContent = near.length
    ? 'Nog te weinig sessies (minimaal ' + (d.minSessions || 3) + ') voor ' + near.map(l => l.exercise + ' (' + l.sessions.length + ')').join(', ') + '.' : '';
  _vgLiftList(lifts);
  _vgPlateaus(d.exerciseGroups || {});
  ['e1rm', 'tonnage'].forEach(_vgDraw);
}

// Krachtplateaus uit de engine (detectPlateau), gegroepeerd op dezelfde
// spiergroepen als de tonnagegrafiek (computeStrengthTrends.exerciseGroups).
function _vgPlateaus(groups) {
  const pl = (S.fullState?.plateaus || []).filter(p => p.domain === 'strength');
  document.getElementById('vgPlateauTile').classList.toggle('hidden', !pl.length);
  if (!pl.length) return;
  document.getElementById('vgPlateauSub').textContent = pl.length + (pl.length === 1 ? ' oefening' : ' oefeningen') + ', e1RM gelijk over 3 maanden';
  document.getElementById('vgPlateaus').innerHTML = VG_MUSCLE.map(([k, l, c]) => {
    const rows = pl.filter(p => (groups[p.exercise] || 'other') === k);
    if (!rows.length) return '';
    return '<div class="vg-plg"><div class="vg-plg-h"><i style="background:var(' + c + ')"></i>' + l + '<span>' + rows.length + '</span></div>' +
      rows.map(p => { const kg = (p.detail || '').match(/rond ([\d.,]+)\s*kg/);
        return '<div class="pl-row"><span>' + _plEsc(p.exercise) + '</span><b>' + (kg ? 'rond ' + _vgNl(kg[1]) + ' kg' : '') + '</b></div>'; }).join('') + '</div>';
  }).join('');
}

function _vgLiftList(lifts) {
  const box = document.getElementById('vgLifts');
  if (!lifts.length) { box.innerHTML = '<p class="pl-note">Nog geen oefening met genoeg sessies in de laatste 26 weken.</p>'; return; }
  box.innerHTML = lifts.map((l, i) => {
    const ss = l.sessions, last = ss[ss.length - 1], first = ss[0];
    const on = VG.liftVis.has(l.exercise);
    return '<button type="button" class="vg-lift" aria-pressed="' + on + '" onclick="vgToggleLift(' + i + ')"><i style="background:var(' + VG_LIFT_COLS[i % VG_LIFT_COLS.length] + ')"></i>' +
      '<span>' + _plEsc(l.exercise) + '<small>' + ss.length + ' sessies · ' + _vgSigned(Math.round(last.e1rm - first.e1rm)) + ' kg sinds ' + _plDate(first.date) + '</small></span>' +
      '<b>' + _vgNl(Math.round(last.e1rm)) + '<small>kg</small></b></button>';
  }).join('');
  VG._lifts = lifts;
}
function vgToggleLift(i) {
  const l = VG._lifts?.[i];
  if (!l) return;
  if (VG.liftVis.has(l.exercise)) VG.liftVis.delete(l.exercise); else VG.liftVis.add(l.exercise);
  _vgLiftList(VG._lifts);
  _vgDraw('e1rm');
}

function _vgChartE1rm(svg, lifts) {
  const vis = lifts.map((l, i) => ({ l, i })).filter(o => VG.liftVis.has(o.l.exercise));
  if (!lifts.length) return _vgEmpty(svg, 'Nog te weinig krachtsessies voor een e1RM-trend.', 200);
  if (!vis.length) return _vgEmpty(svg, 'Kies rechts een of meer liften.', 200);
  const narrow = svg.clientWidth < 520, H = narrow ? 200 : 260;
  const all = vis.flatMap(o => o.l.sessions.map(s => ({ t: _vgMs(s.date), v: s.e1rm })));
  const xr = [Math.min(...all.map(p => p.t)), Math.max(...all.map(p => p.t))];
  const yr = _vgNice(Math.min(...all.map(p => p.v)) * 0.95, Math.max(...all.map(p => p.v)) * 1.02, 3);
  const f = _vgFrame(svg, H, xr, yr);
  let s = f.s;
  vis.forEach(({ l, i }) => {
    const col = VG_LIFT_COLS[i % VG_LIFT_COLS.length];
    const P = l.sessions.map(se => [f.x(_vgMs(se.date)), f.y(se.e1rm)]);
    s += '<path d="' + _vgPath(P) + '" fill="none" style="stroke:var(' + col + ')" stroke-width="2" stroke-linejoin="round"/>';
    l.sessions.forEach((se, k) => { s += _vgHit(P[k][0], P[k][1], col, l.exercise + ' · ' + _plDate(se.date) + ': ' + _vgNl(Math.round(se.e1rm)) + ' kg'); });
    s += _vgEndDot(P[P.length - 1][0], P[P.length - 1][1], col);
  });
  s += _vgMonths(f, xr);
  const dates = [...new Set(vis.flatMap(o => o.l.sessions.map(se => se.date)))].sort();
  _vgFinish(svg, f, s, { points: dates.map(dt => ({ x: f.x(_vgMs(dt)), title: _plDate(dt, true),
    rows: vis.map(({ l, i }) => { const se = l.sessions.find(q => q.date === dt);
      return se ? { label: l.exercise, value: _vgNl(Math.round(se.e1rm)) + ' kg', color: VG_LIFT_COLS[i % VG_LIFT_COLS.length], y: f.y(se.e1rm) } : null; }),
    note: 'Geschatte 1RM' })) });
}

// ── Segment Belasting ──
async function _vgBelasting() {
  const fs = S.fullState || {};
  const em = fs.enduranceMetrics || {};
  const al = S.data?.settings?.alerts || {};
  const grens = v => ' <span class="vg-grens">grens ' + _vgNl(v, 1) + '</span>';
  document.getElementById('vgWeekLoad').innerHTML = em.monotony == null ? '<p class="pl-note">Nog geen belastingsdata.</p>' :
    '<div class="pl-row"><span>Monotony</span><b>' + _vgNl(em.monotony, 1) + grens(al.monotonyWarn ?? 2.0) + '</b></div>' +
    '<div class="pl-row"><span>Strain</span><b>' + _vgThousands(em.strain || 0) + '</b></div>';

  // Trainingsmodel per week (engine weeklyZoneBreakdown, zelfde classificatie als Week)
  const zb = (fs.zoneBreakdown || []).slice(-6);
  const dow = (new Date().getDay() + 6) % 7, mon = new Date(); mon.setDate(mon.getDate() - dow);
  const curWk = mon.toISOString().split('T')[0];
  document.getElementById('vgModels').innerHTML = zb.length ? zb.map(w =>
    '<div class="' + (w.week === curWk ? 'is-now' : '') + '" title="' + _plEsc(w.model) + ' · ' + w.lowPct + '/' + w.midPct + '/' + w.highPct + '%"><b>' + (VG_MODEL[w.model] || 'Gem') + '</b>' + _plDate(w.week) + '</div>').join('')
    : '<p class="pl-note">Nog geen fiets- of loopweken.</p>';
  const cz = fs.currentZoneModel;
  document.getElementById('vgModelMix').innerHTML = cz ? '<div class="pl-row" style="margin-top:10px"><span>Laag · midden · hoog' + (cz.week === curWk ? '' : ', week van ' + _plDate(cz.week)) +
    '</span><b>' + cz.lowPct + ' · ' + cz.midPct + ' · ' + cz.highPct + ' %</b></div>' : '';

  const [ser, cd, hs] = await Promise.all([
    _vgSeries(),
    _vgGet('cd', '/api/charts/data?days=9999').catch(() => null),
    S.histSummary ? Promise.resolve(S.histSummary) : _vgGet('hs', '/api/strava/history-summary').catch(() => null),
  ]);
  VG.charts.pmc = svg => _vgChartPmc(svg, ser.load);
  VG.charts.volweek = svg => _vgStacked(svg, (cd?.weeklyVolume || []).slice(-26).map(w => {
    const parts = VG_DISC.map(([, k, l, c]) => [w[k] || 0, c, l]);
    return { t: _vgMs(w.week), parts, title: 'Week van ' + _plDate(w.week) + ': ' + _vgNl(w.hours, 1) + ' u, ' + w.sessions + ' sessies' + parts.filter(p => p[0]).map(p => ' · ' + p[2] + ' ' + _vgNl(p[0], 1) + ' u').join(''),
      tipTitle: 'Week van ' + _plDate(w.week, true), tipTotal: _vgNl(w.hours, 1) + ' u', tipNote: w.sessions + (w.sessions === 1 ? ' sessie' : ' sessies') };
  }), 200, v => _vgNl(v, 1) + ' u');
  _vgVolMonth(hs);
  vgSetVolView(VG.vol);
  _vgDraw('pmc');
}

function vgSetVolView(v) {
  VG.vol = v;
  document.querySelectorAll('#vgVolView .vg-seg').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  document.getElementById('vgVolMonth').classList.toggle('hidden', v !== 'maand');
  document.querySelector('#tab-voortgang [data-vg="volweek"]').classList.toggle('hidden', v !== 'week');
  _vgDraw('volweek');
}

function _vgVolMonth(hs) {
  const box = document.getElementById('vgVolMonth');
  const ms = (hs?.summary?.maandelijks || []).slice(-6).reverse();
  if (!ms.length) { box.innerHTML = '<p class="pl-note">Nog geen activiteiten.</p>'; return; }
  const now = new Date(), curKey = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  box.innerHTML = '<table class="vg-mtab"><thead><tr><th>Maand</th><th>Sessies</th><th>Uren</th><th>Km</th><th class="vg-mtab-bar">Verdeling</th></tr></thead><tbody>' +
    ms.map(m => {
      const [y, mo] = m.month.split('-').map(Number);
      const d = m.uur_per_discipline || {};
      const tot = VG_DISC.reduce((a, [k]) => a + (d[k] || 0), 0);
      const bar = tot > 0 ? VG_DISC.filter(([k]) => d[k] > 0).map(([k, , l, c]) => '<i style="flex:' + (d[k] / tot) + ';background:var(' + c + ')" title="' + l + ' ' + _vgNl(d[k], 1) + ' u"></i>').join('') : '';
      return '<tr><td>' + PL_MON[mo - 1] + (y !== now.getFullYear() ? ' ' + String(y).slice(2) : '') +
        (m.month === curKey ? ' <span class="pf-chip pf-chip--sm">t/m ' + now.getDate() + '</span>' : '') + '</td><td>' + m.activiteiten + '</td><td>' + _vgNl(m.totaal_uur, 1) +
        '</td><td>' + _vgThousands(m.totaal_km) + '</td><td class="vg-mtab-bar"><div class="vg-mbar">' + bar + '</div></td></tr>';
    }).join('') + '</tbody></table>';
}

function _vgChartPmc(svg, load) {
  const cut = _vgCut('pmc');
  const L = load.filter(p => p.t >= cut);
  if (L.length < 2) return _vgEmpty(svg, 'Nog geen belastingsdata.', 200);
  // Prognose (engine.projectCtl) als stippellijn na de laatste echte dag.
  const pr = S.fullState?.ctlProjection;
  const lastT = L[L.length - 1].t;
  const P = (pr?.daily || []).map(p => ({ ...p, t: _vgMs(p.date) })).filter(p => p.t > lastT);
  const narrow = svg.clientWidth < 520, H = narrow ? 200 : 280;
  const xr = [L[0].t, P.length ? P[P.length - 1].t : lastT];
  const vals = L.concat(P).flatMap(p => [p.ctl, p.atl]);
  const yr = _vgNice(0, Math.max(...vals), 3);
  const f = _vgFrame(svg, H, xr, yr);
  const C = L.map(p => [f.x(p.t), f.y(p.ctl)]), A = L.map(p => [f.x(p.t), f.y(p.atl)]);
  let s = f.s + _vgArea(C, f.top + f.ch, '--accent');
  s += '<path d="' + _vgPath(A) + '" fill="none" style="stroke:var(--chart-hr)" stroke-width="1.3" opacity=".75"/>';
  s += '<path d="' + _vgPath(C) + '" fill="none" style="stroke:var(--accent)" stroke-width="2.2"/>';
  const PC = P.map(p => [f.x(p.t), f.y(p.ctl)]), PA = P.map(p => [f.x(p.t), f.y(p.atl)]);
  if (P.length) {
    const join = (arr, last) => [last].concat(arr);
    s += '<path d="' + _vgPath(join(PA, A[A.length - 1])) + '" fill="none" style="stroke:var(--chart-hr)" stroke-width="1.2" stroke-dasharray="2 4" opacity=".55"/>';
    s += '<path d="' + _vgPath(join(PC, C[C.length - 1])) + '" fill="none" style="stroke:var(--accent)" stroke-width="2" stroke-dasharray="4 4" opacity=".6"/>';
    const tx = f.x(lastT).toFixed(1);
    s += '<line x1="' + tx + '" x2="' + tx + '" y1="' + f.top + '" y2="' + (f.top + f.ch) + '" style="stroke:var(--divider)"/>';
    if (pr.eventDate) {
      const ex = f.x(_vgMs(pr.eventDate));
      s += '<line x1="' + ex.toFixed(1) + '" x2="' + ex.toFixed(1) + '" y1="' + f.top + '" y2="' + (f.top + f.ch) + '" style="stroke:var(--accent)" stroke-dasharray="2 3" opacity=".7"/>' +
        '<text x="' + (ex - 4).toFixed(1) + '" y="' + (f.top + 10) + '" text-anchor="end" style="fill:var(--accent)">' + _plEsc(pr.eventName || 'A-doel') + '</text>';
    }
  }
  const step = Math.max(1, Math.round(L.length / (narrow ? 40 : 80)));
  L.forEach((p, i) => {
    if (i % step && i !== L.length - 1) return;
    s += _vgHit(C[i][0], C[i][1], '--accent', _plDate(p.date, true) + ': CTL ' + _vgNl(p.ctl, 1) + ' · ATL ' + _vgNl(p.atl, 1) + ' · TSB ' + _vgNl(p.tsb, 1));
  });
  s += _vgEndDot(C[C.length - 1][0], C[C.length - 1][1], '--accent');
  s += _vgMonths(f, xr);
  const pts = L.map((p, i) => ({ x: C[i][0], title: _plDate(p.date, true), rows: [
    { label: 'Fitheid (CTL)', value: _vgNl(p.ctl, 1), color: '--accent', y: C[i][1] },
    { label: 'Vermoeidheid (ATL)', value: _vgNl(p.atl, 1), color: '--chart-hr', y: A[i][1] },
    { label: 'Vorm (TSB)', value: _vgNl(p.tsb, 1) },
  ] }));
  P.forEach((p, i) => pts.push({ x: PC[i][0], title: _plDate(p.date, true) + ' · prognose', rows: [
    { label: 'Fitheid (CTL)', value: _vgNl(p.ctl, 1), color: '--accent', y: PC[i][1] },
    { label: 'Vermoeidheid (ATL)', value: _vgNl(p.atl, 1), color: '--chart-hr', y: PA[i][1] },
    { label: 'Vorm (TSB)', value: _vgNl(p.tsb, 1) },
  ], note: p.source === 'plan' ? 'Uit je weekschema' : 'Uit het weekdoel van de macrocyclus' }));
  _vgFinish(svg, f, s, { points: pts });
}

// ── Segment Lichaam ──
async function _vgLichaam() {
  const [cd, sl] = await Promise.all([
    _vgGet('cd', '/api/charts/data?days=9999').catch(() => null),
    _vgGet('sleep', '/api/charts/sleep-trend?days=90').catch(() => null),
  ]);
  const ws = (cd?.weightSeries || []).map(p => ({ ...p, t: _vgMs(p.date) }));
  const ss = (sl?.series || []).map(p => ({ ...p, t: _vgMs(p.date) }));
  VG.charts.wt = svg => _vgChartWeight(svg, ws);
  VG.charts.sleep = svg => _vgChartSleep(svg, ss);

  // Stand als legenda in de kop van elke grafiek (G8), geen aparte rail.
  const kg = S.fullState?.currentWeight ?? ws[ws.length - 1]?.kg ?? null;
  const last = ws[ws.length - 1];
  const r30 = _vgAt(ws, Date.now() - 30 * VG_DAY, 14);
  document.getElementById('vgWtK').innerHTML = kg == null ? '<span class="vd-k">Nog geen weging</span>' :
    _vgK('--accent', 'Nu', _vgNl(kg, 1), 'kg') +
    _vgK('', 'In 30 dagen', r30 ? _vgSigned(+(kg - r30.kg).toFixed(1), 1) : '–', r30 ? 'kg' : 'te weinig wegingen') +
    (last ? _vgK('', 'Laatste weging', _plDate(last.date, true), '') : '');

  const avg = days => {
    const c = Date.now() - days * VG_DAY;
    const h = ss.filter(p => p.t >= c && p.hours != null).map(p => p.hours);
    return h.length ? { v: h.reduce((a, b) => a + b, 0) / h.length, n: h.length } : null;
  };
  const a7 = avg(7), a30 = avg(30);
  const fmtH = h => { const u = Math.floor(h), m = Math.round((h - u) * 60); return m === 60 ? (u + 1) + ' u' : u + ' u ' + String(m).padStart(2, '0'); };
  document.getElementById('vgSleepK').innerHTML = !ss.length ? '<span class="vd-k">Nog geen slaap gelogd</span>' :
    _vgK('', '7 nachten', a7 ? fmtH(a7.v) : '–', 'gemiddeld') +
    _vgK('', '30 nachten', a30 ? fmtH(a30.v) : '–', 'gemiddeld') +
    _vgK('', 'Gelogd', a30 ? a30.n : 0, 'van 30 nachten');
  ['wt', 'sleep'].forEach(_vgDraw);
}

function _vgChartWeight(svg, ws) {
  const cut = _vgCut('wt');
  const W = ws.filter(p => p.t >= cut);
  if (W.length < 2) return _vgEmpty(svg, 'Nog te weinig wegingen in deze periode.', 200);
  const narrow = svg.clientWidth < 520, H = narrow ? 200 : 260;
  const xr = [W[0].t, W[W.length - 1].t];
  const yr = _vgNice(Math.min(...W.map(p => p.kg)) - 0.3, Math.max(...W.map(p => p.kg)) + 0.3, 3); yr.fmt = v => _vgNl(v);
  const f = _vgFrame(svg, H, xr, yr);
  const P = W.map(p => [f.x(p.t), f.y(p.kg)]);
  let s = f.s + _vgArea(P, f.top + f.ch, '--accent');
  s += '<path d="' + _vgPath(P) + '" fill="none" style="stroke:var(--accent)" stroke-width="2.2" stroke-linejoin="round"/>';
  const step = Math.max(1, Math.round(W.length / 120));
  W.forEach((p, i) => { if (i % step === 0 || i === W.length - 1) s += _vgHit(P[i][0], P[i][1], '--accent', _plDate(p.date, true) + ': ' + _vgNl(p.kg, 1) + ' kg'); });
  s += _vgEndDot(P[P.length - 1][0], P[P.length - 1][1], '--accent');
  s += _vgMonths(f, xr);
  _vgFinish(svg, f, s, { points: W.map((p, i) => ({ x: P[i][0], title: _plDate(p.date, true),
    rows: [{ label: 'Gewicht', value: _vgNl(p.kg, 1) + ' kg', color: '--accent', y: P[i][1] }] })) });
}

function _vgChartSleep(svg, ss) {
  if (!ss.length) return _vgEmpty(svg, 'Nog geen slaap gelogd.', 160);
  const H = 180, end = Date.now(), start = end - 89 * VG_DAY;
  const yr = _vgNice(0, Math.max(10, ...ss.map(p => p.hours || 0)), 2);
  const f = _vgFrame(svg, H, [start - VG_DAY / 2, end + VG_DAY / 2], yr);
  const slot = f.cw / 90, bw = Math.max(2, slot * 0.6);
  let s = '<rect x="' + f.left + '" y="' + f.y(9).toFixed(1) + '" width="' + f.cw.toFixed(1) + '" height="' + (f.y(7) - f.y(9)).toFixed(1) + '" style="fill:var(--ok-soft)"/>' + f.s;
  ss.forEach(p => {
    if (p.hours == null || p.t < start - VG_DAY) return;
    const x0 = f.x(p.t) - bw / 2;
    s += '<path d="' + _vgBar(x0, bw, f.y(p.hours), f.y(0), 2) + '" style="fill:var(--accent)" opacity=".28"><title>' + _plEsc(_plDate(p.date) + ': ' + _vgNl(p.hours, 1) + ' u') + '</title></path>';
  });
  const avg7 = ss.map(p => {
    const w = ss.filter(q => q.t <= p.t && q.t > p.t - 7 * VG_DAY && q.hours != null).map(q => q.hours);
    return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null;
  });
  const roll = ss.map((p, i) => [f.x(p.t), avg7[i] != null ? f.y(avg7[i]) : null]);
  s += '<path d="' + _vgPath(roll) + '" fill="none" style="stroke:var(--accent)" stroke-width="2.2"/>';
  s += _vgMonths(f, [start, end]);
  const pts = [];
  ss.forEach((p, i) => {
    if (p.t < start - VG_DAY) return;
    pts.push({ x: f.x(p.t), title: _plDate(p.date, true), rows: [
      { label: 'Slaap', value: p.hours != null ? _vgNl(p.hours, 1) + ' u' : 'niet gelogd', color: p.hours != null ? '--accent' : null },
      roll[i][1] != null ? { label: 'Gemiddelde 7 nachten', value: _vgNl(avg7[i], 1) + ' u', color: '--accent', y: roll[i][1] } : null,
    ] });
  });
  _vgFinish(svg, f, s, { slot, points: pts });
}

async function runMmpBatch() {
  const btn = document.getElementById('btnMmpBatch');
  const status = document.getElementById('mmpBatchStatus');
  btn.disabled = true; btn.textContent = 'Bezig...';
  status.textContent = '';
  let totalProcessed = 0;
  const MAX_ROUNDS = 100;
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const result = await api('/api/strava/mmp-batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ limit: 25 }) });
      totalProcessed += result.processed;
      status.textContent = `Verwerkt: ${totalProcessed}, resterend: ${result.remaining}`;
      if (result.rateLimited) {
        status.textContent = `Rate limit bereikt na ${totalProcessed} verwerkt. Klik opnieuw over enkele minuten om verder te gaan (reeds opgeslagen).`;
        break;
      }
      if (result.remaining <= 0) break;
    }
    if (totalProcessed > 0) { delete VG.data.mmp; await _vgFiets(); }
    if (status.textContent === '' || status.textContent.startsWith('Verwerkt') && !status.textContent.includes('Rate limit')) {
      const msg = totalProcessed > 0 ? `Klaar — ${totalProcessed} MMP-curven berekend.` : 'Alles al berekend.';
      status.textContent = msg;
    }
  } catch(e) {
    status.textContent = 'Fout: ' + e.message;
  } finally {
    btn.disabled = false; btn.textContent = 'MMP berekenen';
  }
}

// ── Activity detail modal ─────────────────────────────────────────────────────

const ADM_ZONE_COLORS = ['#93C5FD','#3B82F6','#F59E0B','#EF4444','#7C3AED'];

function _zoneIdx(z) {
  if (typeof z === 'number') return Math.max(0, Math.min(4, z - 1));
  const n = parseInt(String(z).replace(/[^\d]/g, ''));
  return isNaN(n) ? 0 : Math.max(0, Math.min(4, n - 1));
}

function admSvgLine(pts, xS, yS, color, width) {
  if (!pts || pts.length < 2) return '';
  return '<polyline points="' + pts.map(p => xS(p[0]) + ',' + yS(p[1])).join(' ') +
    '" fill="none" stroke="' + color + '" stroke-width="' + width + '" ' +
    'stroke-linejoin="round"/>';
}

function admDrawHistogram(svgId, data, color, labelKey, valueKey, unitLabel) {
  const svg = document.getElementById(svgId);
  if (!svg || !data || !data.length) return;
  const W = svg.getBoundingClientRect().width || 300;
  const H = 100;
  const pad = { top: 8, right: 8, bottom: 20, left: 36 };
  const maxVal = Math.max(...data.map(d => d[valueKey]));
  const barW = Math.max(1, (W - pad.left - pad.right) / data.length - 1);
  const yS = v => H - pad.bottom - (v / (maxVal || 1)) * (H - pad.top - pad.bottom);

  let html = '';
  data.forEach((d, i) => {
    const x = pad.left + i * (barW + 1);
    const y = yS(d[valueKey]);
    const h = H - pad.bottom - y;
    html += '<rect x="' + x + '" y="' + y + '" width="' + barW +
            '" height="' + h + '" fill="' + color + '" opacity="0.8"/>';
  });

  const step = Math.max(1, Math.ceil(data.length / 6));
  data.forEach((d, i) => {
    if (i % step !== 0) return;
    const x = pad.left + i * (barW + 1) + barW / 2;
    html += '<text x="' + x + '" y="' + (H - 5) +
            '" fill="#4A5568" font-size="8" text-anchor="middle">' +
            d[labelKey] + '</text>';
  });

  html += '<text x="' + (pad.left - 4) + '" y="' + (H - pad.bottom) +
          '" fill="#4A5568" font-size="8" text-anchor="end">' +
          Math.round(maxVal*10)/10 + 'm</text>';

  svg.innerHTML = html;

  svg.querySelectorAll('rect').forEach((rect, i) => {
    if (i >= data.length) return;
    const dp = data[i];
    rect.style.cursor = 'pointer';
    rect.addEventListener('mouseenter', e => {
      const tip = document.getElementById('adm-tooltip');
      if (!tip) return;
      tip.innerHTML = '<div class="adm-tooltip-row"><span class="adm-tooltip-dot" style="background:' +
        color + '"></span>' + dp[labelKey] + unitLabel + ': <strong>' +
        Math.round(dp[valueKey]*10)/10 + ' min</strong></div>';
      tip.style.display = 'block';
      tip.style.left = (e.clientX + 14) + 'px';
      tip.style.top = (e.clientY - 40) + 'px';
    });
    rect.addEventListener('mousemove', e => {
      const tip = document.getElementById('adm-tooltip');
      if (tip) { tip.style.left = (e.clientX + 14) + 'px'; tip.style.top = (e.clientY - 40) + 'px'; }
    });
    rect.addEventListener('mouseleave', () => {
      const tip = document.getElementById('adm-tooltip');
      if (tip) tip.style.display = 'none';
    });
  });
}

const ADM_SERIES = [
  { key:'power',    label:'Vermogen', color:'#3B82F6', dataKey:'powerTimeline',    valueKey:'w',   unit:'W',    axisPosition:'left',  yDomain: (data, ftp) => [0, Math.max(...data.map(p=>p.w), (ftp||0)*1.1)] },
  { key:'hr',       label:'Hartslag', color:'#EF4444', dataKey:'hrTimeline',       valueKey:'hr',  unit:'bpm',  axisPosition:'right', yDomain: (data) => [Math.min(...data.map(p=>p.hr))-5, Math.max(...data.map(p=>p.hr))+5] },
  { key:'speed',    label:'Snelheid', color:'#10B981', dataKey:'velocityTimeline', valueKey:'v',   unit:'km/u', axisPosition:'right', yDomain: (data) => [0, Math.max(...data.map(p=>p.v))*1.1] },
  { key:'cadence',  label:'Cadans',   color:'#F59E0B', dataKey:'cadenceTimeline',  valueKey:'c',   unit:'rpm',  axisPosition:'right', yDomain: (data) => [Math.min(...data.map(p=>p.c))-5, Math.max(...data.map(p=>p.c))+5] },
  { key:'gradient',     label:'Helling',  color:'#8B5CF6', dataKey:'gradientTimeline',     valueKey:'g', unit:'%',   axisPosition:'right', yDomain: (data) => [Math.min(...data.map(p=>p.g))-1, Math.max(...data.map(p=>p.g))+1] },
  { key:'rollingpower', label:'Gem. 30s', color:'#FBBF24', dataKey:'rollingPowerTimeline', valueKey:'w', unit:'W',   axisPosition:'left',  yDomain: (data, ftp) => [0, Math.max(...data.map(p=>p.w), (ftp||0)*1.1)] },
];

function admSwitchTab() { /* no-op: activity page uses grid layout instead of tabs */ }

let admSeriesVisible = {};
let admZoomState = { active: false, tStart: null, tEnd: null };
let admLeafletMap = null;
let admRouteLayer = null;
let admSegmentLayer = null;
let admCursorMarker = null;

function nearestGpsPoint(gpsTrack, tCurrent) {
  if (!gpsTrack?.length) return null;
  let best = gpsTrack[0], bestDiff = Math.abs(gpsTrack[0].t - tCurrent);
  for (const p of gpsTrack) {
    const diff = Math.abs(p.t - tCurrent);
    if (diff < bestDiff) { best = p; bestDiff = diff; }
    if (p.t > tCurrent + 10) break;
  }
  return best;
}

function renderSample(pts, maxPts) {
  if (!pts || pts.length <= maxPts) return pts || [];
  const step = Math.ceil(pts.length / maxPts);
  return pts.filter((_, i) => i % step === 0);
}

function admRenderMainChart(d, FTP) {
  const svg = document.getElementById('adm-main-svg');
  if (!svg) return;

  const W = svg.getBoundingClientRect().width || 600;
  const H = 200;
  const pad = { top: 14, right: 55, bottom: 26, left: 48 };
  const drawW = W - pad.left - pad.right;
  const drawH = H - pad.top - pad.bottom;

  // Bepaal tijdsbereik op basis van zoom
  const activeList = ADM_SERIES.filter(s => admSeriesVisible[s.key] && d[s.dataKey]?.length > 1);
  const altData = d.altitudeTimeline;

  // Bepaal maxT uit alle beschikbare data
  const allT = [];
  ADM_SERIES.forEach(s => { if (d[s.dataKey]?.length) allT.push(d[s.dataKey][d[s.dataKey].length-1].t); });
  if (altData?.length) allT.push(altData[altData.length-1].t);
  const fullMaxT = allT.length ? Math.max(...allT) : 1;

  const tMin = admZoomState.active ? admZoomState.tStart : 0;
  const tMax = admZoomState.active ? admZoomState.tEnd : fullMaxT;
  const tRange = tMax - tMin || 1;

  const xS = t => pad.left + ((t - tMin) / tRange) * drawW;

  // Filter helper: clip data to current time window
  function clip(pts) {
    if (!pts?.length) return [];
    return pts.filter(p => p.t >= tMin - 1 && p.t <= tMax + 1);
  }

  let svgHtml = '';

  // Hoogte als gevulde achtergrond (altijd, niet togglebaar)
  const altClipped = clip(altData);
  const altRender = renderSample(altClipped, Math.max(drawW, 300));
  if (altClipped.length > 1) {
    const altH = Math.round(drawH * 0.3);
    const minAlt = Math.min(...altClipped.map(p => p.alt));
    const maxAlt = Math.max(...altClipped.map(p => p.alt));
    const altRange = maxAlt - minAlt || 1;
    const altYfn = v => H - pad.bottom - (v - minAlt) / altRange * altH;
    const altBase = H - pad.bottom;
    const pts = altRender.map(p => xS(p.t) + ',' + altYfn(p.alt));
    pts.unshift(xS(altRender[0].t) + ',' + altBase);
    pts.push(xS(altRender[altRender.length-1].t) + ',' + altBase);
    svgHtml += '<polygon points="' + pts.join(' ') + '" fill="#6B7280" opacity="0.2"/>';
  }

  // Power zone-bands als achtergrond (context)
  const powerData = clip(d.powerTimeline);
  if (FTP && powerData.length > 1) {
    const maxP = Math.max(...powerData.map(p => p.w), FTP * 1.1) || 1;
    const powYfn = w => pad.top + (1 - w / maxP) * drawH;
    [[0,0.55],[0.55,0.75],[0.75,0.90],[0.90,1.05],[1.05,1.5]].forEach(([lo,hi], i) => {
      const y1 = powYfn(Math.min(hi * FTP, maxP));
      const y2 = powYfn(lo * FTP);
      svgHtml += '<rect x="' + pad.left + '" y="' + y1 + '" width="' + drawW +
        '" height="' + (y2-y1) + '" fill="' + ADM_ZONE_COLORS[i] + '" opacity="0.07"/>';
    });
  }

  // Tijdgrid
  const rawDuration = tRange;
  const interval = rawDuration > 7200 ? 1800 : rawDuration > 3600 ? 900 :
                   rawDuration > 1800 ? 600 : rawDuration > 600 ? 300 :
                   rawDuration > 300 ? 60 : 30;
  const firstTick = Math.ceil(tMin / interval) * interval;
  for (let t = firstTick; t <= tMax; t += interval) {
    const x = xS(t);
    const absT = t;
    const hh = Math.floor(absT/3600), mm = Math.floor((absT%3600)/60), ss = absT%60;
    const label = hh>0 ? hh+'u'+String(mm).padStart(2,'0') :
                  rawDuration > 300 ? mm+'min' :
                  mm+'m'+String(ss).padStart(2,'0')+'s';
    svgHtml += '<line x1="'+x+'" y1="'+pad.top+'" x2="'+x+'" y2="'+(H-pad.bottom)+
      '" stroke="#374151" stroke-width="0.5" opacity="0.4"/>';
    svgHtml += '<text x="'+x+'" y="'+(H-pad.bottom+12)+
      '" fill="#4A5568" font-size="8" text-anchor="middle">'+label+'</text>';
  }

  // FTP-lijn
  if (FTP && admSeriesVisible['power'] && powerData.length > 1) {
    const maxP = Math.max(...powerData.map(p => p.w), FTP * 1.1) || 1;
    const powYfn = w => pad.top + (1 - w / maxP) * drawH;
    const ftpY = powYfn(FTP);
    svgHtml += '<line x1="'+pad.left+'" y1="'+ftpY+'" x2="'+(pad.left+drawW)+'" y2="'+ftpY+
      '" stroke="#EF4444" stroke-width="1" stroke-dasharray="3,3" opacity="0.6"/>';
    svgHtml += '<text x="'+(pad.left+4)+'" y="'+(ftpY-3)+'" fill="#EF4444" font-size="9">FTP '+FTP+'W</text>';
  }

  // Actieve series
  let leftAxisDone = false, rightAxisDone = false;
  activeList.forEach(s => {
    const clipped = clip(d[s.dataKey]);
    const data = renderSample(clipped, Math.max(drawW, 300));
    if (data.length < 2) return;
    const [yMin, yMax] = s.yDomain(data, FTP);
    const yRange = yMax - yMin || 1;
    const yFn = v => pad.top + (1 - (v - yMin) / yRange) * drawH;
    svgHtml += '<polyline points="' + data.map(p => xS(p.t)+','+yFn(p[s.valueKey])).join(' ') +
      '" fill="none" stroke="'+s.color+'" stroke-width="1.5" stroke-linejoin="round" id="adm-line-'+s.key+'"/>';
    if (s.axisPosition === 'left' && !leftAxisDone) {
      leftAxisDone = true;
      [yMin, (yMin+yMax)/2, yMax].forEach(v => {
        svgHtml += '<text x="'+(pad.left-4)+'" y="'+(yFn(v)+3)+
          '" fill="#4A5568" font-size="8" text-anchor="end">'+Math.round(v)+'</text>';
      });
    } else if (s.axisPosition === 'right' && !rightAxisDone) {
      rightAxisDone = true;
      [yMin, (yMin+yMax)/2, yMax].forEach(v => {
        svgHtml += '<text x="'+(pad.left+drawW+4)+'" y="'+(yFn(v)+3)+
          '" fill="#4A5568" font-size="8">'+Math.round(v)+'</text>';
      });
    }
  });

  svg.innerHTML = svgHtml;

  // Zoom-info tonen
  const zoomInfoEl = document.getElementById('adm-zoom-info');
  if (zoomInfoEl) {
    if (admZoomState.active) {
      const dur = tMax - tMin;
      const hh = Math.floor(dur/3600), mm = Math.floor((dur%3600)/60), ss = Math.round(dur%60);
      const durStr = hh>0 ? hh+'u'+String(mm).padStart(2,'0')+'m' :
                     mm>0 ? mm+'m'+String(ss).padStart(2,'0')+'s' : ss+'s';
      let distStr = '';
      if (d.distanceTimeline?.length) {
        function nearestD(t) {
          let best = d.distanceTimeline[0];
          for (const p of d.distanceTimeline) if (Math.abs(p.t-t)<Math.abs(best.t-t)) best = p;
          return best.d;
        }
        const km = Math.abs(nearestD(tMax) - nearestD(tMin));
        distStr = ' · ' + km.toFixed(2) + ' km';
      }
      let avgStr = '';
      const avgs = window._admZoomAverages || {};
      Object.values(avgs).forEach(a => {
        avgStr += ' · <span style="color:' + a.color + '">' +
                  a.label + ': <strong>' + a.avg + ' ' + a.unit + '</strong></span>';
      });
      zoomInfoEl.innerHTML = '🔍 <strong>' + durStr + distStr + '</strong>' + avgStr +
        ' <span style="opacity:0.5;font-size:11px">— dubbelklik om te resetten</span>';
      zoomInfoEl.style.display = 'block';
    } else {
      zoomInfoEl.style.display = 'none';
    }
  }

  // Tooltip
  let admTooltip = document.getElementById('adm-tooltip');
  if (!admTooltip) {
    admTooltip = document.createElement('div');
    admTooltip.id = 'adm-tooltip';
    admTooltip.className = 'adm-tooltip';
    document.body.appendChild(admTooltip);
  }

  // Crosshair
  const crosshair = document.createElementNS('http://www.w3.org/2000/svg','line');
  crosshair.setAttribute('y1', pad.top); crosshair.setAttribute('y2', H - pad.bottom);
  crosshair.setAttribute('stroke','rgba(255,255,255,0.4)');
  crosshair.setAttribute('stroke-width','1');
  crosshair.setAttribute('stroke-dasharray','3,3');
  crosshair.style.display = 'none';
  svg.appendChild(crosshair);

  // Selectierechthoek voor drag-zoom
  const selRect = document.createElementNS('http://www.w3.org/2000/svg','rect');
  selRect.setAttribute('y', pad.top);
  selRect.setAttribute('height', drawH);
  selRect.setAttribute('fill','rgba(255,255,255,0.12)');
  selRect.setAttribute('stroke','rgba(255,255,255,0.5)');
  selRect.setAttribute('stroke-width','1');
  selRect.style.display = 'none';
  selRect.style.pointerEvents = 'none';
  svg.appendChild(selRect);

  // Overlay voor muisgebeurtenissen
  const overlay = document.createElementNS('http://www.w3.org/2000/svg','rect');
  overlay.setAttribute('x', pad.left); overlay.setAttribute('y', pad.top);
  overlay.setAttribute('width', drawW); overlay.setAttribute('height', drawH);
  overlay.setAttribute('fill','transparent');
  overlay.style.cursor = 'crosshair';
  svg.appendChild(overlay);

  svg._admParams = { pad, W, H, drawW, tMin, tMax, tRange, d, FTP, activeList };

  let dragStartX = null;
  let isDragging = false;

  function nearest(pts, vKey, tCurrent) {
    if (!pts?.length) return null;
    let best = pts[0], bestDist = Math.abs(pts[0].t - tCurrent);
    for (const p of pts) {
      const dist = Math.abs(p.t - tCurrent);
      if (dist < bestDist) { best = p; bestDist = dist; }
    }
    return best[vKey];
  }

  overlay.addEventListener('mousedown', function(e) {
    const rect = svg.getBoundingClientRect();
    dragStartX = e.clientX - rect.left;
    isDragging = false;
    e.preventDefault();
  });

  overlay.addEventListener('mousemove', function(e) {
    const params = svg._admParams;
    if (!params) return;
    const svgRect = svg.getBoundingClientRect();
    const mouseX = e.clientX - svgRect.left;

    if (dragStartX !== null) {
      const dx = Math.abs(mouseX - dragStartX);
      if (dx > 4) {
        isDragging = true;
        crosshair.style.display = 'none';
        admTooltip.style.display = 'none';
        const x1 = Math.min(dragStartX, mouseX);
        const x2 = Math.max(dragStartX, mouseX);
        selRect.setAttribute('x', x1);
        selRect.setAttribute('width', x2 - x1);
        selRect.style.display = '';
      }
      return;
    }

    // Tooltip
    const { pad: p, drawW: dw, tMin: tm, tRange: tr, d: dd, activeList: al } = params;
    if (mouseX < p.left || mouseX > p.left + dw) return;
    const tCurrent = tm + ((mouseX - p.left) / dw) * tr;
    const gpsPoint = nearestGpsPoint(dd.gpsTrack, tCurrent);
    if (gpsPoint && admLeafletMap) {
      if (!admCursorMarker) {
        admCursorMarker = L.circleMarker([gpsPoint.lat, gpsPoint.lng], {
          radius: 8, color: '#ffffff', fillColor: '#3B82F6',
          fillOpacity: 1, weight: 2
        }).addTo(admLeafletMap);
      } else {
        admCursorMarker.setLatLng([gpsPoint.lat, gpsPoint.lng]);
      }
    }
    const hh = Math.floor(tCurrent/3600), mm = Math.floor((tCurrent%3600)/60), ss = Math.round(tCurrent%60);
    const timeStr = hh>0 ? hh+'u'+String(mm).padStart(2,'0') :
                    tr > 300 ? mm+'min' : mm+'m'+String(ss).padStart(2,'0')+'s';
    let html = '<div class="adm-tooltip-time">'+timeStr+'</div>';
    al.forEach(s => {
      const data = clip(dd[s.dataKey]);
      const val = nearest(data, s.valueKey, tCurrent);
      if (val !== null && val !== undefined)
        html += '<div class="adm-tooltip-row"><span class="adm-tooltip-dot" style="background:'+s.color+'"></span>'+
          s.label+': <strong>'+val+' '+s.unit+'</strong></div>';
    });
    admTooltip.innerHTML = html;
    admTooltip.style.display = 'block';
    const tipW = 150;
    let tipX = e.clientX + 14;
    if (tipX + tipW > window.innerWidth) tipX = e.clientX - tipW - 14;
    admTooltip.style.left = tipX + 'px';
    admTooltip.style.top = (e.clientY - 60) + 'px';
    crosshair.setAttribute('x1', mouseX); crosshair.setAttribute('x2', mouseX);
    crosshair.style.display = '';
  });

  overlay.addEventListener('mouseup', function(e) {
    selRect.style.display = 'none';
    if (!isDragging || dragStartX === null) { dragStartX = null; isDragging = false; return; }
    const svgRect = svg.getBoundingClientRect();
    const mouseX = e.clientX - svgRect.left;
    const params = svg._admParams;
    const { pad: p, drawW: dw, tMin: tm, tRange: tr } = params;
    const x1 = Math.min(dragStartX, mouseX);
    const x2 = Math.max(dragStartX, mouseX);
    if (x2 - x1 < 8) { dragStartX = null; isDragging = false; return; }
    const newTStart = tm + Math.max(0, (x1 - p.left) / dw) * tr;
    const newTEnd   = tm + Math.min(1, (x2 - p.left) / dw) * tr;
    dragStartX = null; isDragging = false;
    admZoomState = { active: true, tStart: newTStart, tEnd: newTEnd };
    const _d = window._admCurrentDetail;
    const zoomAverages = {};
    ADM_SERIES.forEach(s => {
      if (!admSeriesVisible[s.key]) return;
      const pts = (_d[s.dataKey] || []).filter(p => p.t >= newTStart && p.t <= newTEnd);
      if (pts.length < 2) return;
      const sum = pts.reduce((acc, p) => acc + p[s.valueKey], 0);
      zoomAverages[s.key] = { avg: Math.round(sum / pts.length * 10) / 10,
                              label: s.label, unit: s.unit, color: s.color };
    });
    window._admZoomAverages = zoomAverages;
    admRenderMainChart(window._admCurrentDetail, window._admCurrentFTP);
    admUpdateMapZoom(newTStart, newTEnd, window._admCurrentDetail?.gpsTrack);
  });

  overlay.addEventListener('mouseleave', function() {
    if (!isDragging) {
      admTooltip.style.display = 'none';
      crosshair.style.display = 'none';
      if (admCursorMarker) {
        admCursorMarker.remove();
        admCursorMarker = null;
      }
    }
  });

  overlay.addEventListener('dblclick', function() {
    admZoomState = { active: false, tStart: null, tEnd: null };
    window._admZoomAverages = {};
    admRenderMainChart(window._admCurrentDetail, window._admCurrentFTP);
    admUpdateMapZoom(null, null, window._admCurrentDetail?.gpsTrack);
  });

  overlay.addEventListener('touchstart', function(e) {
    e.preventDefault();
  }, { passive: false });

  overlay.addEventListener('touchmove', function(e) {
    e.preventDefault();
    const touch = e.touches[0];
    const svgRect = svg.getBoundingClientRect();
    const mouseX = touch.clientX - svgRect.left;
    const params = svg._admParams;
    if (!params) return;
    const { pad: p, drawW: dw, tMin: tm, tRange: tr, d: dd, activeList: al } = params;
    if (mouseX < p.left || mouseX > p.left + dw) return;
    const tCurrent = tm + ((mouseX - p.left) / dw) * tr;

    const gpsPoint = nearestGpsPoint(dd.gpsTrack, tCurrent);
    if (gpsPoint && admLeafletMap) {
      if (!admCursorMarker) {
        admCursorMarker = L.circleMarker([gpsPoint.lat, gpsPoint.lng], {
          radius: 8, color: '#ffffff', fillColor: '#3B82F6',
          fillOpacity: 1, weight: 2
        }).addTo(admLeafletMap);
      } else {
        admCursorMarker.setLatLng([gpsPoint.lat, gpsPoint.lng]);
      }
    }

    crosshair.setAttribute('x1', mouseX);
    crosshair.setAttribute('x2', mouseX);
    crosshair.style.display = '';
  }, { passive: false });

  overlay.addEventListener('touchend', function() {
    crosshair.style.display = 'none';
    if (admCursorMarker) { admCursorMarker.remove(); admCursorMarker = null; }
  });
}

function admToggleSeries(key) {
  admSeriesVisible[key] = !admSeriesVisible[key];
  const d = window._admCurrentDetail;
  const FTP = window._admCurrentFTP;
  const legendEl = document.getElementById('adm-chart-legend');
  if (legendEl && d) {
    legendEl.innerHTML = ADM_SERIES.filter(s => d[s.dataKey]?.length > 1).map(s => {
      const active = admSeriesVisible[s.key];
      return '<span class="adm-legend-pill ' + (active ? 'active' : 'inactive') + '" ' +
        'onclick="admToggleSeries(\'' + s.key + '\')" ' +
        'style="--pill-color:' + s.color + '">' +
        '<span class="adm-pill-dot"></span>' + s.label + '</span>';
    }).join('');
  }
  if (d) admRenderMainChart(d, FTP);
}

function admInitMap(gpsTrack) {
  const section = document.getElementById('adm-map-section');
  const container = document.getElementById('adm-map');
  if (!container || !gpsTrack?.length || !window.L) {
    if (section) section.style.display = 'none';
    return;
  }
  section.style.display = 'block';

  if (admLeafletMap) {
    admLeafletMap.remove();
    admLeafletMap = null;
    admRouteLayer = null;
    admSegmentLayer = null;
    admCursorMarker = null;
  }

  admLeafletMap = L.map('adm-map', { zoomControl: true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a>',
    maxZoom: 19
  }).addTo(admLeafletMap);

  const latlngs = gpsTrack.map(p => [p.lat, p.lng]);
  admRouteLayer = L.polyline(latlngs, {
    color: '#3B82F6', weight: 3, opacity: 0.85
  }).addTo(admLeafletMap);
  admLeafletMap.fitBounds(admRouteLayer.getBounds(), { padding: [20, 20] });
}

function admUpdateMapZoom(tStart, tEnd, gpsTrack) {
  if (!admLeafletMap || !gpsTrack?.length) return;
  if (admSegmentLayer) {
    admLeafletMap.removeLayer(admSegmentLayer);
    admSegmentLayer = null;
  }
  if (tStart === null || tEnd === null) {
    if (admRouteLayer) admLeafletMap.fitBounds(admRouteLayer.getBounds(), { padding: [20,20] });
    return;
  }
  const segment = gpsTrack.filter(p => p.t >= tStart && p.t <= tEnd);
  if (segment.length < 2) return;
  const latlngs = segment.map(p => [p.lat, p.lng]);
  admSegmentLayer = L.polyline(latlngs, {
    color: '#F59E0B', weight: 6, opacity: 0.95
  }).addTo(admLeafletMap);
  admLeafletMap.fitBounds(admSegmentLayer.getBounds(), { padding: [30,30] });
}

// ── Activity page routing ─────────────────────────────────────────────────────

function navigateToActivity(id) {
  // Volledige navigatie: de server serveert de nieuwe React-detailpagina
  // (/activity/:id → activity-detail/dist). Geen client-side render meer.
  window.location.href = '/activity/' + id;
}

function navigateToWorkout(hevyId) {
  window.location.href = '/workout/' + hevyId;
}

function renderActivityBack() {
  if (window.history.length > 1) {
    history.back();
  } else {
    const page = document.getElementById('activity-page');
    if (page) page.style.display = 'none';
    const appLayout = document.querySelector('.app-layout');
    const header = document.querySelector('.header');
    if (appLayout) appLayout.style.display = '';
    if (header) header.style.display = '';
    showTab('activiteiten', document.querySelector('.nav-item[onclick*="activiteiten"]'));
  }
}

window.addEventListener('popstate', () => {
  const actMatch = window.location.pathname.match(/^\/activity\/(\d+)$/);
  const wktMatch = window.location.pathname.match(/^\/workout\/([0-9a-zA-Z-]+)$/);
  if (actMatch) {
    renderActivityPage(actMatch[1]);
  } else if (wktMatch) {
    renderWorkoutPage(wktMatch[1]);
  } else {
    const page = document.getElementById('activity-page');
    if (page) page.style.display = 'none';
    const appLayout = document.querySelector('.app-layout');
    const header = document.querySelector('.header');
    if (appLayout) appLayout.style.display = '';
    if (header) header.style.display = '';
    const name = tabFromPath(location.pathname) || 'overview';
    if (name !== currentTab) showTabFromUrl(name);
  }
});

async function renderActivityPage(id) {
  const appLayout = document.querySelector('.app-layout');
  const header = document.querySelector('.header');
  if (appLayout) appLayout.style.display = 'none';
  if (header) header.style.display = 'none';

  let page = document.getElementById('activity-page');
  if (!page) {
    page = document.createElement('div');
    page.id = 'activity-page';
    document.body.appendChild(page);
  }
  page.style.display = 'block';
  page.innerHTML = `
    <div class="activity-header">
      <button class="ap-back-btn" onclick="renderActivityBack()">← Activiteiten</button>
      <div class="activity-header-center"><h2 class="ap-title">Laden...</h2></div>
      <button class="ap-close-btn" onclick="renderActivityBack()">×</button>
    </div>
    <div class="ap-body"><div style="padding:40px;text-align:center;color:var(--muted)">Activiteit laden...</div></div>
  `;

  if (admLeafletMap) { admLeafletMap.remove(); admLeafletMap = null; admRouteLayer = null; admSegmentLayer = null; }
  if (admCursorMarker) admCursorMarker = null;
  window._admZoomAverages = {};
  admZoomState = { active: false, tStart: null, tEnd: null };
  admSeriesVisible = {};

  let d;
  try {
    const resp = await fetch('/api/activity/' + id + '/detail');
    if (!resp.ok) throw new Error(await resp.text());
    d = await resp.json();
  } catch(e) {
    page.querySelector('.ap-body').innerHTML =
      `<div class="alert alert-error" style="margin:16px">Fout bij laden: ${e.message}</div>`;
    return;
  }

  const a = d.activity;
  const FTP = d.ftp || null; // null = onbekend: geen zones en geen FTP-lijn
  window._admCurrentDetail = d;
  window._admCurrentFTP = FTP;

  if (d.powerTimeline?.length) {
    const WIN = 30;
    d.rollingPowerTimeline = d.powerTimeline.map((p, i) => {
      let sum = 0, cnt = 0, j = i;
      while (j >= 0 && p.t - d.powerTimeline[j].t < WIN) { sum += d.powerTimeline[j].w; cnt++; j--; }
      return { t: p.t, w: cnt ? Math.round(sum / cnt) : p.w };
    });
  }
  window._admComputedMetrics = {};
  if (d.powerTimeline?.length) {
    const pts = d.powerTimeline;
    window._admComputedMetrics.avgPower = Math.round(pts.reduce((s, p) => s + p.w, 0) / pts.length);
    window._admComputedMetrics.maxPower = Math.max(...pts.map(p => p.w));
  }
  if (d.hrTimeline?.length) {
    const pts = d.hrTimeline;
    window._admComputedMetrics.avgHR = Math.round(pts.reduce((s, p) => s + p.hr, 0) / pts.length);
    window._admComputedMetrics.maxHR = Math.max(...pts.map(p => p.hr));
  }
  if (d.rollingPowerTimeline?.length) {
    window._admComputedMetrics.maxRolling30 = Math.max(...d.rollingPowerTimeline.map(p => p.w));
  }

  const avgSpeed = a.distance_km && a.duration_min
    ? +(a.distance_km / a.duration_min * 60).toFixed(1) : null;
  const metricsHtml = [
    a.distance_km  ? `<div class="metric-card"><div class="metric-card-val">${a.distance_km}&nbsp;km</div><div class="metric-card-lbl">Afstand</div></div>` : '',
    `<div class="metric-card"><div class="metric-card-val">${a.duration_str}</div><div class="metric-card-lbl">Tijd</div></div>`,
    `<div class="metric-card"><div class="metric-card-val">${a.tss}</div><div class="metric-card-lbl"><button type="button" class="pf-term" data-term="activity_tss" aria-expanded="false">TSS</button></div></div>`,
    a.np           ? `<div class="metric-card"><div class="metric-card-val">${a.np}&nbsp;W</div><div class="metric-card-lbl"><button type="button" class="pf-term" data-term="normalized_power" aria-expanded="false">Norm. Vermogen</button></div></div>` : '',
    a.avg_watts    ? `<div class="metric-card"><div class="metric-card-val">${a.avg_watts}&nbsp;W</div><div class="metric-card-lbl">Gem. Vermogen</div></div>` : '',
    d.hrSummary?.avgHR ? `<div class="metric-card"><div class="metric-card-val">${d.hrSummary.avgHR}</div><div class="metric-card-lbl">Gem. HR</div></div>` : '',
    a.elevation_m  ? `<div class="metric-card"><div class="metric-card-val">${a.elevation_m}&nbsp;m</div><div class="metric-card-lbl">Stijging</div></div>` : '',
    avgSpeed       ? `<div class="metric-card"><div class="metric-card-val">${avgSpeed}</div><div class="metric-card-lbl">km/u</div></div>` : '',
  ].join('');

  const derived = [];
  if (d.vi) derived.push([d.vi, '<button type="button" class="pf-term" data-term="vi" aria-expanded="false">VI</button>', d.vi < 1.05 ? 'Stabiel tempo' : d.vi < 1.10 ? 'Licht variabel' : 'Variabel']);
  if (d.ef) derived.push([d.ef, 'EF', 'NP/gem.HR']);
  if (d.aerobicDecoupling) {
    const dc = d.aerobicDecoupling;
    const pct = Math.round(dc.decoupling * 1000) / 10;
    derived.push([pct + '%', 'Koppeling', dc.status === 'goed' ? '✓ Goed (<5%)' : '⚠ Drift (>5%)']);
  }
  const derivedHtml = derived.length
    ? `<div id="adm-derived-metrics" class="adm-derived-row">${derived.map(([v,l,sub]) =>
        `<div class="adm-derived-metric"><span class="adm-derived-val">${v}</span><span class="adm-derived-label">${l}</span><span class="adm-derived-sub">${sub}</span></div>`).join('')}</div>`
    : `<div id="adm-derived-metrics" style="display:none"></div>`;

  page.innerHTML = `
    <div class="activity-header">
      <button class="ap-back-btn" onclick="renderActivityBack()">← Activiteiten</button>
      <div class="activity-header-center">
        <h2 id="adm-title" class="ap-title">${a.name}</h2>
        <span id="adm-meta" class="ap-meta">${a.date} · ${a.type}</span>
      </div>
      <button class="ap-close-btn" onclick="renderActivityBack()">×</button>
    </div>

    <div class="ap-body">
      <div class="activity-metrics-strip">${metricsHtml}</div>
      ${derivedHtml}

      <details class="ap-accordion-section" open>
        <summary>Ritprofiel</summary>
        <div class="activity-main-grid">
          <div class="activity-left-col">
            <div id="adm-map-section" class="ap-section" style="display:none">
              <div id="adm-map" style="height:320px;max-height:420px;border-radius:8px;overflow:hidden"></div>
            </div>
            <div id="adm-main-chart-section" class="ap-section" style="display:none">
              <div class="adm-chart-legend" id="adm-chart-legend"></div>
              <div id="adm-zoom-info" class="adm-zoom-info" style="display:none"></div>
              <svg id="adm-main-svg" width="100%" height="200" style="display:block;overflow:visible"></svg>
            </div>
          </div>
          <div class="activity-right-col">
            <div class="ap-section">
              <h3 class="adm-section-title">Zoneverdeling</h3>
              <div id="adm-zone-bar" style="display:none"></div>
              <div id="adm-zone-labels" style="display:none"></div>
              <div id="adm-planned-comparison" style="display:none">
                <p style="font-size:11px;opacity:0.5;margin:8px 0 4px">Gepland vs werkelijk</p>
                <div id="adm-planned-bar"></div>
              </div>
            </div>
            <div id="adm-mmp-section" class="ap-section">
              <h3 class="adm-section-title"><button type="button" class="pf-term" data-term="mmp" aria-expanded="false">Mean Maximal Power</button></h3>
              <p class="adm-section-sub">Deze rit vs 90-dagen best</p>
              <div id="admMmpChart" style="margin-top:8px"></div>
            </div>
            <div id="adm-decoupling-section" class="ap-section" style="display:none">
              <h3 class="adm-section-title">Aerobe koppeling</h3>
              <div id="adm-decoupling-content"></div>
            </div>
            <div id="adm-planned-section" class="ap-section" style="display:none">
              <h3 class="adm-section-title">Geplande sessie</h3>
              <div id="adm-planned-blocks"></div>
            </div>
            <div id="adm-hr-row" class="ap-section" style="display:none">
              <span id="adm-hr-text" style="font-size:13px"></span>
            </div>
          </div>
        </div>
      </details>

      <details class="ap-accordion-section">
        <summary>Distributies</summary>
        <div class="activity-distributions-grid">
          <div id="adm-sect-power-hist"><h3 class="adm-section-title">Vermogen</h3><svg id="adm-power-hist" width="100%" height="130" style="display:block"></svg></div>
          <div id="adm-sect-hr-hist"><h3 class="adm-section-title">Hartslag</h3><svg id="adm-hr-hist" width="100%" height="130" style="display:block"></svg></div>
          <div id="adm-sect-cad-hist"><h3 class="adm-section-title">Cadans</h3><svg id="adm-dist-cadence-svg" width="100%" height="130" style="display:block"></svg></div>
          <div id="adm-sect-spd-hist"><h3 class="adm-section-title">Snelheid</h3><svg id="adm-dist-speed-svg" width="100%" height="130" style="display:block"></svg></div>
          <p id="adm-dist-nodata" class="adm-no-data" style="display:none;grid-column:1/-1">Geen distributies beschikbaar.</p>
        </div>
      </details>

      <details class="ap-accordion-section">
        <summary>Analyse</summary>
        <div class="activity-analysis-grid">
          <div id="adm-sect-scatter" class="ap-section"><h3 class="adm-section-title">Vermogen–Hartslag scatter</h3><canvas id="adm-scatter-canvas" height="200" style="width:100%;display:block"></canvas></div>
          <div id="adm-sect-drift" class="ap-section"><h3 class="adm-section-title">HR drift</h3><svg id="adm-drift-svg" width="100%" height="120" style="display:block;overflow:visible"></svg></div>
          <div id="adm-sect-quadrant" class="ap-section"><h3 class="adm-section-title"><button type="button" class="pf-term" data-term="power_quadrants" aria-expanded="false">Vermogenskwadranten (vermogen × cadans)</button></h3><canvas id="adm-quadrant-canvas" height="200" style="width:100%;display:block"></canvas></div>
          <p id="adm-analyse-nodata" class="adm-no-data" style="display:none;grid-column:1/-1">Geen analysedata beschikbaar.</p>
        </div>
      </details>

      <details class="ap-accordion-section">
        <summary>AI</summary>
        <div class="activity-ai-block ap-section">
          <h3 class="adm-section-title">AI-analyse</h3>
          <div id="adm-ai-content"><span style="font-size:13px;opacity:0.6">Analyseren...</span></div>
        </div>
      </details>
    </div>
  `;

  loadActivityAnalysis(id);

  // Force all accordion sections open on desktop
  if (window.innerWidth >= 601) {
    document.querySelectorAll('details.ap-accordion-section').forEach(el => { el.open = true; });
  }
  window.addEventListener('resize', function _apResize() {
    if (!document.getElementById('activity-page') || document.getElementById('activity-page').style.display === 'none') {
      window.removeEventListener('resize', _apResize); return;
    }
    if (window.innerWidth >= 601) {
      document.querySelectorAll('details.ap-accordion-section').forEach(el => { el.open = true; });
    }
  });

  // Main chart
  const hasAnyChart = ADM_SERIES.some(s => d[s.dataKey]?.length > 1);
  if (hasAnyChart) {
    ADM_SERIES.forEach(s => {
      admSeriesVisible[s.key] = d[s.dataKey]?.length > 1 ? ['power','hr'].includes(s.key) : false;
    });
    document.getElementById('adm-main-chart-section').style.display = 'block';
    document.getElementById('adm-chart-legend').innerHTML =
      ADM_SERIES.filter(s => d[s.dataKey]?.length > 1).map(s => {
        const active = admSeriesVisible[s.key];
        return '<span class="adm-legend-pill ' + (active ? 'active' : 'inactive') + '" ' +
          'onclick="admToggleSeries(\'' + s.key + '\')" ' +
          'style="--pill-color:' + s.color + '">' +
          '<span class="adm-pill-dot"></span>' + s.label + '</span>';
      }).join('');
    admRenderMainChart(d, FTP);
  }

  // Zone breakdown
  if (d.zoneBreakdown && !d.zoneBreakdown.estimated) {
    const zb = d.zoneBreakdown;
    const mins = [zb.z1Min,zb.z2Min,zb.z3Min,zb.z4Min,zb.z5Min];
    const tot = mins.reduce((s,v)=>s+v,0);
    const zBar = document.getElementById('adm-zone-bar');
    zBar.style.display = 'flex';
    zBar.innerHTML = mins.map((m,i) => {
      const pct = tot>0?(m/tot*100).toFixed(1):0;
      return '<div style="width:'+pct+'%;background:'+ADM_ZONE_COLORS[i]+
        ';height:24px;min-width:'+(pct>0?'2px':'0')+
        '" title="Z'+(i+1)+': '+m+'min ('+pct+'%)"></div>';
    }).join('');
    const zLabels = document.getElementById('adm-zone-labels');
    zLabels.style.display = 'flex';
    zLabels.innerHTML = mins.map((m,i)=>
      '<div class="adm-zone-label" style="color:'+ADM_ZONE_COLORS[i]+'">Z'+(i+1)+'<br>'+m+'min</div>'
    ).join('');
    if (d.plannedSession?.blokken?.length) {
      const pz = [0,0,0,0,0];
      d.plannedSession.blokken.forEach(b => {
        const reps=b.herhalingen||1, zi=_zoneIdx(b.zone);
        pz[zi]+=(b.duration||0)*reps;
        if(b.herstelBlok){pz[_zoneIdx(b.herstelBlok.zone)]+=(b.herstelBlok.duration||0)*reps;}
      });
      const pTot=pz.reduce((s,v)=>s+v,0);
      if(pTot>0){
        const comp=document.getElementById('adm-planned-comparison');
        comp.style.display='block';
        const mkBar=(vals,t)=>'<div style="display:flex;height:16px;border-radius:3px;overflow:hidden">'+
          vals.map((m,i)=>{const p=t>0?(m/t*100).toFixed(1):0;
            return '<div style="width:'+p+'%;background:'+ADM_ZONE_COLORS[i]+
              ';min-width:'+(p>0?'2px':'0')+'" title="Z'+(i+1)+': '+m+'min"></div>';
          }).join('')+'</div>';
        document.getElementById('adm-planned-bar').innerHTML=
          '<div class="adm-compare-row"><span>Gepland</span>'+mkBar(pz,pTot)+'</div>'+
          '<div class="adm-compare-row"><span>Werkelijk</span>'+mkBar(mins,tot)+'</div>';
      }
    }
  }

  // MMP vergelijkingscurve
  renderActivityMmpChart(d);

  // HR + cadence
  if (d.hrSummary?.avgHR) {
    document.getElementById('adm-hr-row').style.display='block';
    let txt='Hartslag: gem. '+d.hrSummary.avgHR+' bpm  max '+d.hrSummary.maxHR+' bpm';
    if (d.avgCadence) txt+='  ·  Cadans: '+d.avgCadence+' rpm';
    document.getElementById('adm-hr-text').textContent=txt;
  }

  // Aerobic decoupling
  if (d.aerobicDecoupling) {
    const dc=d.aerobicDecoupling;
    document.getElementById('adm-decoupling-section').style.display='block';
    const pct=Math.round(dc.decoupling*1000)/10;
    const kleur=dc.status==='goed'?'#10B981':'#F59E0B';
    document.getElementById('adm-decoupling-content').innerHTML=
      '<div class="adm-decoupling-row">'+
      '<div class="adm-dc-block"><span class="adm-dc-val">'+Math.round(dc.ef1*100)/100+'</span><span class="adm-dc-label">EF eerste helft</span></div>'+
      '<div class="adm-dc-block"><span class="adm-dc-val">'+Math.round(dc.ef2*100)/100+'</span><span class="adm-dc-label">EF tweede helft</span></div>'+
      '<div class="adm-dc-block"><span class="adm-dc-val" style="color:'+kleur+'">'+pct+'%</span><span class="adm-dc-label">Koppeling</span></div>'+
      '<div class="adm-dc-desc">'+(dc.status==='goed'
        ?'Goede aerobe koppeling — cardiovasculair systeem stabiel gedurende de rit.'
        :'HR-drift gedetecteerd — mogelijke oorzaak: glycogeenuitputting, dehydratie of te hoge intensiteit voor aerobe basis (Friel / Allen & Coggan).')+
      '</div></div>';
  }

  // Planned session blocks
  if (d.plannedSession) {
    document.getElementById('adm-planned-section').style.display='block';
    document.getElementById('adm-planned-blocks').innerHTML=
      '<p style="margin:0 0 6px;font-size:12px;opacity:0.6">'+
      (d.plannedSession.title||'–')+' — target '+d.plannedSession.targetTSS+' TSS</p>'+
      (d.plannedSession.blokken||[]).map(b=>{
        const zi=_zoneIdx(b.zone);
        const reps=b.herhalingen>1?b.herhalingen+'× ':'';
        const watt=(b.wattMin&&b.wattMax)?' · '+b.wattMin+'–'+b.wattMax+'W':'';
        let txt=reps+(b.type||'blok')+' '+b.duration+'min · Z'+(zi+1)+watt;
        if(b.herstelBlok)txt+=' | herstel '+b.herstelBlok.duration+'min Z'+(_zoneIdx(b.herstelBlok.zone)+1);
        return '<div class="adm-block-row" style="border-left:3px solid '+ADM_ZONE_COLORS[zi]+'">'+txt+'</div>';
      }).join('');
  }

  // GPS map + distributions + analysis (deferred for layout settling)
  setTimeout(() => admInitMap(d.gpsTrack), 50);
  setTimeout(() => {
    admRenderDistributies(d, FTP);
    admRenderAnalyse(d, FTP);
  }, 100);
}

// ── Workout page (Hevy strength detail) ──────────────────────────────────────
// Zelfde opbouw als de andere pagina's (.pl-*): kop met coach, kerncijfers,
// oefeningen links, spiergroepen en progressie rechts. Alle getallen komen uit
// de engine via /api/hevy/workout/:id/summary (computeWorkoutStrengthSummary,
// computeLegLoad, workoutMuscleRegionVolume) en /api/charts/strength-trends.

const WP_SET_TYPE = { failure: 'tot falen', dropset: 'dropset' };
const WP_LEG_SHORT = { light: 'Licht', moderate: 'Matig', heavy: 'Zwaar', very_heavy: 'Zeer zwaar' };
const _wpTime = iso => iso ? new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : '';
const _wpKg = v => vdNl(v, v % 1 ? 1 : 0);

function _wpShell(inner) {
  return '<div class="wp-page"><div class="pl wp">' + inner + '</div></div>';
}

function _wpBack() {
  return '<button type="button" class="pf-pill-btn wp-back" onclick="renderActivityBack()">' +
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>' +
    'Activiteiten</button>';
}

async function renderWorkoutPage(hevyId) {
  const appLayout = document.querySelector('.app-layout');
  const header = document.querySelector('.header');
  if (appLayout) appLayout.style.display = 'none';
  if (header) header.style.display = 'none';

  let page = document.getElementById('activity-page');
  if (!page) {
    page = document.createElement('div');
    page.id = 'activity-page';
    document.body.appendChild(page);
  }
  page.style.display = 'block';
  page.innerHTML = _wpShell(
    '<div class="pl-head"><div>' + _wpBack() +
      '<span class="pf-skel" style="height:14px;width:40%;margin-top:18px"></span>' +
      '<span class="pf-skel" style="height:48px;width:70%;margin-top:10px"></span></div></div>' +
    '<div class="pl-kpis wp-kpis">' + '<div class="pf-tile"><span class="pf-skel" style="height:56px"></span></div>'.repeat(5) + '</div>' +
    '<div class="pl-grid"><div class="pl-main"><section class="pf-tile"><span class="pf-skel" style="height:260px"></span></section></div>' +
    '<aside class="pl-rail"><section class="pf-tile"><span class="pf-skel" style="height:180px"></span></section></aside></div>');

  let sm;
  try {
    const resp = await fetch('/api/hevy/workout/' + encodeURIComponent(hevyId) + '/summary');
    if (!resp.ok) throw new Error(resp.status === 404 ? 'Workout niet gevonden.' : 'HTTP ' + resp.status);
    sm = await resp.json();
  } catch (e) {
    page.innerHTML = _wpShell('<div class="pl-head"><div>' + _wpBack() + '<h1 class="pl-title">Workout</h1>' +
      '<div class="pl-sub">Laden mislukt: ' + _plEsc(e.message) + '</div></div></div>');
    return;
  }

  const start = sm.workoutDate, end = sm.workoutEnd;
  const when = [start ? fmtD(start, true) : '', start ? _wpTime(start) : '', 'Hevy'].filter(Boolean).join(' · ');
  const desc = (sm.workoutDescription || '').trim();
  const leg = sm.legLoad || {};
  const exN = (sm.perExercise || []).filter(e => e.sets.length).length;

  const chips = [];
  if (leg.lowRpeCoverage) chips.push('<span class="pf-chip pf-chip--warn">RPE op minder dan de helft van de beensets gelogd, beenbelasting gerekend met RPE 8</span>');

  const tile = (lbl, term, val, unit, sub, note) => '<div class="pf-tile"><span class="pf-label">' +
    (term ? PFTip.term(term, lbl, val + (unit ? ' ' + unit : ''), note) : lbl) + '</span>' +
    '<div class="pf-tile__value">' + val + (unit ? '<small>' + unit + '</small>' : '') + '</div>' +
    '<span class="pl-kpi-sub">' + sub + '</span></div>';

  const legHas = leg.countedSets > 0;
  const legSub = !legHas ? 'geen werksets op beenspieren'
    : leg.loadClass === 'light' ? 'score ' + vdNl(leg.score, 1) + ' · geen fietsplafond'
    : 'score ' + vdNl(leg.score, 1) + ' · ' + leg.z2Hours + ' u alleen Z2, tot ' + leg.freeHours + ' u max. Z3';
  const kpis = [
    tile('Duur', null, sm.durationMin != null ? vdNl(sm.durationMin) : '–', sm.durationMin != null ? 'min' : '',
      start && end ? _wpTime(start) + ' tot ' + _wpTime(end) : 'geen eindtijd in Hevy'),
    tile('Werksets', 'working_sets', vdNl(sm.workingSets), '',
      exN + (exN === 1 ? ' oefening' : ' oefeningen') + (sm.warmupSets ? ' · ' + sm.warmupSets + ' warming-up' + (sm.warmupSets === 1 ? '' : 's') + ' niet meegeteld' : '')),
    tile('Volume', 'workout_volume', vdNl(sm.tonnage), 'kg', 'gewicht × herhalingen van de werksets'),
    tile('Gem. RPE', 'avg_rpe', sm.avgRPE != null ? vdNl(sm.avgRPE, 1) : '–', '',
      sm.avgRPE != null ? 'gelogd op ' + sm.loggedRpeSets + ' van ' + sm.workingSets + ' werksets' : 'geen RPE gelogd in Hevy'),
    tile('Beenbelasting', 'leg_load', legHas ? (WP_LEG_SHORT[leg.loadClass] || '–') : 'Geen', '', legSub, legHas ? leg.label : null),
  ].join('');

  const exercisesHtml = (sm.perExercise || []).map(ex => {
    const warm = (ex.warmups || []).map(s =>
      '<tr class="wp-warm"><td>W</td><td>' + (s.weight ? _wpKg(s.weight) + ' kg' : '–') + '</td><td>' + (s.reps || '–') + '</td><td>warming-up</td></tr>').join('');
    const work = ex.sets.map((s, i) =>
      '<tr><td>' + (i + 1) + '</td><td>' + (s.weight ? _wpKg(s.weight) + ' kg' : '–') + '</td><td>' + (s.reps || '–') +
      (WP_SET_TYPE[s.type] ? ' <span class="pf-chip pf-chip--sm">' + WP_SET_TYPE[s.type] + '</span>' : '') +
      '</td><td>' + (s.rpe != null ? vdNl(s.rpe, s.rpe % 1 ? 1 : 0) : '–') + '</td></tr>').join('');
    const n = ex.sets.length;
    return '<div class="wp-ex" data-ex="' + _plEsc(ex.name) + '" tabindex="0"><div class="wp-ex-h"><b>' + _plEsc(ex.name) + '</b><span>' +
      (n ? n + (n === 1 ? ' werkset' : ' werksets') : 'alleen warming-up') + '</span></div>' +
      '<table class="wp-sets"><thead><tr><th scope="col">Set</th><th scope="col">Gewicht</th><th scope="col">Herhalingen</th><th scope="col">RPE</th></tr></thead>' +
      '<tbody>' + warm + work + '</tbody></table></div>';
  }).join('') || '<div class="pl-empty">Geen oefeningen gevonden.</div>';

  const vd = _wpVerdict(sm);
  page.innerHTML = _wpShell(
    '<div class="pl-head">' +
      '<div>' + _wpBack() +
        '<div class="wp-name">' + _plEsc(sm.workoutName || 'Workout') + '</div>' +
        '<div class="pl-date wp-when">' + _plEsc(when) + '</div>' +
        '<h1 class="pf-verdict wp-verdict">' + _plEsc(vd.heavy) + (vd.light ? ' <span class="pf-verdict__light">' + _plEsc(vd.light) + '</span>' : '') + '</h1>' +
        (desc ? '<div class="pl-sub">' + _plEsc(desc) + '</div>' : '') +
        (chips.length ? '<div class="pl-chips">' + chips.join('') + '</div>' : '') +
      '</div>' +
      // Ankerglas; de binnenlaag rekent met de donkere tokens, zodat tekst, chips en
      // balken in beide thema's op de donkere ondergrond leesbaar blijven.
      '<div class="pf-tile pf-card--ink pl-why wp-coach"><div class="wp-coach-in" data-theme="dark"><div class="pf-label">Coach</div>' +
        '<p id="ws-ai-content"><span class="pf-skel" style="height:18px;width:90%"></span></p>' +
        _wpCoachBlocks(sm.coach) +
        '<small>Tekst door AI, getallen uit de engine</small></div></div>' +
    '</div>' +
    '<div class="pl-kpis wp-kpis">' + kpis + '</div>' +
    '<div class="pl-grid">' +
      '<div class="pl-main"><section class="pf-tile" aria-label="Oefeningen">' +
        '<div class="pl-tile-h pl-tile-h--big"><h2 class="pf-tile__title">Oefeningen</h2><span>warming-ups gemarkeerd met W, tellen niet mee</span></div>' +
        exercisesHtml + '</section>' +
        '<section class="pf-tile" aria-label="Progressie"><div class="pl-tile-h"><h2 class="pf-tile__title">' +
          PFTip.term('e1rm', 'Progressie') + '</h2><span>e1RM per sessie</span></div><div id="wpProgress"><span class="pf-skel" style="height:80px"></span></div></section>' +
      '</div>' +
      '<aside class="pl-rail wp-rail">' +
        '<section class="pf-tile wp-muscles" aria-label="Spiergroepen"><div class="pl-tile-h"><h2 class="pf-tile__title">' +
          PFTip.term('muscle_sets', 'Spiergroepen') + '</h2><span>werksets</span></div>' +
          '<div id="wpBody" class="wp-body-map"></div><div id="wpRegions"></div></section>' +
      '</aside>' +
    '</div>');

  _wpRenderRegions(sm.muscleRegions);
  _wpRenderBody(sm.muscleVolume);
  _wpLink(sm);
  _wpLoadProgress(sm);
  loadWorkoutAnalysis(hevyId);
}

// Werksets per spiergroep van deze sessie (engine.workoutMuscleRegionVolume),
// zelfde markup en telling als de krachtkaart op Vandaag.
function _wpRenderRegions(mr) {
  const el = document.getElementById('wpRegions');
  if (!el) return;
  if (!mr || !mr.regions.some(r => r.sets > 0)) {
    el.innerHTML = '<div class="pl-empty">Geen oefeningen met een spiergroep in Hevy.</div>' +
      (mr && mr.unmapped.length ? '<p class="pl-note">Nog zonder spiergroep: ' + _plEsc(mr.unmapped.join(', ')) + '.</p>' : '');
    return;
  }
  const fmt = v => vdNl(v, v % 1 ? 1 : 0);
  const max = Math.max(...mr.regions.map(r => r.sets), 1);
  el.innerHTML = mr.regions.map(r => {
    const row = '<span class="vd-reg-l">' + r.label + '</span><span class="vd-t"><i style="width:' + (r.sets / max * 100) + '%"></i></span><span class="vd-v">' + (r.sets ? fmt(r.sets) : '–') + '</span>';
    if (!r.exercises.length) return '<div class="vd-reg vd-reg--empty">' + row + '</div>';
    return '<details class="vd-reg" data-region="' + r.key + '"><summary>' + row + '</summary><ul>' + r.exercises.map(e =>
      '<li><span>' + _plEsc(e.title) + (e.role === 'secondary' ? ' <small>secundair</small>' : '') + '</span><b>' + e.workingSets + (e.workingSets === 1 ? ' set' : ' sets') +
      (e.role === 'secondary' ? ' <small>telt ' + fmt(e.contribution) + '</small>' : '') + '</b></li>').join('') + '</ul></details>';
  }).join('') +
    '<p class="pl-note">Wijs een spiergroep of oefening aan om te zien wat bij elkaar hoort. Op de spiergroep van de oefening in Hevy; primair telt 1, secundair 0,5. Warming-ups tellen niet.' +
    (mr.unmapped.length ? ' Nog zonder spiergroep: ' + _plEsc(mr.unmapped.join(', ')) + '.' : '') + '</p>';
}

// e1RM-reeks per oefening uit engine.computeStrengthTrends, tot en met de
// datum van deze workout: waarde van deze sessie en verschil met de vorige.
async function _wpLoadProgress(sm) {
  const el = document.getElementById('wpProgress');
  if (!el) return;
  const day = (sm.workoutDate || '').slice(0, 10);
  let series = [];
  try { series = (await api('/api/charts/strength-trends')).e1rmSeries || []; } catch {}
  const names = new Set((sm.perExercise || []).filter(e => e.sets.length).map(e => e.name));
  const rows = series.filter(t => names.has(t.exercise)).map(t => {
    const upto = t.sessions.filter(s => s.date <= day);
    const last = upto[upto.length - 1];
    return last && last.date === day && upto.length >= 2 ? { t, upto, last, prev: upto[upto.length - 2] } : null;
  }).filter(Boolean);
  const c = document.getElementById('wpProgress');
  if (!c) return;
  if (!rows.length) {
    c.innerHTML = '<div class="pl-empty">Nog geen eerdere sessies om mee te vergelijken.</div>';
    return;
  }
  c.innerHTML = rows.map(({ t, upto, last, prev }) => {
    const delta = last.e1rm - prev.e1rm;
    const tone = delta > 0 ? ' pf-chip--ok' : delta < 0 ? ' pf-chip--bad' : '';
    const recent = upto.slice(-6);
    const lo = Math.min(...recent.map(s => s.e1rm)) * 0.9, hi = Math.max(...recent.map(s => s.e1rm)) || 1;
    const bars = recent.map((s, i) =>
      '<span class="wp-prog-bar' + (i === recent.length - 1 ? ' is-last' : '') + '" style="height:' + Math.max(6, Math.round((s.e1rm - lo) / Math.max(1, hi - lo) * 36)) + 'px" title="' + _plDate(s.date) + ': ' + s.e1rm + ' kg"></span>').join('');
    return '<div class="wp-prog"><div class="wp-prog-name">' + _plEsc(t.exercise) + '</div><div class="wp-prog-row">' +
      '<div class="wp-prog-bars" role="img" aria-label="e1RM laatste ' + recent.length + ' sessies">' + bars + '</div>' +
      '<div><div class="wp-prog-val">' + _wpKg(Math.round(last.e1rm * 10) / 10) + '<small>kg</small></div>' +
      '<span class="pf-chip pf-chip--sm' + tone + '">' + (delta > 0 ? '+' : delta < 0 ? '−' : '±') + _wpKg(Math.round(Math.abs(delta) * 10) / 10) + ' kg tegen ' + _plDate(prev.date) + '</span></div></div></div>';
  }).join('') + '<p class="pl-note">Beste set per sessie, Epley. Alleen oefeningen met een gemiddeld repbereik tot 12.</p>';
}

// Coachkaart: alleen wat nergens anders op de pagina staat. Vergelijking met de
// vorige keer dezelfde routine, weekvolume tegen de richtwaarde, volgende
// krachtsessie en één advies, allemaal uit engine.workoutCoachContext.
// Oordeelkop zonder AI (G10): zwaar = progressie tegen de vorige keer dezelfde
// routine (engine.workoutCoachContext), licht = wat de beenbelasting voor de fiets
// betekent (engine.computeLegLoad). Geen getallen: die staan in de tegels en de coachkaart.
const WP_LEG_ADJ = { moderate: 'Matige', heavy: 'Zware', very_heavy: 'Zeer zware' };
function _wpVerdict(sm) {
  const c = sm.coach, leg = sm.legLoad || {};
  const names = list => list.length <= 2 ? list.map(e => e.name).join(' en ') : null;
  let heavy = 'Krachtsessie gelogd';
  if (c && c.previous && c.exercises.length) {
    const pr = c.exercises.filter(e => e.pr);
    const stalled = c.exercises.filter(e => !e.pr && e.stalled);
    const up = c.exercises.filter(e => !e.pr && !e.stalled && e.status !== 'nieuw' && !e.withinNoise && e.e1rmDelta > 0);
    const down = c.exercises.filter(e => !e.pr && !e.stalled && e.status !== 'nieuw' && !e.withinNoise && e.e1rmDelta < 0);
    if (pr.length) heavy = names(pr) ? 'PR op ' + names(pr) : 'PR\'s op meerdere oefeningen';
    else if (up.length && !down.length) heavy = 'Sterker dan vorige keer';
    else if (down.length && !up.length) heavy = 'Zwakker dan vorige keer';
    else if (stalled.length) heavy = names(stalled) ? 'Stilstand op ' + names(stalled) : 'Stilstand op meerdere oefeningen';
    else if (up.length) heavy = 'Wisselend tegen vorige keer';
    else heavy = 'Op niveau van vorige keer';
  } else if (c && c.exercises && c.exercises.length) {
    heavy = 'Eerste keer deze routine';
  }
  let light;
  if (!(leg.countedSets > 0)) light = 'Geen beenwerk, de fiets blijft vrij.';
  else if (leg.loadClass === 'light') light = 'Lichte beenbelasting, geen fietsplafond.';
  else light = (WP_LEG_ADJ[leg.loadClass] || 'Merkbare') + ' beenbelasting, de fiets houdt een plafond.';
  return { heavy: heavy + '.', light };
}

function _wpCoachBlocks(c) {
  if (!c) return '';
  const fmt = v => vdNl(v, v % 1 ? 1 : 0);
  const row = (k, v) => '<div class="wp-co-row"><span class="wp-co-k">' + k + '</span><div class="wp-co-v">' + v + '</div></div>';
  const rows = [];

  const a = c.advice;
  if (a) {
    const what = a.kind === 'load'
      ? _wpKg(a.targetWeight) + ' kg, herhalingen mogen terugzakken'
      : _wpKg(a.targetWeight) + ' kg × ' + a.targetReps;
    const why = a.reason === 'stilstand' ? a.sameTopSet + ' keer op rij ' + _wpKg(a.weight) + ' kg × ' + a.reps
      : a.kind === 'load' ? _wpKg(a.weight) + ' kg × ' + a.reps + ' gehaald, tijd voor de volgende gewichtsstap'
      : 'nu ' + _wpKg(a.weight) + ' kg × ' + a.reps + ', één herhaling meer op je zwaarste set';
    rows.push(row('Volgende keer', '<b>' + _plEsc(a.exercise) + ': ' + what + '</b><small>' + why + '</small>'));
  }

  if (c.previous) {
    const notable = [], rest = [];
    c.exercises.forEach(e => {
      const n = _plEsc(e.name);
      if (e.pr) notable.push('<span class="pf-chip pf-chip--sm pf-chip--ok">' + n + ': PR</span>');
      else if (e.stalled) notable.push('<span class="pf-chip pf-chip--sm pf-chip--warn">' + n + ': ' + e.sameTopSet + '× zelfde topset</span>');
      else if (e.status === 'nieuw') notable.push('<span class="pf-chip pf-chip--sm">' + n + ': nieuw</span>');
      else if (!e.withinNoise) notable.push('<span class="pf-chip pf-chip--sm' + (e.e1rmDelta > 0 ? ' pf-chip--ok' : ' pf-chip--bad') + '">' + n + ': ' +
        (e.e1rmDelta > 0 ? '+' : '−') + fmt(Math.abs(e.e1rmDelta)) + ' kg</span>');
      else rest.push(e);
    });
    const restTxt = rest.length ? '<small>' + (notable.length ? 'De andere ' + rest.length : 'Alle ' + rest.length) +
      (rest.length === 1 ? ' oefening' : ' oefeningen') + ' binnen meetruis (e1RM minder dan 4,2% verschil)</small>' : '';
    rows.push(row('Tegen ' + _plDate(c.previous.date), (notable.length ? '<div class="wp-co-chips">' + notable.join('') + '</div>' : '') + restTxt));
  } else if (c.exercises.length) {
    rows.push(row('Vorige keer', '<small>Eerste keer deze routine, nog niets om mee te vergelijken.</small>'));
  }

  if (c.week) {
    const hit = c.week.regions.filter(r => r.sessionSets > 0);
    const bars = hit.map(r => '<div class="wp-co-wk"><span>' + r.label + '</span><span class="vd-t"><i style="width:' +
      Math.min(100, r.sets / c.week.target * 100) + '%"></i></span><span class="wp-co-n">' + fmt(r.sets) + '/' + c.week.target + '</span></div>').join('');
    const open = c.week.regions.filter(r => r.sessionSets === 0 && r.sets < c.week.target);
    const openTxt = open.length ? '<small>Nog onder ' + c.week.target + ': ' + open.map(r => r.label.toLowerCase() + ' ' + fmt(r.sets)).join(', ') + '</small>' : '';
    if (bars || openTxt) rows.push(row(PFTip.term('muscle_sets', 'Deze week'), bars + openTxt));
  }

  if (c.nextStrength) {
    const n = c.nextStrength;
    rows.push(row('Volgende sessie', _plEsc(n.title) + ', ' + _plDate(n.date) + ' <small>' + n.hoursAfter + ' uur na deze workout' +
      (n.sameRoutine && n.hoursAfter < 48 ? ', minder dan 48 uur voor dezelfde spieren' : '') + '</small>'));
  }

  if (c.allRpe10) {
    rows.push('<p class="wp-co-ask">Alle werksets staan op RPE 10. Was elke set echt tot falen, of log je zwaar als 10? Beenbelasting en advies rekenen met wat je logt.</p>');
  }
  return rows.length ? '<div class="wp-co">' + rows.join('') + '</div>' : '';
}

async function loadWorkoutAnalysis(hevyId) {
  const set = html => { const c = document.getElementById('ws-ai-content'); if (c) c.innerHTML = html; };
  try {
    const resp = await fetch('/api/hevy/workout/' + encodeURIComponent(hevyId) + '/analyse', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({})
    });
    const d = await resp.json();
    set(d.text ? _plEsc(d.text) : '<span class="wp-ai-wait">Analyse niet beschikbaar.</span>');
  } catch (e) {
    set('<span class="wp-ai-wait">Analyse niet beschikbaar.</span>');
  }
}

// ── Spierkaart en koppeling oefening ↔ spiergroep ──────────────────────────
// Kleur per spier uit engine.computeWorkoutMuscleVolume (gewogen werksets,
// primair 1, secundair 0,5). SVG-paden uit react-native-body-highlighter.
const _WS_HEVY_TO_SLUG = {
  chest: ['chest'], abdominals: ['abs'], obliques: ['obliques'], biceps: ['biceps'], triceps: ['triceps'],
  shoulders: ['deltoids'], forearms: ['forearm'], quadriceps: ['quadriceps'], adductors: ['adductors'],
  abductors: ['gluteal'], calves: ['calves'], glutes: ['gluteal'], hamstrings: ['hamstring'],
  lower_back: ['lower-back'], upper_back: ['trapezius'], traps: ['trapezius'], lats: ['upper-back'],
};
const _WS_NEUTRAL = new Set(['head', 'hair', 'neck', 'hands', 'feet', 'ankles', 'knees', 'tibialis']);

function _wpRenderBody(mv) {
  const el = document.getElementById('wpBody');
  if (!el) return;
  const front = window.BODY_FRONT || [], back = window.BODY_BACK || [];
  const dist = mv?.distribution || {};
  if (!front.length || !Object.keys(dist).length) { el.hidden = true; return; }
  const slugLoad = {};
  for (const [m, v] of Object.entries(dist)) (_WS_HEVY_TO_SLUG[m] || []).forEach(sl => { slugLoad[sl] = (slugLoad[sl] || 0) + v; });
  const max = Math.max(0.001, ...Object.values(slugLoad));
  const attrs = slug => {
    if (_WS_NEUTRAL.has(slug)) return 'class="wp-bm-base"';
    const f = (slugLoad[slug] || 0) / max;
    return 'data-slug="' + slug + '" class="wp-bm-m' + (f > 0 ? ' is-on' : '') + '"' + (f > 0 ? ' style="fill-opacity:' + (0.25 + f * 0.75).toFixed(2) + '"' : '');
  };
  let paths = '';
  [...front, ...back].forEach(m => { const a = attrs(m.slug); m.paths.forEach(d => { paths += '<path ' + a + ' d="' + d + '"/>'; }); });
  el.innerHTML = '<svg viewBox="0 40 1448 1408" role="img" aria-label="Belaste spieren, voor- en achterkant">' +
    '<text x="362" y="80" text-anchor="middle">Voor</text><text x="1086" y="80" text-anchor="middle">Achter</text>' + paths + '</svg>';
}

// Koppelt oefeningen, kaartregio's en spiergroeprijen. Muis: aanwijzen licht op.
// Tik of Enter: vastzetten, nogmaals tikken of ernaast tikken laat los.
function _wpLink(sm) {
  const root = document.querySelector('#activity-page .wp');
  if (!root) return;
  const byMuscle = sm.muscleVolume?.byMuscle || {};
  const exSlugs = {}, slugEx = {}, regionEx = {}, exRegions = {};
  for (const [m, list] of Object.entries(byMuscle)) {
    for (const it of list) {
      for (const sl of (_WS_HEVY_TO_SLUG[m] || [])) {
        const cur = (exSlugs[it.exercise] ||= {});
        if (cur[sl] !== 'primary') cur[sl] = it.role;
        (slugEx[sl] ||= new Set()).add(it.exercise);
      }
    }
  }
  (sm.muscleRegions?.regions || []).forEach(r => r.exercises.forEach(e => {
    (regionEx[r.key] ||= new Set()).add(e.title);
    (exRegions[e.title] ||= new Set()).add(r.key);
  }));

  const clear = () => {
    root.classList.remove('wp-linking');
    root.querySelectorAll('.is-lit, .is-lit2').forEach(n => n.classList.remove('is-lit', 'is-lit2'));
  };
  const light = (exs, slugs, regions) => {
    clear();
    root.classList.add('wp-linking');
    exs.forEach(t => root.querySelectorAll('.wp-ex').forEach(n => { if (n.dataset.ex === t) n.classList.add('is-lit'); }));
    Object.entries(slugs).forEach(([sl, role]) => root.querySelectorAll('path[data-slug="' + sl + '"]').forEach(p => p.classList.add(role === 'primary' ? 'is-lit' : 'is-lit2')));
    regions.forEach(k => root.querySelector('.vd-reg[data-region="' + k + '"]')?.classList.add('is-lit'));
  };
  const fromEx = t => light([t], exSlugs[t] || {}, [...(exRegions[t] || [])]);
  const fromSlug = sl => {
    const exs = [...(slugEx[sl] || [])];
    light(exs, { [sl]: 'primary' }, [...new Set(exs.flatMap(t => [...(exRegions[t] || [])]))].filter(k => [...(regionEx[k] || [])].some(t => exs.includes(t))));
  };
  const fromRegion = k => {
    const exs = [...(regionEx[k] || [])], slugs = {};
    exs.forEach(t => Object.entries(exSlugs[t] || {}).forEach(([sl, role]) => { if (slugs[sl] !== 'primary') slugs[sl] = role; }));
    light(exs, slugs, [k]);
  };
  const target = e => {
    const ex = e.target.closest('.wp-ex'); if (ex) return () => fromEx(ex.dataset.ex);
    const p = e.target.closest('path[data-slug].is-on'); if (p) return () => fromSlug(p.dataset.slug);
    const r = e.target.closest('.vd-reg[data-region]'); if (r) return () => fromRegion(r.dataset.region);
    return null;
  };
  let pinned = null;
  root.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse' || pinned) return; const f = target(e); if (f) f(); });
  root.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse' || pinned) return;
    if (!e.relatedTarget || !target({ target: e.relatedTarget })) clear();
  });
  root.addEventListener('click', e => {
    if (e.target.closest('summary') || e.target.closest('.pf-term')) return; // uitklappen en tooltips houden hun eigen gedrag
    const node = e.target.closest('.wp-ex, path[data-slug].is-on');
    if (!node || node === pinned) { pinned = null; clear(); return; }
    pinned = node; target(e)();
  });
  root.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const ex = e.target.closest('.wp-ex'); if (!ex) return;
    e.preventDefault();
    if (pinned === ex) { pinned = null; clear(); } else { pinned = ex; fromEx(ex.dataset.ex); }
  });
}

function renderActivityMmpChart(detail) {
  const el = document.getElementById('admMmpChart');
  if (!el) return;
  const actPts  = detail.activityMmpCurve;
  const bestPts = detail.bestMmpCurve;
  if (!actPts?.length) {
    el.innerHTML = '<div style="color:var(--muted);font-size:12px">Geen vermogensdata beschikbaar voor curve.</div>';
    return;
  }
  el.innerHTML = '<canvas id="chartAdmMmp" height="100"></canvas><div id="admMmpMeta" style="font-size:10px;color:var(--muted);margin-top:4px"></div>';
  const gridColor = 'rgba(255,255,255,0.06)', tickColor = '#666';
  makeChart('chartAdmMmp', {
    type: 'line',
    data: {
      labels: actPts.map(p => formatDur(p.dur)),
      datasets: [
        { label: 'Deze rit', data: actPts.map(p => p.watts),
          borderColor: '#f97316', backgroundColor: '#f9731612',
          borderWidth: 2, pointRadius: 0, tension: 0.2, fill: true, spanGaps: true },
        { label: '90d best', data: (bestPts||[]).map(p => p.watts),
          borderColor: '#555', borderWidth: 1.5, pointRadius: 0,
          tension: 0.2, borderDash: [4,4], spanGaps: true }
      ]
    },
    options: {
      responsive: true,
      onClick: (evt, elements, chart) => {
        const els = chart.getElementsAtEventForMode(evt, 'nearest', { intersect: false }, true);
        if (!els.length || els[0].datasetIndex !== 1) return;
        const p = bestPts?.[els[0].index];
        if (p?.activityId) navigateToActivity(p.activityId);
      },
      onHover: (evt, els) => {
        if (evt.native?.target) evt.native.target.style.cursor = els.length ? 'pointer' : 'default';
      },
      plugins: {
        legend: { labels: { color: '#aaa', font: { size: 10 } } },
        tooltip: {
          mode: 'index', intersect: false,
          callbacks: {
            title: ctx => formatDur(actPts[ctx[0]?.dataIndex]?.dur || 0),
            label: ctx => {
              if (ctx.datasetIndex === 0) return 'Deze rit: ' + (ctx.parsed.y ?? '–') + 'W';
              const p = bestPts?.[ctx.dataIndex];
              const lines = ['90d best: ' + (p?.watts ?? '–') + 'W'];
              if (p?.name) lines.push('📍 ' + p.name + ' (' + p.date + ')');
              return lines;
            }
          }
        }
      },
      scales: {
        x: { grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 10 }, maxTicksLimit: 10 } },
        y: { grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 10 } }, title: { display: true, text: 'Watt', color: tickColor, font: { size: 10 } } }
      }
    }
  });
  if (document.getElementById('admMmpMeta') && bestPts?.length) {
    const bestCount = bestPts.filter(p => p.watts).length;
    document.getElementById('admMmpMeta').textContent = bestCount > 0 ? '90-dagen best beschikbaar · klik op grijze lijn om te navigeren' : '90-dagen best: nog geen data (druk Berekenen op Trends-tab)';
  }
}

// (openActivityDetail replaced by renderActivityPage above)
// Kept as no-op for any external references
function openActivityDetail(stravaId) { navigateToActivity(stravaId); }


function admDrawHistBar(svgEl, bins, colorFn, labelFn) {
  const W = svgEl.getBoundingClientRect().width || svgEl.parentElement?.offsetWidth || 320;
  const H = 130;
  svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svgEl.innerHTML = '';
  const maxVal = Math.max(...bins.map(b => b.count), 1);
  const padL = 6, padR = 6, padT = 6, padB = 22;
  const dW = W - padL - padR;
  const dH = H - padT - padB;
  const bw = dW / bins.length;
  bins.forEach((bin, i) => {
    const barH = (bin.count / maxVal) * dH;
    const x = padL + i * bw;
    const y = padT + dH - barH;
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', x + 1); rect.setAttribute('y', y);
    rect.setAttribute('width', Math.max(bw - 2, 1)); rect.setAttribute('height', barH);
    rect.setAttribute('fill', colorFn(bin, i)); rect.setAttribute('rx', 2);
    svgEl.appendChild(rect);
    if (bin.secs !== undefined && barH >= 8) {
      const tl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      tl.setAttribute('x', x + bw / 2); tl.setAttribute('y', y - 3);
      tl.setAttribute('text-anchor', 'middle'); tl.setAttribute('font-size', '9');
      tl.setAttribute('fill', 'rgba(255,255,255,0.6)'); tl.textContent = admFmtSecs(bin.secs);
      svgEl.appendChild(tl);
    }
    if (i % Math.max(1, Math.ceil(bins.length / 6)) === 0 || i === bins.length - 1) {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', x + bw / 2); t.setAttribute('y', H - 4);
      t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '9');
      t.setAttribute('fill', '#6B7280'); t.textContent = labelFn(bin, i);
      svgEl.appendChild(t);
    }
  });
}

function admFmtSecs(s) {
  if (s < 60) return Math.round(s) + 's';
  const m = Math.floor(s / 60), sec = Math.round(s % 60);
  return sec > 0 ? m + 'm' + String(sec).padStart(2, '0') + 's' : m + 'min';
}

function admZoneLegend(svgId, zones, unit, pctPerZone) {
  const el = document.getElementById(svgId);
  if (!el) return;
  const existing = el.nextElementSibling;
  if (existing?.classList.contains('adm-zone-legend-row')) existing.remove();
  const row = document.createElement('div');
  row.className = 'adm-zone-legend-row';
  zones.forEach((z, i) => {
    const hiStr = z.hi !== null ? z.hi : '∞';
    const pct = pctPerZone ? ' · ' + pctPerZone[i] + '%' : '';
    const span = document.createElement('span');
    span.className = 'adm-zone-legend-item';
    span.innerHTML = '<span class="adm-pill-dot" style="--pill-color:' +
      z.color + '"></span>' + z.label + ' ' + z.lo + '–' + hiStr + unit + pct;
    row.appendChild(span);
  });
  el.after(row);
}

function admRenderDistributies(d, ftp) {
  const hasPower = d.powerTimeline?.length > 1;
  // Hartslagzones op LTHR (Friel) uit de detail-API (engine.hrZoneBounds, fiets of
  // loop naar sporttype). Zonder LTHR geen hartslagzones, bewust geen HRmax-terugval.
  const hB = Array.isArray(d.hrZoneBounds) && d.hrZoneBounds.length === 4 ? d.hrZoneBounds : null;
  const hasHR    = d.hrTimeline?.length > 1 && !!hB;
  const hasCad   = d.cadenceTimeline?.length > 1;
  const hasSpd   = d.velocityTimeline?.length > 1;

  document.getElementById('adm-sect-power-hist').style.display = hasPower ? '' : 'none';
  document.getElementById('adm-sect-hr-hist').style.display    = hasHR    ? '' : 'none';
  document.getElementById('adm-sect-cad-hist').style.display   = hasCad   ? '' : 'none';
  document.getElementById('adm-sect-spd-hist').style.display   = hasSpd   ? '' : 'none';

  const noData = document.getElementById('adm-dist-nodata');
  if (noData) noData.style.display = (!hasPower && !hasHR && !hasCad && !hasSpd) ? '' : 'none';
  if (!hasPower && !hasHR && !hasCad && !hasSpd) return;

  const pZ = powerZonePct(window._admSettings).map(v => v / 100);
  const pwrZones = [
    { label:'Z1', lo:0,                     hi:Math.round(pZ[0]*ftp), color:ADM_ZONE_COLORS[0] },
    { label:'Z2', lo:Math.round(pZ[0]*ftp), hi:Math.round(pZ[1]*ftp), color:ADM_ZONE_COLORS[1] },
    { label:'Z3', lo:Math.round(pZ[1]*ftp), hi:Math.round(pZ[2]*ftp), color:ADM_ZONE_COLORS[2] },
    { label:'Z4', lo:Math.round(pZ[2]*ftp), hi:Math.round(pZ[3]*ftp), color:ADM_ZONE_COLORS[3] },
    { label:'Z5', lo:Math.round(pZ[3]*ftp), hi:null,                  color:ADM_ZONE_COLORS[4] },
  ];
  const hrZones = hB ? [
    { label:'Z1', lo:0,     hi:hB[0], color:ADM_ZONE_COLORS[0] },
    { label:'Z2', lo:hB[0], hi:hB[1], color:ADM_ZONE_COLORS[1] },
    { label:'Z3', lo:hB[1], hi:hB[2], color:ADM_ZONE_COLORS[2] },
    { label:'Z4', lo:hB[2], hi:hB[3], color:ADM_ZONE_COLORS[3] },
    { label:'Z5', lo:hB[3], hi:null,  color:ADM_ZONE_COLORS[4] },
  ] : null;
  const zonePctThresh = pZ;

  if (hasPower && !ftp) {
    document.getElementById('adm-power-hist').outerHTML = '<p class="adm-no-data">Zonder FTP geen vermogenszones. <a href="/instellingen" style="color:var(--accent)">Vul je FTP in bij Instellingen</a></p>';
  } else if (hasPower) {
    const powerSvg = document.getElementById('adm-power-hist');
    const counts = [0, 0, 0, 0, 0];
    d.powerTimeline.forEach(p => {
      const r = p.w / ftp;
      const zi = r < zonePctThresh[0] ? 0 : r < zonePctThresh[1] ? 1 : r < zonePctThresh[2] ? 2 : r < zonePctThresh[3] ? 3 : 4;
      counts[zi]++;
    });
    const total = counts.reduce((s, c) => s + c, 0) || 1;
    const powerZonePct = counts.map(c => Math.round(c / total * 1000) / 10);
    admDrawHistBar(powerSvg, counts.map((c, i) => ({ count: c, label: 'Z' + (i + 1), secs: c * 1 })),
      (_, i) => ADM_ZONE_COLORS[i], b => b.label);
    admZoneLegend('adm-power-hist', pwrZones, 'W', powerZonePct);
  }

  if (hasHR) {
    const hrSvg = document.getElementById('adm-hr-hist');
    const counts = [0, 0, 0, 0, 0];
    d.hrTimeline.forEach(p => {
      const zi = p.hr < hB[0] ? 0 : p.hr < hB[1] ? 1 : p.hr < hB[2] ? 2 : p.hr < hB[3] ? 3 : 4;
      counts[zi]++;
    });
    const total = counts.reduce((s, c) => s + c, 0) || 1;
    const hrZonePct = counts.map(c => Math.round(c / total * 1000) / 10);
    admDrawHistBar(hrSvg, counts.map((c, i) => ({ count: c, label: 'Z' + (i + 1), secs: c * 5 })),
      (_, i) => ADM_ZONE_COLORS[i], b => b.label);
    admZoneLegend('adm-hr-hist', hrZones, 'bpm', hrZonePct);
  }

  if (hasCad) {
    const cadSvg = document.getElementById('adm-dist-cadence-svg');
    const vals = d.cadenceTimeline.map(p => p.c).filter(c => c > 20 && c < 200);
    if (vals.length) {
      const lo = Math.floor(Math.min(...vals) / 5) * 5;
      const hi = Math.ceil(Math.max(...vals) / 5) * 5;
      const n = Math.max(1, Math.min(20, Math.ceil((hi - lo) / 5)));
      const step = (hi - lo) / n || 1;
      const bins = Array.from({ length: n }, (_, i) => ({ lo: lo + i * step, count: 0 }));
      vals.forEach(v => { const i = Math.min(n - 1, Math.floor((v - lo) / step)); if (i >= 0) bins[i].count++; });
      bins.forEach(b => { b.secs = b.count * 5; });
      admDrawHistBar(cadSvg, bins, () => '#F59E0B', b => Math.round(b.lo));
    }
  }

  if (hasSpd) {
    const spdSvg = document.getElementById('adm-dist-speed-svg');
    const vals = d.velocityTimeline.map(p => p.v).filter(v => v > 0);
    if (vals.length) {
      const lo = Math.floor(Math.min(...vals));
      const hi = Math.ceil(Math.max(...vals));
      const n = Math.max(1, Math.min(20, hi - lo + 1));
      const step = (hi - lo) / n || 1;
      const bins = Array.from({ length: n }, (_, i) => ({ lo: lo + i * step, count: 0 }));
      vals.forEach(v => { const i = Math.min(n - 1, Math.floor((v - lo) / step)); if (i >= 0) bins[i].count++; });
      bins.forEach(b => { b.secs = b.count * 1; });
      admDrawHistBar(spdSvg, bins, () => '#10B981', b => Math.round(b.lo));
    }
  }
}

function admRenderAnalyse(d, ftp) {
  const hasScatter  = d.powerTimeline?.length > 1 && d.hrTimeline?.length > 1;
  const hasDrift    = d.powerTimeline?.length > 1 && d.hrTimeline?.length > 1;
  const hasQuadrant = d.powerTimeline?.length > 1 && d.cadenceTimeline?.length > 1;

  document.getElementById('adm-sect-scatter').style.display  = hasScatter  ? '' : 'none';
  document.getElementById('adm-sect-drift').style.display    = hasDrift    ? '' : 'none';
  document.getElementById('adm-sect-quadrant').style.display = hasQuadrant ? '' : 'none';

  const noData2 = document.getElementById('adm-analyse-nodata');
  if (noData2) noData2.style.display = (!hasScatter && !hasDrift && !hasQuadrant) ? '' : 'none';
  if (!hasScatter && !hasDrift && !hasQuadrant) return;

  // Power–HR scatter
  const scatterCanvas = document.getElementById('adm-scatter-canvas');
  if (scatterCanvas && d.powerTimeline?.length && d.hrTimeline?.length) {
    const cw = scatterCanvas.clientWidth || 400;
    scatterCanvas.width = cw; scatterCanvas.height = 200;
    const ctx = scatterCanvas.getContext('2d');
    ctx.clearRect(0, 0, cw, 200);
    const pL = 36, pR = 16, pT = 12, pB = 28;
    const dW = cw - pL - pR, dH = 200 - pT - pB;
    const pairs = [];
    let j = 0;
    for (const p of d.powerTimeline) {
      while (j + 1 < d.hrTimeline.length && Math.abs(d.hrTimeline[j + 1].t - p.t) <= Math.abs(d.hrTimeline[j].t - p.t)) j++;
      if (d.hrTimeline[j] && Math.abs(d.hrTimeline[j].t - p.t) < 60) pairs.push({ w: p.w, hr: d.hrTimeline[j].hr });
    }
    if (pairs.length) {
      const maxW = Math.max(...pairs.map(p => p.w), ftp * 1.1);
      const minHR = Math.min(...pairs.map(p => p.hr)) - 5;
      const maxHR = Math.max(...pairs.map(p => p.hr)) + 5;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = pT + (i / 4) * dH;
        ctx.beginPath(); ctx.moveTo(pL, y); ctx.lineTo(pL + dW, y); ctx.stroke();
        ctx.fillStyle = '#6B7280'; ctx.font = '8px sans-serif'; ctx.textAlign = 'right';
        ctx.fillText(Math.round(maxHR - (i / 4) * (maxHR - minHR)), pL - 2, y + 3);
      }
      if (ftp) {
        const ftpX = pL + (ftp / maxW) * dW;
        ctx.strokeStyle = 'rgba(239,68,68,0.3)'; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(ftpX, pT); ctx.lineTo(ftpX, pT + dH); ctx.stroke();
        ctx.setLineDash([]);
      }
      pairs.forEach(p => {
        const x = pL + (p.w / maxW) * dW;
        const y = pT + ((maxHR - p.hr) / (maxHR - minHR)) * dH;
        const r = p.w / ftp;
        const zi = r < 0.55 ? 0 : r < 0.75 ? 1 : r < 0.90 ? 2 : r < 1.05 ? 3 : 4;
        ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fillStyle = ftp ? ADM_ZONE_COLORS[zi] + '99' : 'rgba(59,130,246,0.6)'; ctx.fill();
      });
      ctx.fillStyle = '#6B7280'; ctx.font = '8px sans-serif'; ctx.textAlign = 'center';
      [0, 0.25, 0.5, 0.75, 1.0].forEach(pct => {
        ctx.fillText(Math.round(pct * maxW) + 'W', pL + pct * dW, pT + dH + 14);
      });
    }
  }

  // HR drift
  const driftSvg = document.getElementById('adm-drift-svg');
  if (driftSvg && d.hrTimeline?.length > 10) {
    const W = driftSvg.getBoundingClientRect().width || driftSvg.parentElement?.offsetWidth || 400;
    const H = 120;
    driftSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    driftSvg.innerHTML = '';
    const pts = d.hrTimeline;
    const minHR = Math.min(...pts.map(p => p.hr));
    const maxHR = Math.max(...pts.map(p => p.hr));
    const maxT = pts[pts.length - 1].t;
    const pL = 32, pR = 8, pT = 8, pB = 20;
    const dW = W - pL - pR, dH = H - pT - pB;
    const toX = t => pL + (t / maxT) * dW;
    const toY = hr => pT + ((maxHR - hr) / Math.max(maxHR - minHR, 1)) * dH;
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    poly.setAttribute('points', renderSample(pts, dW).map(p => toX(p.t) + ',' + toY(p.hr)).join(' '));
    poly.setAttribute('fill', 'none'); poly.setAttribute('stroke', '#EF4444');
    poly.setAttribute('stroke-width', '1.5'); poly.setAttribute('opacity', '0.8');
    driftSvg.appendChild(poly);
    const half = Math.floor(pts.length / 2);
    const avgF = Math.round(pts.slice(0, half).reduce((s, p) => s + p.hr, 0) / half);
    const avgS = Math.round(pts.slice(half).reduce((s, p) => s + p.hr, 0) / (pts.length - half));
    const tl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    tl.setAttribute('x1', toX(0)); tl.setAttribute('y1', toY(avgF));
    tl.setAttribute('x2', toX(maxT)); tl.setAttribute('y2', toY(avgS));
    tl.setAttribute('stroke', 'rgba(239,68,68,0.4)'); tl.setAttribute('stroke-width', '1');
    tl.setAttribute('stroke-dasharray', '4,4');
    driftSvg.appendChild(tl);
    const lbl = (txt, x, y, anchor) => {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', x); t.setAttribute('y', y);
      t.setAttribute('text-anchor', anchor || 'start');
      t.setAttribute('font-size', '9'); t.setAttribute('fill', '#9CA3AF');
      t.textContent = txt; driftSvg.appendChild(t);
    };
    lbl(avgF + ' bpm', pL + 2, toY(avgF) - 3);
    lbl(avgS + ' bpm', W - pR - 2, toY(avgS) - 3, 'end');
    lbl(maxHR + '', pL - 2, pT + 8, 'end');
    lbl(minHR + '', pL - 2, pT + dH, 'end');
  }

  // Power × cadence density heatmap
  const quadCanvas = document.getElementById('adm-quadrant-canvas');
  if (quadCanvas && d.powerTimeline?.length && d.cadenceTimeline?.length) {
    const cw = quadCanvas.clientWidth || 400;
    quadCanvas.width = cw; quadCanvas.height = 200;
    const ctx = quadCanvas.getContext('2d');
    ctx.clearRect(0, 0, cw, 200);
    const pL = 36, pR = 16, pT = 12, pB = 28;
    const dW = cw - pL - pR, dH = 200 - pT - pB;
    const pairs = [];
    let j = 0;
    for (const p of d.powerTimeline) {
      while (j + 1 < d.cadenceTimeline.length && Math.abs(d.cadenceTimeline[j + 1].t - p.t) <= Math.abs(d.cadenceTimeline[j].t - p.t)) j++;
      if (d.cadenceTimeline[j] && Math.abs(d.cadenceTimeline[j].t - p.t) < 60) pairs.push({ w: p.w, c: d.cadenceTimeline[j].c });
    }
    const valid = pairs.filter(p => p.c > 20 && p.c < 200);
    if (valid.length) {
      const maxW = Math.max(...valid.map(p => p.w), ftp * 1.1);
      const minC = Math.min(...valid.map(p => p.c));
      const maxC = Math.max(...valid.map(p => p.c));
      const GRID = 20;
      const density = Array.from({ length: GRID }, () => new Array(GRID).fill(0));
      valid.forEach(p => {
        const xi = Math.min(GRID - 1, Math.floor((p.w / maxW) * GRID));
        const yi = Math.min(GRID - 1, Math.floor(((maxC - p.c) / Math.max(maxC - minC, 1)) * GRID));
        density[yi][xi]++;
      });
      const maxD = Math.max(...density.flat(), 1);
      const cw2 = dW / GRID, ch2 = dH / GRID;
      density.forEach((row, yi) => row.forEach((val, xi) => {
        if (!val) return;
        ctx.fillStyle = `rgba(59,130,246,${Math.min(0.9, val / maxD)})`;
        ctx.fillRect(pL + xi * cw2, pT + yi * ch2, cw2, ch2);
      }));
      if (ftp) {
        const ftpX = pL + (ftp / maxW) * dW;
        ctx.strokeStyle = 'rgba(239,68,68,0.5)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(ftpX, pT); ctx.lineTo(ftpX, pT + dH); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = '#6B7280'; ctx.font = '8px sans-serif'; ctx.textAlign = 'center';
      [0, 0.5, 1.0].forEach(pct => ctx.fillText(Math.round(pct * maxW) + 'W', pL + pct * dW, pT + dH + 14));
      ctx.textAlign = 'right';
      ctx.fillText(maxC + ' rpm', pL - 2, pT + 10);
      ctx.fillText(minC + ' rpm', pL - 2, pT + dH);
    }
  }
}

async function loadActivityAnalysis(stravaId) {
  const container = document.getElementById('adm-ai-content');
  if (!container) return;
  container.innerHTML = '<span style="font-size:13px;opacity:0.6">Analyseren...</span>';
  try {
    const resp = await fetch('/api/activity/' + stravaId + '/analyse', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ computed: window._admComputedMetrics || {} })
    });
    const d    = await resp.json();
    const aiContainer = document.getElementById('adm-ai-content');
    if (!aiContainer) return;
    aiContainer.innerHTML = '<div class="adm-ai-text">' + (d.text || 'Analyse niet beschikbaar.') + '</div>';
    if (d.text) {
      const coachBtn = document.createElement('button');
      coachBtn.className = 'ap-coach-link';
      coachBtn.textContent = 'Verdiep in Coach →';
      coachBtn.onclick = () => {
        const actId = stravaId;
        _coTopicId = Number(actId);
        _coachReturnContext = { label: 'Activiteit', action: () => navigateToActivity(actId) };
        renderActivityBack();
        setTimeout(() => showTab('analyse', document.querySelector('.nav-item[onclick*="analyse"]')), 50);
      };
      aiContainer.appendChild(coachBtn);
    }
  } catch(e) {
    const aiContainer = document.getElementById('adm-ai-content');
    if (aiContainer) aiContainer.innerHTML = '<span style="font-size:13px;opacity:0.6">Fout bij laden.</span>';
  }
}

// ── Greeting ──────────────────────────────────────────────────────────────────
function renderGreeting() {
  const now = new Date();
  const h = now.getHours();
  const groet = h < 6 ? 'Goedenacht' : h < 12 ? 'Goedemorgen' : h < 18 ? 'Goedemiddag' : 'Goedenavond';
  const naam = (S.athlete && S.athlete.firstname) ? S.athlete.firstname : 'Pieter';
  const titleEl = document.getElementById('greetingTitle');
  if (titleEl) titleEl.innerHTML = `${groet}<em>, ${naam}</em>`;
  const dateEl = document.getElementById('greetingDate');
  if (dateEl) dateEl.textContent = now.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
}

// ── Theme & branding ──────────────────────────────────────────────────────────
function toggleTheme() {
  const root = document.documentElement;
  const isDark = root.getAttribute('data-theme') === 'dark';
  if (isDark) { root.removeAttribute('data-theme'); try { localStorage.setItem('pf-theme', 'light'); } catch(e){} }
  else { root.setAttribute('data-theme', 'dark'); try { localStorage.setItem('pf-theme', 'dark'); } catch(e){} }
  const icon = document.getElementById('themeToggleIcon');
  if (icon) icon.textContent = root.getAttribute('data-theme') === 'dark' ? '☀' : '☾';
  if (typeof Chart !== 'undefined' && S._chartsLoaded) { S._chartsLoaded = false; if (currentTab === 'voortgang') { S._chartsLoaded = true; loadCharts(); } }
}

// ── Bronnen (B3) ──────────────────────────────────────────────────────────────
// Status per bron komt uit GET /api/bronnen (bronnen.js op de server rekent
// versheid en gevolg); public/js/bronnen-view.js maakt er zinnen van.
async function loadBronnen() {
  try {
    S.bronnen = await api('/api/bronnen');
  } catch (e) {
    S.bronnen = { fout: e.message };
  }
  renderBronnen();
  renderVdBron();
}

function renderVdBron() {
  const el = document.getElementById('vdBron');
  if (!el) return;
  const st = PFBronnen.vandaagStatus(S.bronnen?.bronnen);
  if (!st) { el.innerHTML = ''; return; }
  el.innerHTML = st.probleem
    ? `<a class="pf-chip pf-chip--${st.toon} vd-bron is-bad" href="/instellingen#bronnen" onclick="return openBronnen()"><i></i>${_plEsc(st.tekst)}<span aria-hidden="true">›</span></a>`
    : `<a class="vd-bron" href="/instellingen#bronnen" onclick="return openBronnen()">${_plEsc(st.tekst)}</a>`;
}

function openBronnen(id = 'bronnen') {
  showTab('instellingen');
  const el = document.getElementById(id);
  if (el) {
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  }
  return false;
}

function renderBronnen() {
  const cards = document.getElementById('stBronCards');
  if (!cards) return;
  const data = S.bronnen;
  const verdict = document.getElementById('stBronVerdict');
  if (!data) return;
  if (data.fout) {
    verdict.textContent = 'Bronnenstatus niet geladen: ' + data.fout;
    cards.innerHTML = '';
    document.getElementById('stBronLog').innerHTML = '';
    return;
  }
  const now = Date.parse(data.berekendOp) || Date.now();
  const W = v => PFBronnen.wanneer(v, now);
  const o = PFBronnen.oordeel(data.bronnen);
  verdict.innerHTML = `<b class="is-${o.toon}">${_plEsc(o.titel)}</b> ${_plEsc(o.sub)}`;
  const row = (k, v) => v ? `<div class="st-bron-row"><span>${k}</span><span>${_plEsc(v)}</span></div>` : '';
  const actie = b => {
    if (b.synchroniseerbaar) return `<button type="button" class="pf-btn-soft" onclick="syncBronnen('${b.id}', this)">${b.laatsteFout?.actueel ? 'Opnieuw proberen' : 'Nu synchroniseren'}</button>`;
    if (b.id === 'gewicht') return `<button type="button" class="pf-btn-soft" onclick="document.getElementById('weightFileIn').click()">CSV importeren</button>`;
    if (b.id === 'slaap') return `<button type="button" class="pf-btn-soft" onclick="showTab('overview')">Naar Vandaag</button>`;
    if (b.id === 'voeding') return `<button type="button" class="pf-btn-soft" onclick="showTab('nutrition')">Naar Voeding</button>`;
    return '';
  };
  cards.innerHTML = data.bronnen.map(b => {
    const c = PFBronnen.chip(b);
    const binnen = W(b.laatstBinnen) || W(b.nieuwsteData);
    const dagVan = t => (t || '').replace(/ \d\d:\d\d$/, '');
    const nieuwste = b.nieuwsteData && b.laatstBinnen && dagVan(W(b.nieuwsteData)) !== dagVan(binnen) ? 'Nieuwste data: ' + W(b.nieuwsteData) : '';
    const fout = b.laatsteFout
      ? (b.laatsteFout.actueel
        ? `<div class="st-bron-err"><b>${_plEsc(W(b.laatsteFout.tijd) || '')}</b> ${_plEsc(b.laatsteFout.melding || 'Onbekende fout')}</div>`
        : row('Laatste fout', (W(b.laatsteFout.tijd) || '') + ', daarna gelukt'))
      : '';
    const reden = b.reden && !b.laatsteFout?.actueel ? `<div class="st-bron-err">${_plEsc(b.reden)}</div>` : '';
    const minder = b.minderBetrouwbaar?.length
      ? `<div class="st-bron-risk"><b>Minder betrouwbaar: ${_plEsc(b.minderBetrouwbaar.join(', '))}</b>${b.gevolg ? ' ' + _plEsc(b.gevolg) : ''}</div>` : '';
    const a = actie(b);
    return `<article class="st-bron-card${b.status === 'verouderd' ? ' is-warn' : ''}">
      <div class="st-bron-card-h"><h3>${_plEsc(b.label)}</h3><span class="pf-chip pf-chip--sm${c.toon ? ' pf-chip--' + c.toon : ''}">${c.tekst}</span></div>
      <div class="st-bron-when"><span class="pf-label">Laatst binnen</span><b>${_plEsc(binnen || 'Nog niets')}</b>${nieuwste ? `<small>${_plEsc(nieuwste)}</small>` : ''}</div>
      ${reden}${fout}
      <div class="st-bron-rows">${row('Manier', b.manier)}${row('Levert', b.levert)}${row('Voedt', (b.voedt || []).join(', '))}</div>
      ${minder}
      ${a ? `<div class="st-bron-act">${a}</div>` : ''}
    </article>`;
  }).join('');
  const evs = PFBronnen.relevant(data.gebeurtenissen);
  document.getElementById('stBronLog').innerHTML = evs.length
    ? evs.map(e => `<li class="${e.ok ? '' : 'is-bad'}"><span>${_plEsc((W(e.occurred_at) || '') + ' · ' + (PFBronnen.BRON[e.source] || e.source))}</span>${_plEsc(PFBronnen.gebeurtenis(e))}</li>`).join('')
    : '<li class="st-bron-empty">Geen fouten of nieuwe data in de laatste 30 dagen.</li>';
}

// ── Koppelingen per gebruiker (MU3) ──────────────────────────────────────────
// GET /api/koppelingen zegt per bron of hij gekoppeld is en waarvandaan
// ('eigen' of 'server' = sleutel van de eigenaar op de server). Sleutels gaan
// alleen de server in, nooit terug naar de browser.
const KOP_BRONNEN = [
  { id: 'strava', label: 'Strava', uitleg: 'Ritten en loopjes. Koppelen gaat via Strava zelf; PeakForm vraagt alleen leestoegang tot je activiteiten.' },
  { id: 'hevy', label: 'Hevy', uitleg: 'Krachttraining per oefening. Vereist Hevy Pro: maak de API-sleutel aan op hevy.com, Settings, Developer.' },
  { id: 'kookboek', label: 'Kookboek', uitleg: 'Maaltijden en productcatalogus. Maak in het kookboek bij Account een sleutel (begint met kb_).' },
  { id: 'garmin', label: 'Garmin', uitleg: 'Slaap, gewicht, HRV en rusthartslag. Optioneel; API-sleutel uit Garmin Connect.' },
];
const KOP_MELDING = {
  strava_ok: ['success', 'Strava is gekoppeld. Je activiteiten komen binnen bij de volgende synchronisatie.'],
  strava_geweigerd: ['error', 'Strava-koppeling afgebroken: je gaf geen toestemming.'],
  strava_verlopen: ['error', 'Strava-koppeling verlopen of gestart door een andere sessie. Probeer het opnieuw.'],
  strava_geen_activiteiten: ['error', 'Zet bij Strava het vinkje voor het lezen van je activiteiten aan, anders kan PeakForm niets ophalen.'],
  strava_al_gekoppeld: ['error', 'Dit Strava-account is al aan een andere PeakForm-gebruiker gekoppeld.'],
  strava_geen_opslag: ['error', 'Koppelen kan nog niet: de server heeft geen sleutel voor versleutelde opslag.'],
  strava_niet_ingesteld: ['error', 'Strava-koppeling is op de server niet ingesteld.'],
  strava_fout: ['error', 'Strava koppelen mislukt. Probeer het later opnieuw.'],
};

async function loadKoppelingen() {
  try { S.koppelingen = await api('/api/koppelingen'); }
  catch (e) { S.koppelingen = { fout: e.message }; }
  renderKoppelingen();
  const uitkomst = new URLSearchParams(location.search).get('koppeling');
  if (uitkomst && KOP_MELDING[uitkomst]) {
    kopMelding(...KOP_MELDING[uitkomst]);
    history.replaceState(null, '', location.pathname + location.hash);
    if (uitkomst === 'strava_ok') syncBronnen('strava');
    if (currentTab === 'instellingen') document.getElementById('koppelingen')?.scrollIntoView({ block: 'start' });
  }
}

// Dezelfde kaarten staan in Instellingen › Koppelingen en in de welkomstap
// (/start, zonder Garmin). Strava komt na OAuth terug waar hij begon.
const KOP_PLEKKEN = [
  { cards: 'stKopCards', msg: 'stKopMsg', prefix: 'kop-', terug: '' },
  { cards: 'wlKopCards', msg: 'wlKopMsg', prefix: 'wlkop-', terug: '?terug=welkom', zonder: ['garmin'] },
];

function kopMelding(soort, tekst) {
  for (const plek of KOP_PLEKKEN) {
    const msg = document.getElementById(plek.msg);
    if (!msg) continue;
    msg.className = soort ? 'alert alert-' + soort : 'hidden';
    msg.textContent = tekst || '';
  }
}

function renderKoppelingen() {
  const k = S.koppelingen;
  if (!k) return;
  if (k.fout) { KOP_PLEKKEN.forEach(p => { const c = document.getElementById(p.cards); if (c) c.innerHTML = ''; }); kopMelding('error', 'Koppelingen niet geladen: ' + k.fout); return; }
  for (const plek of KOP_PLEKKEN) {
    const cards = document.getElementById(plek.cards);
    if (cards) cards.innerHTML = _kopKaarten(k, plek);
  }
  if (!k.sleutelOpslag) kopMelding('error', 'Sleutels opslaan kan nog niet: op de server ontbreekt INTEGRATIONS_KEY.');
  if (typeof renderWelkom === 'function' && currentTab === 'welkom') renderWelkom();
}

function _kopKaarten(k, plek) {
  return KOP_BRONNEN.filter(b => !(plek.zonder || []).includes(b.id)).map(b => {
    const st = k[b.id] || {};
    const chip = st.gekoppeld
      ? `<span class="pf-chip pf-chip--sm pf-chip--ok">${st.bron === 'server' ? 'Gekoppeld (server)' : 'Gekoppeld'}</span>`
      : '<span class="pf-chip pf-chip--sm">Niet gekoppeld</span>';
    const naam = b.id === 'strava' && st.naam ? `<div class="st-bron-row"><span>Account</span><span>${_plEsc(st.naam)}</span></div>` : '';
    const beperkt = b.id === 'strava' && st.volledig === false ? '<div class="st-bron-err">Alleen openbare activiteiten: koppel opnieuw en geef toegang tot alle activiteiten.</div>' : '';
    let actie;
    if (b.id === 'strava') {
      actie = `<div class="st-kop-act">${k.stravaKoppelbaar ? `<a class="pf-btn-soft pf-btn-soft--primary" href="/api/strava/koppel${plek.terug}">${st.bron === 'eigen' ? 'Opnieuw koppelen' : 'Koppel Strava'}</a>` : ''}${st.bron === 'eigen' ? `<button type="button" class="pf-btn-soft" onclick="ontkoppel('strava', this)">Ontkoppelen</button>` : ''}</div>`;
    } else {
      actie = `<form class="st-kop-form" onsubmit="return bewaarSleutel(event, '${b.id}')">
        <label class="sr-only" for="${plek.prefix}${b.id}">${_plEsc(b.label)}-sleutel</label>
        <input type="password" id="${plek.prefix}${b.id}" autocomplete="off" spellcheck="false" placeholder="${st.gekoppeld ? 'Nieuwe sleutel plakken' : 'Sleutel plakken'}">
        <button type="submit" class="pf-btn-soft pf-btn-soft--primary">Bewaren</button>
        ${st.bron === 'eigen' ? `<button type="button" class="pf-btn-soft" onclick="ontkoppel('${b.id}', this)">Ontkoppelen</button>` : ''}
      </form>`;
    }
    return `<article class="st-bron-card">
      <div class="st-bron-card-h"><h3>${_plEsc(b.label)}</h3>${chip}</div>
      <p class="pl-note">${_plEsc(b.uitleg)}</p>
      ${naam}${beperkt}
      <div class="st-bron-act">${actie}</div>
    </article>`;
  }).join('');
}

async function bewaarSleutel(ev, bron) {
  ev.preventDefault();
  const input = ev.target.querySelector('input[type="password"]');
  const btn = ev.target.querySelector('button[type="submit"]');
  const sleutel = (input?.value || '').trim();
  if (!sleutel) { input?.focus(); return false; }
  btn.disabled = true;
  try {
    const r = await api('/api/koppelingen/' + bron, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sleutel }) });
    S.koppelingen = r;
    renderKoppelingen();
    const label = KOP_BRONNEN.find(b => b.id === bron)?.label || bron;
    kopMelding('success', r.gecontroleerd ? `${label} gekoppeld en gecontroleerd.` : `${label}-sleutel bewaard; controleren lukte nu niet, de volgende synchronisatie laat zien of hij werkt.`);
    if (bron === 'hevy' || bron === 'garmin') syncBronnen(bron);
  } catch (e) {
    kopMelding('error', e.message);
    btn.disabled = false;
  }
  return false;
}

async function ontkoppel(bron, btn) {
  const label = KOP_BRONNEN.find(b => b.id === bron)?.label || bron;
  if (btn) btn.disabled = true;
  try {
    S.koppelingen = await api('/api/koppelingen/' + bron, { method: 'DELETE' });
    renderKoppelingen();
    kopMelding('success', `${label} ontkoppeld. Wat al binnen was, blijft staan.`);
  } catch (e) {
    kopMelding('error', e.message);
    if (btn) btn.disabled = false;
  }
}

// Nu synchroniseren: één bron (strava, hevy) of alles. Het verzoek geeft het
// bijgewerkte overzicht terug; bij nieuwe data rekent de pagina opnieuw.
async function syncBronnen(bron, btn) {
  const msg = document.getElementById('stBronMsg');
  const btns = document.querySelectorAll('#bronnen button[onclick^="syncBronnen"]');
  btns.forEach(b => { b.disabled = true; });
  if (btn) { btn.dataset.orig ??= btn.textContent; btn.textContent = 'Bezig…'; }
  msg.className = 'hidden';
  try {
    const r = await api('/api/bronnen/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bron ? { bron } : {}) });
    S.bronnen = { bronnen: r.bronnen, gebeurtenissen: r.gebeurtenissen, berekendOp: r.berekendOp };
    const res = Object.entries(r.resultaat || {});
    const nieuw = res.reduce((n, [, v]) => n + (v.ok ? (v.nieuw || 0) : 0), 0);
    const fouten = res.filter(([, v]) => !v.ok).map(([k, v]) => (PFBronnen.BRON[k] || k) + ': ' + v.fout);
    msg.className = fouten.length ? 'alert alert-error' : 'alert alert-success';
    msg.textContent = fouten.length ? 'Mislukt. ' + fouten.join(' · ') : (nieuw ? nieuw + ' nieuw binnengehaald.' : 'Gesynchroniseerd, niets nieuws.');
    applyLinkedPlan(r.weekPlan);
    PFPlanDoel.load(); // de sync kan het plan hebben bijgestuurd
    renderBronnen();
    renderVdBron();
    if (nieuw) await syncAll();
  } catch (e) {
    msg.className = 'alert alert-error';
    msg.textContent = 'Synchroniseren mislukt: ' + e.message;
  } finally {
    btns.forEach(b => { b.disabled = false; });
    if (btn && btn.isConnected && btn.dataset.orig) btn.textContent = btn.dataset.orig;
  }
}

// ── Instellingen-tab (M8, glasstijl G9) ──────────────────────────────────────
// Oordeelkop zonder AI (welke drempels ontbreken en wat dat kost, waar de FTP
// vandaan komt, hoeveel suggesties klaarstaan) en de zonebanden. Elk getal staat
// op één plek: de drempel als legenda in de kop van zijn eigen zoneband, de band
// alleen de zonegrenzen. FTP komt uit engine (state.ftpInfo), de hartslaggrenzen
// uit engine.hrZoneBounds via /api/state/full (thresholds).
const PF_POWER_ZONE_DEFAULTS = [55, 75, 91, 105]; // gelijk aan activityZoneClassification in engine.js
function powerZonePct(cfg) {
  const z = cfg?.zones || {};
  return ['z1', 'z2', 'z3', 'z4'].map((k, i) => z[k] != null ? z[k] : PF_POWER_ZONE_DEFAULTS[i]);
}

const ST_ZONE_VARS = ['--z1', '--z2', '--z3', '--z4', '--z5'];
function _stHead(t, sub, legend) {
  return `<div class="st-zrow-h"><div><b>${t}</b><span>${sub}</span></div>${legend ? '<div class="vd-loadk st-k">' + legend + '</div>' : ''}</div>`;
}
function _stBand(t, sub, bounds, min, max, fmt, foot, legend) {
  const e = [min, ...bounds, max];
  const lbl = i => i === 0 ? 'onder ' + fmt(e[1]) : i === 4 ? fmt(e[4]) + ' en hoger' : fmt(e[i]) + ' tot ' + fmt(e[i + 1]);
  return `<div class="st-zrow">
    ${_stHead(t, sub, legend)}
    <div class="st-band">${e.slice(0, -1).map((v, i) => `<div style="flex:${Math.max(1, e[i + 1] - v)};color:var(${ST_ZONE_VARS[i]})" title="Z${i + 1}: ${lbl(i)}"><span>Z${i + 1}</span></div>`).join('')}</div>
    <div class="st-ticks" aria-hidden="true">${bounds.map(v => `<span style="left:${(v - min) / (max - min) * 100}%">${fmt(v)}</span>`).join('')}</div>
    <div class="st-zfoot">${foot}</div></div>`;
}

function renderInstellingenTab() {
  if (!document.getElementById('stTitle')) return;
  renderBronnen();
  loadAiUsage();
  loadAccount();
  loadAgenda();
  const cfg = S.data?.settings || {};
  const fs = S.fullState || {};
  const th = fs.thresholds || {};
  const ftpInfo = fs.ftpInfo || null;
  const lthr = cfg.lthr || null;
  const lthrRun = cfg.lthrRun || null;
  const pace = cfg.thresholdPace || null;
  const thrSug = fs.thresholdSuggestions || {};
  const dmy = iso => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
  const term = (k, lbl, v) => window.PFTip ? PFTip.term(k, lbl, v) : lbl;
  document.getElementById('stDate').textContent = 'Instellingen · ' + new Date().toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  // Gemeten FTP, anders de ingevulde, anders onbekend (canon:FIE-03): nooit een aangenomen getal.
  const ftpVal = ftpInfo?.ftp ?? (cfg.ftp || null);

  // Oordeelkop: zwaar wat ontbreekt, licht wat dat kost plus de FTP-bron en open suggesties
  const missing = [!ftpVal && 'FTP', !lthr && 'LTHR fiets', !lthrRun && 'LTHR hardlopen', !pace && 'drempeltempo'].filter(Boolean);
  const heavy = missing.length
    ? (missing.length > 1 ? ['Twee', 'Drie', 'Vier'][missing.length - 2] + ' drempels ontbreken.' : missing[0].charAt(0).toUpperCase() + missing[0].slice(1) + ' ontbreekt.')
    : 'Drempels op orde.';
  const light = [];
  if (!lthr || !lthrRun) light.push('Zonder ' + term('lthr', 'LTHR') + ' geen hartslagzones en hrTSS voor ' + (!lthr && !lthrRun ? 'fiets en hardlopen' : !lthr ? 'de fiets' : 'hardlopen') + '.');
  if (!pace) light.push('Zonder drempeltempo rekent hardlopen met hrTSS in plaats van rTSS.');
  light.push(!ftpVal
    ? 'Zonder ' + term('ftp', 'FTP') + ' geen wattdoelen en geen vermogenszones; je fietst op gevoel en hartslag.'
    : ftpInfo ? 'Je ' + term('ftp', 'FTP') + ' komt uit je beste 20 minuten van de afgelopen 60 dagen.'
    : 'De ' + term('ftp', 'FTP') + ' is je terugval: geen rit met vermogensmeter in 60 dagen.');
  const ftpSug = ftpSuggestion(ftpInfo, cfg);
  const nSug = (ftpSug ? 1 : 0) + ['lthrRide', 'lthrRun', 'thresholdPace'].filter(k => thrSug[k]).length;
  if (nSug) light.push(nSug === 1 ? 'Er staat een drempelsuggestie klaar.' : 'Er staan ' + nSug + ' drempelsuggesties klaar.');
  document.getElementById('stTitle').innerHTML = _stEsc(heavy) + ' <span class="pf-verdict__light">' + light.join(' ') + '</span>';

  // Drempels als legenda in de kop van hun zoneband (geen losse KPI-rij)
  const k = (lbl, val, sub) => '<span class="vd-k"><span class="vd-k-l">' + lbl + '</span><b>' + val + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span>';
  const kFtp = !ftpVal ? k(term('ftp', 'FTP'), '–', 'nog niet bekend') : k(term('ftp', 'FTP', ftpVal + ' W'), ftpVal, 'W · ' + (ftpInfo ? 'berekend' : 'terugval'));
  const kLthr = v => k(term('lthr', 'LTHR', v + ' bpm'), v, 'bpm');
  const kPace = pace ? k('Drempeltempo', formatSecToPace(pace), '/km') : '';

  // Zonebanden
  const pz = powerZonePct(cfg);
  const pct = v => v + '%';
  const ftpLeeg = ftpVal ? '' : '<span>Je FTP volgt uit een rit met vermogensmeter, of vul hem zelf in.</span><button type="button" class="pf-btn-soft" onclick="openFtpInstelling(this)">FTP invullen</button>';
  const pwrFoot = ftpLeeg || `<span>Vermogen genegeerd <b>${dmy(cfg.unreliablePowerStart || '2020-01-01')} tot ${dmy(cfg.unreliablePowerEnd || '2020-12-31')}</b></span><span>Z5 = alles boven Z4</span>`;
  const hrMaxFoot = th.hrMax ? `<span>Max hartslag <b>${th.hrMax}</b>${th.hrMaxIsDefault ? ' (standaard)' : ''} · terugval zonder vermogen en LTHR</span>` : '';
  const hrRow = (t, b, foot, anchor, extra) => {
    if (!b || !anchor) return `<div class="st-zrow is-off">${_stHead(t, 'uit LTHR · Friel', extra)}<div class="st-zfoot"><span>Stel je LTHR voor deze sport in om de zones te zien.</span></div></div>`;
    const min = Math.round(b[0] * 0.85), max = Math.round(anchor * 1.1);
    return _stBand(t, 'uit LTHR · Friel', b, min, max, v => v === anchor ? 'LTHR' : v, foot, kLthr(anchor) + (extra || ''));
  };
  document.getElementById('stZones').innerHTML =
    _stBand('Vermogen fiets', '% van FTP · aanpasbaar', pz, Math.min(35, pz[0] - 10), Math.max(125, pz[3] + 15), pct, pwrFoot, kFtp) +
    hrRow('Hartslag fiets', th.hrZoneBounds?.ride, hrMaxFoot, lthr) +
    hrRow('Hartslag hardlopen', th.hrZoneBounds?.run, pace ? '<span>Load via rTSS en IF op gradiënt-gecorrigeerd tempo</span>' : '<span>Zonder drempeltempo valt de loopload terug op hrTSS</span>', lthrRun, kPace);

  // Drempelsuggesties: FTP (verschil engine-FTP en terugval) plus LTHR fiets,
  // LTHR hardlopen en drempeltempo uit engine.suggestThresholds. Alle waarden
  // komen uit engine.js; de frontend toont en schrijft alleen bij Overnemen.
  const rows = [];
  if (ftpSug) rows.push(`<div class="st-sug"><div><b>FTP-terugval</b><small>terugval gelijkzetten aan de berekende FTP</small></div><div class="st-sug-v">${ftpSug.diff == null ? ftpSug.ftp + '<small> W · nog niet ingesteld</small>' : '+' + ftpSug.diff + '<small> W boven terugval</small>'}</div><div class="pl-acts"><button type="button" class="pf-btn-soft pf-btn-soft--primary" id="btnFtpSugTake" onclick="takeFtpSuggestion()">Overnemen</button><button type="button" class="pf-btn-text" onclick="dismissFtpSuggestion()">Negeren</button></div></div>`);
  for (const kind of ['lthrRide', 'lthrRun', 'thresholdPace']) {
    const sg = thrSug[kind];
    if (!sg) continue;
    const meta = ST_THR_SUG[kind];
    const from = `${_stEsc(sg.name || 'activiteit')}, ${dmy(sg.date)}`;
    const how = kind === 'thresholdPace'
      ? (sg.basis === 'race' ? 'omgerekend uit je wedstrijd' : `beste 45 min hellinggecorrigeerd · ${sg.race ? 'wedstrijd' : 'training'}`)
      : sg.basis === 'hr60' ? 'beste 60 min hartslag' : 'beste 20 min hartslag × 0,95';
    const val = kind === 'thresholdPace' ? formatSecToPace(sg.value) : sg.value;
    const unit = kind === 'thresholdPace' ? '/km' : 'bpm';
    const cur = sg.current ? `nu ${kind === 'thresholdPace' ? formatSecToPace(sg.current) : sg.current}` : 'nog niet ingesteld';
    rows.push(`<div class="st-sug"><div><b>${meta.title}</b><small>${how} · ${from}</small></div><div class="st-sug-v">${val}<small> ${unit} · ${cur}</small></div><div class="pl-acts"><button type="button" class="pf-btn-soft pf-btn-soft--primary" data-thr-take="${kind}" onclick="takeThrSuggestion('${kind}')">Overnemen</button><button type="button" class="pf-btn-text" onclick="dismissThrSuggestion('${kind}')">Negeren</button></div></div>`);
  }
  document.getElementById('stSuggest').innerHTML = rows.length
    ? rows.join('') + '<div id="stSuggestMsg" class="hidden"></div><p class="pl-note">Alleen omhoog. LTHR fiets telt alleen ritten met gemeten vermogen op minstens 90% FTP; hardlopen alleen wedstrijden of lopen op minstens 95% van je drempelsnelheid.</p>'
    : `<p class="pl-note">${!ftpInfo ? 'Geen FTP-suggestie: er is geen rit met vermogensmeter in de afgelopen 60 dagen.'
        : ftpInfo.ftp > (cfg.ftp || 0) ? 'FTP-suggestie genegeerd. Hij komt terug zodra je berekende FTP verder stijgt.'
        : 'Geen FTP-suggestie: je berekende FTP ligt niet boven je terugval.'} Geen LTHR- of tempo-suggestie: geen inspanning in de afgelopen 60 dagen die boven je huidige drempel ligt en de kwaliteitseisen haalt.</p>`;

  // Alertdrempels
  const al = cfg.alerts || {};
  const nl = (v, dec) => (dec != null ? Number(v).toFixed(dec) : String(v)).replace('.', ',').replace('-', '−');
  document.getElementById('stAlerts').innerHTML =
    `<div class="pl-row"><span>ACWR</span><b>${nl(al.acwrWarn ?? 1.3, 1)} · ${nl(al.acwrCrit ?? 1.5, 1)}</b></div>` +
    `<div class="pl-row"><span>TSB</span><b>${nl(al.tsbWarn ?? -20)} · ${nl(al.tsbCrit ?? -30)}</b></div>` +
    `<div class="pl-row"><span>Monotonie</span><b>${nl(al.monotonyWarn ?? 2.0, 1)}</b></div>`;

  document.getElementById('stRpe').textContent = nl(cfg.defaultRPE || 7.5, 1);

  // Paneelhints
  document.getElementById('stFtpHint').textContent = ftpVal ? '' : 'Nog leeg: zonder FTP geen wattdoelen. ';
  document.getElementById('stHrMaxHint').textContent = 'Terugval voor zoneclassificatie als vermogen en LTHR ontbreken.' + (th.hrMax && th.hrMaxIsDefault ? ' Leeg: engine-standaard ' + th.hrMax + '.' : '');
  if (th.hrMax) document.getElementById('sHrMax').placeholder = th.hrMax;
  document.getElementById('stZoneHint').textContent = 'Engine-standaard ' + PF_POWER_ZONE_DEFAULTS.join(' · ') + '.';
}

// FTP-suggestie (zoals TrainingPeaks): alleen als de rolling FTP uit engine.js
// boven de ingestelde terugval ligt. Een lagere rolling FTP is geen bewijs van
// vormverlies (hij daalt al als je 60 dagen niet hard rijdt), dus geen voorstel
// omlaag. Negeren onthoudt de genegeerde waarde in settings; pas een hogere
// rolling FTP brengt de suggestie terug. Niets wordt automatisch overschreven.
function ftpSuggestion(ftpInfo, cfg) {
  const ftp = ftpInfo?.ftp;
  if (!Number.isFinite(ftp)) return null;
  const fallback = cfg?.ftp || null; // niets ingevuld: voorstel zonder verschil
  if (fallback && ftp <= fallback) return null;
  if (Number.isFinite(cfg?.ftpSuggestionDismissed) && ftp <= cfg.ftpSuggestionDismissed) return null;
  return { ftp, diff: fallback ? ftp - fallback : null };
}

async function _saveFtpSuggestion(patch) {
  const settings = { ...(S.data.settings || {}), ...patch };
  try {
    await saveDataPartial({ settings });
    window._admSettings = settings;
    const inp = document.getElementById('sFtp');
    if (inp) inp.value = settings.ftp || '';
    renderInstellingenTab();
  } catch (e) {
    const msg = document.getElementById('stSuggestMsg');
    if (msg) { msg.className = 'alert alert-error'; msg.textContent = 'Opslaan mislukt: ' + e.message; }
  }
}
function takeFtpSuggestion() {
  const sug = ftpSuggestion(S.fullState?.ftpInfo, S.data?.settings);
  if (!sug) return;
  const btn = document.getElementById('btnFtpSugTake');
  if (btn) btn.disabled = true;
  return _saveFtpSuggestion({ ftp: sug.ftp });
}
function dismissFtpSuggestion() {
  const sug = ftpSuggestion(S.fullState?.ftpInfo, S.data?.settings);
  if (!sug) return;
  return _saveFtpSuggestion({ ftpSuggestionDismissed: sug.ftp });
}

// LTHR- en drempeltempo-suggesties (engine.suggestThresholds). Overnemen schrijft
// de waarde in settings, Negeren onthoudt hem; de engine toont pas weer een
// suggestie bij een betere waarde.
// MU4: AI-gebruik deze maand (GET /api/ai-usage). De eigenaar ziet iedereen
// en zet per gebruiker een maandlimiet in dollars; leeg = standaardlimiet.
const _aiUsd = v => '$' + Number(v || 0).toFixed(2).replace('.', ',');
// ── Agenda en trainingstijden (AGN2) ────────────────────────────────────────
// De link is een abonnement: Apple Agenda haalt hem zelf op. webcal:// opent de
// Agenda-app met de vraag om je te abonneren.
const _agApple = () => /iPhone|iPad|Macintosh/.test(navigator.userAgent);
const _agUrl = (path, scheme = 'https') => scheme + '://' + location.host + path;
const _agErr = (el, tekst) => {
  el.querySelector('.st-ag-err')?.remove();
  if (tekst) el.insertAdjacentHTML('beforeend', '<div class="st-bron-err st-ag-err" role="alert">' + _stEsc(tekst) + '</div>');
};
async function loadAgenda() {
  const link = document.getElementById('stAgLink'), times = document.getElementById('stAgTimes');
  // Niet over een keuze heen tekenen die nog niet bewaard is.
  await Promise.all([
    api('/api/calendar-feed').then(r => renderAgendaLink(r.feed)).catch(e => { link.innerHTML = ''; _agErr(link, 'Agendalink niet geladen: ' + e.message); }),
    times.dataset.dirty ? null : api('/api/day-times').then(r => renderDayTimes(r.dayTimes)).catch(e => { times.innerHTML = ''; _agErr(times, 'Trainingstijden niet geladen: ' + e.message); }),
  ]);
}
function _agWhen(iso) {
  const d = new Date(iso), tijd = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  return (d.toDateString() === new Date().toDateString() ? 'vandaag' : d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })) + ' om ' + tijd;
}
function renderAgendaLink(feed, melding = '') {
  const el = document.getElementById('stAgLink'), apple = _agApple();
  const achter = (feed?.lag || []).length;
  const chip = !feed ? '<span class="pf-chip pf-chip--sm">Niet ingesteld</span>'
    : achter ? '<span class="pf-chip pf-chip--sm pf-chip--warn">Loopt achter</span>'
    : feed.fetchedAt ? '<span class="pf-chip pf-chip--sm pf-chip--ok">Opgehaald</span>' : '<span class="pf-chip pf-chip--sm">Nog niet opgehaald</span>';
  const tekst = !feed ? 'Je voegt de agenda één keer toe. Daarna haalt Apple Agenda wijzigingen zelf op. Reken op enkele uren; Apple bepaalt hoe vaak.'
    : achter ? 'Laatst opgehaald ' + _agWhen(feed.fetchedAt) + '. Sindsdien ' + (achter === 1 ? 'is 1 training' : 'zijn ' + achter + ' trainingen') + ' gewijzigd. Open de Agenda-app om hem te verversen.'
    : feed.fetchedAt ? 'Laatst opgehaald ' + _agWhen(feed.fetchedAt) + '. Een wijziging staat er meestal binnen enkele uren in.'
    : 'De link is klaar, maar nog geen agenda heeft hem opgehaald.';
  // webcal:// doet niets zonder Agenda-app van Apple.
  const open = feed && apple ? `<a class="pf-btn-soft${feed.fetchedAt ? "" : " pf-btn-soft--primary"}" href="${_agUrl(feed.path, 'webcal')}">${feed.fetchedAt ? 'Opnieuw toevoegen' : 'Zet in Apple Agenda'}</a>` : '';
  el.innerHTML = `<div class="st-bron-card-h"><h3>Apple Agenda</h3>${chip}</div>
    <p class="pl-note">${tekst}</p>
    ${feed ? `<p class="pl-note">${apple ? 'Kies bij het toevoegen iCloud als account, dan staat de agenda op al je Apple-apparaten.' : 'Open deze pagina op je iPhone en tik daar op Zet in Apple Agenda.'} De link is geheim: wie hem heeft, ziet je trainingen.</p>` : ''}
    ${melding ? `<p class="pl-note" role="status"><b>${_stEsc(melding)}</b></p>` : ''}
    <div class="st-bron-act"><div class="st-kop-act">${feed
      ? `${open}<button type="button" class="pf-btn-soft" data-ag="kopie">Kopieer link</button><button type="button" class="pf-btn-soft" data-ag="nieuw">Nieuwe link</button><button type="button" class="pf-btn-soft" data-ag="stop">Stoppen</button>`
      : `<button type="button" class="pf-btn-soft pf-btn-soft--primary" data-ag="maak">${apple ? 'Zet in Apple Agenda' : 'Maak agendalink'}</button>`}</div></div>`;
  el.querySelectorAll('[data-ag]').forEach(b => { b.onclick = () => agendaActie(b.dataset.ag, feed, b); });
}
async function agendaActie(actie, feed, btn) {
  const el = document.getElementById('stAgLink');
  const post = body => api('/api/calendar-feed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  // De oude link werkt hierna niet meer, dus eerst een tweede tik.
  if ((actie === 'nieuw' || actie === 'stop') && !btn.dataset.zeker) {
    btn.dataset.zeker = '1';
    btn.textContent = actie === 'stop' ? 'Ja, agenda leegmaken' : 'Ja, oude link intrekken';
    return;
  }
  btn.disabled = true;
  _agErr(el);
  try {
    if (actie === 'kopie') {
      await navigator.clipboard.writeText(_agUrl(feed.path));
      renderAgendaLink(feed, 'Link gekopieerd.');
    } else if (actie === 'stop') {
      await api('/api/calendar-feed', { method: 'DELETE' });
      renderAgendaLink(null, 'De link is ingetrokken. Je agenda loopt leeg bij de volgende keer ophalen; je kunt hem ook in Apple Agenda verwijderen.');
    } else {
      const { feed: nieuw } = await post({ replace: actie === 'nieuw' });
      renderAgendaLink(nieuw, actie === 'nieuw' ? 'Nieuwe link gemaakt. De oude geeft een lege agenda; voeg deze opnieuw toe.' : '');
      if (actie === 'maak' && _agApple()) location.href = _agUrl(nieuw.path, 'webcal');
    }
  } catch (e) {
    btn.disabled = false;
    _agErr(el, (actie === 'kopie' ? 'Kopiëren mislukt: ' : 'Mislukt: ') + e.message);
  }
}

const DAGDELEN = ['Ochtend', 'Middag', 'Avond'];
const DAGSOORT = [['week', 'Werkdag'], ['weekend', 'Weekend']];
function renderDayTimes(t, melding = '') {
  const el = document.getElementById('stAgTimes');
  delete el.dataset.dirty;
  const uren = v => {
    const l = [];
    for (let m = 300; m <= 1320; m += 15) l.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
    if (!l.includes(v)) l.push(v);
    return l.sort().map(x => `<option${x === v ? ' selected' : ''}>${_stEsc(x)}</option>`).join('');
  };
  el.innerHTML = `<div class="st-bron-card-h"><h3>Hoe laat train je meestal?</h3></div>
    <div class="st-ag-t"><span></span>${DAGDELEN.map(d => `<span aria-hidden="true">${d}</span>`).join('')}${DAGSOORT.map(([k, naam]) =>
      `<b>${naam}</b>` + DAGDELEN.map((d, i) => `<select data-dag="${k}" data-deel="${i}" aria-label="${naam}, ${d.toLowerCase()}">${uren(t[k][i])}</select>`).join('')).join('')}</div>
    <div class="st-ag-u">${DAGSOORT.map(([k, naam]) => `<label><span>${naam} zonder dagdeel</span><select data-usual="${k}">${DAGDELEN.map((d, i) =>
      `<option value="${i}"${t.usual[k] === i ? ' selected' : ''}>${d}</option>`).join('')}</select></label>`).join('')}</div>
    <p class="pl-note">${t.auto ? 'Vooraf ingevuld uit je trainingen van de laatste weken. ' : ''}Een dagdeel in je vaste week staat op deze tijd. Tussen kracht en duur op één dag houdt PeakForm zes uur; dan schuift er een op.</p>
    ${melding ? `<p class="pl-note" role="status"><b>${_stEsc(melding)}</b></p>` : ''}
    <div class="st-bron-act"><button type="submit" class="pf-btn-soft pf-btn-soft--primary">Tijden opslaan</button></div>`;
  el.onchange = () => { el.dataset.dirty = '1'; };
}
async function saveDayTimes(ev) {
  ev.preventDefault();
  const el = ev.target, btn = el.querySelector('button[type="submit"]');
  const body = { usual: {} };
  for (const [k] of DAGSOORT) {
    body[k] = [0, 1, 2].map(i => el.querySelector(`[data-dag="${k}"][data-deel="${i}"]`).value);
    body.usual[k] = Number(el.querySelector(`[data-usual="${k}"]`).value);
  }
  btn.disabled = true;
  _agErr(el);
  try {
    const r = await api('/api/day-times', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    renderDayTimes(r.dayTimes, 'Opgeslagen. Je trainingen staan op de nieuwe tijden.');
    applyLinkedPlan(r.weekPlan);
    PFPlanDoel.load();
  } catch (e) { btn.disabled = false; _agErr(el, e.message); }
  return false;
}

// ── Eigen account (MU5) ─────────────────────────────────────────────────────
// Wachtwoord en gebruikersnaam wijzigen; beide vragen het huidige wachtwoord.
// De eigenaar wijzigt zijn naam niet hier (AUTH_USERNAME op de server).
async function loadAccount() {
  try {
    S.account = await api('/api/account');
    document.getElementById('stAccNaam').textContent = S.account.username || '–';
    document.getElementById('stAccPwUser').value = S.account.username || '';
    document.getElementById('stAccNaamBtn').classList.toggle('hidden', !S.account.naamWijzigbaar);
    renderAccMail();
    document.getElementById('stAccWelkom')?.classList.toggle('hidden', !!S.account.isOwner);
  } catch (e) { accMelding('error', 'Account niet geladen: ' + e.message); }
}

// E-mailadres voor herstel van de inlog (INL1). Telt pas mee na de link in de mail.
function renderAccMail() {
  const { email, emailWacht, mailAan } = S.account || {};
  document.getElementById('stAccMail').textContent = emailWacht || email || 'Nog geen';
  document.getElementById('stAccMailUitleg').textContent =
    emailWacht ? (mailAan
      ? 'Nog niet bevestigd. Open de link in de mail die je kreeg.' + (email ? ' Tot dan blijft ' + email + ' gelden.' : '')
      : 'Nog niet bevestigd. E-mail versturen staat nog niet aan; daarna kun je hier een bevestiging laten sturen.')
      : email ? 'Bevestigd. Hiermee herstel je je gebruikersnaam en wachtwoord.'
        : 'Zonder e-mailadres kun je je inloggegevens niet zelf herstellen.';
  document.getElementById('stAccMailBtn').textContent = email || emailWacht ? 'E-mailadres wijzigen' : 'E-mailadres toevoegen';
  document.getElementById('stAccMailOpnieuw').classList.toggle('hidden', !(emailWacht && mailAan));
}

// Tekst bij het antwoord van PUT /api/account/email (mail: verstuurd, uit of mislukt).
function mailMelding(r) {
  if (!r.emailWacht) return ['success', 'Je e-mailadres is weggehaald.'];
  if (r.mail === 'verstuurd') return ['success', 'We hebben een mail gestuurd naar ' + r.emailWacht + '. Open de link daarin om het adres te bevestigen.'];
  if (r.mail === 'uit') return ['success', 'Je adres is bewaard. E-mail versturen staat nog niet aan, dus bevestigen kan later in Instellingen.'];
  return ['error', 'Je adres is bewaard, maar de mail is niet verstuurd. Probeer het later opnieuw via Instellingen.'];
}

async function wijzigEmail(ev) {
  ev.preventDefault();
  const btn = ev.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const r = await api('/api/account/email', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: document.getElementById('stAccMailNieuw').value.trim(), wachtwoord: document.getElementById('stAccMailPw').value }) });
    S.account = { ...S.account, emailWacht: r.emailWacht, ...(r.emailWacht ? {} : { email: null }) };
    toonAccForm(null);
    renderAccMail();
    accMelding(...mailMelding(r));
  } catch (e) { accMelding('error', e.message); }
  btn.disabled = false;
  return false;
}

async function stuurBevestiging(btn) {
  btn.disabled = true;
  try { accMelding(...mailMelding(await api('/api/account/email/opnieuw', { method: 'POST' }))); }
  catch (e) { accMelding('error', e.message); }
  btn.disabled = false;
}

function accMelding(soort, tekst) {
  const msg = document.getElementById('stAccMsg');
  if (!msg) return;
  msg.className = soort ? 'alert alert-' + soort : 'hidden';
  msg.textContent = tekst || '';
}

function toonAccForm(welke) {
  const pw = document.getElementById('stAccPwForm');
  const naam = document.getElementById('stAccNaamForm');
  const mail = document.getElementById('stAccMailForm');
  pw.reset(); naam.reset(); mail.reset();
  document.getElementById('stAccMailNieuw').value = S.account?.emailWacht || S.account?.email || '';
  document.getElementById('stAccPwUser').value = S.account?.username || '';
  pw.classList.toggle('hidden', welke !== 'pw');
  naam.classList.toggle('hidden', welke !== 'naam');
  mail.classList.toggle('hidden', welke !== 'mail');
  document.getElementById('stAccActs').classList.toggle('hidden', !!welke);
  if (welke) { accMelding(null); document.getElementById({ pw: 'stAccPwHuidig', naam: 'stAccNaamNieuw', mail: 'stAccMailNieuw' }[welke]).focus(); }
}

async function wijzigWachtwoord(ev) {
  ev.preventDefault();
  const huidig = document.getElementById('stAccPwHuidig').value;
  const nieuw = document.getElementById('stAccPwNieuw').value;
  if (nieuw !== document.getElementById('stAccPwHerhaal').value) { accMelding('error', 'De twee nieuwe wachtwoorden verschillen.'); return false; }
  const btn = ev.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    await api('/api/account/wachtwoord', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ huidig, nieuw }) });
    toonAccForm(null);
    accMelding('success', 'Wachtwoord gewijzigd. Andere apparaten zijn uitgelogd.');
    if (S.account?.emailWacht) loadAccount(); // een onbevestigd adres vervalt mee
  } catch (e) { accMelding('error', e.message); }
  btn.disabled = false;
  return false;
}

async function wijzigGebruikersnaam(ev) {
  ev.preventDefault();
  const nieuw = document.getElementById('stAccNaamNieuw').value.trim();
  const wachtwoord = document.getElementById('stAccNaamPw').value;
  const btn = ev.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const r = await api('/api/account/gebruikersnaam', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nieuw, wachtwoord }) });
    S.account = { ...S.account, username: r.username };
    document.getElementById('stAccNaam').textContent = r.username;
    toonAccForm(null);
    accMelding('success', 'Gebruikersnaam gewijzigd. Log voortaan in als ' + r.username + '.');
  } catch (e) { accMelding('error', e.message); }
  btn.disabled = false;
  return false;
}

async function loadAiUsage() {
  const el = document.getElementById('stAiUsage');
  if (!el) return;
  let d;
  try { d = await api('/api/ai-usage'); }
  catch (e) { el.innerHTML = '<span class="pl-note">Niet geladen: ' + _stEsc(e.message) + '</span>'; return; }
  const [y, m] = String(d.month).split('-');
  const monthEl = document.getElementById('stAiMonth');
  if (monthEl) monthEl.textContent = new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
  el.innerHTML = (d.users || []).map(u => {
    const name = d.isOwner ? _stEsc(u.username) + (u.isOwner ? ' (jij)' : '') : 'Verbruikt';
    const of = u.limitUsd === null ? ' · onbegrensd' : ' van ' + _aiUsd(u.limitUsd) + (u.limitIsDefault ? ' (standaard)' : '');
    const row = '<div class="pl-row"><span>' + name + '</span><b>' + _aiUsd(u.costUsd) + of + '</b></div>'
      + '<div class="pl-note">' + u.calls + ' aanroep' + (u.calls === 1 ? '' : 'en') + ' · '
      + Math.round((u.inputTokens + u.outputTokens) / 1000).toLocaleString('nl-NL') + 'k tokens</div>';
    if (!d.isOwner || u.isOwner) return row;
    const val = u.limitIsDefault ? '' : String(u.limitUsd);
    return row + '<div class="pl-acts st-ai-limit"><label class="pl-note" for="stAiLim' + u.userId + '">Maandlimiet ($)</label> '
      + '<input type="number" min="0" max="1000" step="0.5" inputmode="decimal" id="stAiLim' + u.userId + '" value="' + _stEsc(val) + '" placeholder="' + _stEsc(String(d.defaultLimitUsd)) + '" style="width:6em"> '
      + '<button type="button" class="pf-btn-soft" onclick="saveAiLimit(' + u.userId + ', this)">Opslaan</button></div>';
  }).join('') + (d.isOwner ? '<p class="pl-note">Kosten volgens de Anthropic-prijslijst. Leeg veld = standaardlimiet. Bij het bereiken van de limiet stopt de AI tot de eerste van de volgende maand.</p>' : '');
}
async function saveAiLimit(userId, btn) {
  const inp = document.getElementById('stAiLim' + userId);
  const raw = inp ? inp.value.trim().replace(',', '.') : '';
  btn.disabled = true;
  try {
    await api('/api/ai-usage/' + userId + '/limit', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ limitUsd: raw === '' ? null : Number(raw) }) });
    await loadAiUsage();
  } catch (e) {
    btn.disabled = false;
    btn.insertAdjacentHTML('afterend', '<span class="pl-note" role="alert"> ' + _stEsc(e.message) + '</span>');
  }
}

const _stEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ST_THR_SUG = {
  lthrRide:      { title: 'LTHR fiets',      key: 'lthr',          dismissKey: 'lthrSuggestionDismissed' },
  lthrRun:       { title: 'LTHR hardlopen',  key: 'lthrRun',       dismissKey: 'lthrRunSuggestionDismissed' },
  thresholdPace: { title: 'Drempeltempo',    key: 'thresholdPace', dismissKey: 'thresholdPaceSuggestionDismissed' },
};
async function _saveThrSuggestion(patch) {
  const settings = { ...(S.data.settings || {}), ...patch };
  try {
    await saveDataPartial({ settings });
    window._admSettings = settings;
    await loadFullState();
    renderInstellingenTab();
  } catch (e) {
    const msg = document.getElementById('stSuggestMsg');
    if (msg) { msg.className = 'alert alert-error'; msg.textContent = 'Opslaan mislukt: ' + e.message; }
  }
}
function takeThrSuggestion(kind) {
  const sg = S.fullState?.thresholdSuggestions?.[kind], meta = ST_THR_SUG[kind];
  if (!sg || !meta) return;
  document.querySelectorAll(`[data-thr-take="${kind}"]`).forEach(b => { b.disabled = true; });
  return _saveThrSuggestion({ [meta.key]: sg.value });
}
function dismissThrSuggestion(kind) {
  const sg = S.fullState?.thresholdSuggestions?.[kind], meta = ST_THR_SUG[kind];
  if (!sg || !meta) return;
  return _saveThrSuggestion({ [meta.dismissKey]: sg.value });
}

let _stSheetOpener = null;
const ST_SHEET_TITLES = { drempels: 'Drempels en zones wijzigen', alerts: 'Alertdrempels wijzigen', kracht: 'Kracht wijzigen' };
function openStSheet(sec, opener) {
  const sheet = document.getElementById('stSheet');
  if (!sheet) return;
  _stSheetOpener = opener || null;
  sheet.querySelectorAll('.st-sec').forEach(el => el.classList.toggle('is-active', el.dataset.sec === sec));
  document.getElementById('stSheetTitle').textContent = ST_SHEET_TITLES[sec] || 'Wijzigen';
  document.getElementById('runSettingsMsg')?.classList.add('hidden');
  if (sec === 'drempels') renderFtpConfirm();
  sheet.classList.add('is-open');
  document.getElementById('stScrim').classList.add('is-open');
  sheet.querySelector('.st-sec.is-active input')?.focus({ preventScroll: true });
}
// Dezelfde FTP opnieuw laten gelden (canon:FIE-04) vraagt een vinkje: dit paneel
// slaat ook andere drempels op. Hetzelfde getal opnieuw intypen zet het vinkje.
function renderFtpConfirm() {
  const { ftp, ftpDate } = S.data?.settings || {};
  document.getElementById('sFtpConfirm').checked = false;
  document.getElementById('sFtpConfirmRow').classList.toggle('hidden', !ftp);
  document.getElementById('sFtpConfirmText').textContent = `Deze FTP klopt vandaag nog (${ftpDate
    ? 'laatst bevestigd op ' + new Date(ftpDate).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'datum onbekend'})`;
}
function onFtpInput(el) {
  document.getElementById('sFtpConfirm').checked = Number(el.value) > 0 && Number(el.value) === Number(S.data?.settings?.ftp);
}
// Naar het FTP-veld, ook vanaf een andere tab (lege staat zonder FTP).
function openFtpInstelling(opener) {
  if (currentTab !== 'instellingen') { showTab('instellingen'); opener = null; }
  openStSheet('drempels', opener);
  document.getElementById('sFtp')?.focus();
  return false;
}
function closeStSheet() {
  const sheet = document.getElementById('stSheet');
  if (!sheet || !sheet.classList.contains('is-open')) return;
  sheet.classList.remove('is-open');
  document.getElementById('stScrim').classList.remove('is-open');
  if (_stSheetOpener) { _stSheetOpener.focus({ preventScroll: true }); _stSheetOpener = null; }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeStSheet(); });

// Uitleg-tooltips: public/js/pf-tooltip.js + glossary.js (data-term op het label).

// ── Splash: cold start, eenmaal per sessie (BR1) ──────────────────────────────
// Blijft staan tot zowel de logo-animatie als de eerste syncAll klaar is, met een
// plafond; daarna neemt de headermark het als loader over. De klasse pf-splash-on
// wordt in de head van index.html gezet, zodat er geen flits van de app voorafgaat.
const PF_SPLASH_WORDMARK = false;
const PF_SPLASH_MAX_MS = 6000;
function pfRunSplash(syncPromise) {
  const root = document.documentElement;
  const el = document.getElementById('pfSplash');
  if (!el) return;
  if (!root.classList.contains('pf-splash-on') || !window.PFMark) {
    root.classList.remove('pf-splash-on');
    el.remove();
    return;
  }
  try { sessionStorage.setItem('pf-splash', '1'); } catch {}
  if (PF_SPLASH_WORDMARK) el.classList.add('with-wm');
  const shown = PFMark.play(el.querySelector('.pf-mark'), {
    wordmark: PF_SPLASH_WORDMARK ? el.querySelector('.pf-splash-wm') : null,
  });
  el.classList.add('is-playing');
  const ready = Promise.all([shown, Promise.resolve(syncPromise).catch(() => {})]);
  const cap = new Promise(r => setTimeout(r, PF_SPLASH_MAX_MS));
  Promise.race([ready, cap]).then(() => {
    el.classList.add('is-leaving');
    setTimeout(() => { root.classList.remove('pf-splash-on'); el.remove(); }, 260);
  });
}

// ── Init ──────────────────────────────────────────────────────────────────────
const _activityPageMatch = window.location.pathname.match(/^\/activity\/(\d+)$/);
const _workoutPageMatch  = window.location.pathname.match(/^\/workout\/([0-9a-zA-Z-]+)$/);
// Detailpagina's horen bij het logboek: de tabbalk licht Activiteiten op.
if (_activityPageMatch || _workoutPageMatch) document.querySelectorAll('.bn-item[data-tab="activiteiten"]').forEach(el => el.classList.add('active'));
if (_activityPageMatch) {
  loadUserData(); // load settings (needed for zone colors etc.)
  renderActivityPage(_activityPageMatch[1]);
} else if (_workoutPageMatch) {
  loadUserData(); // load S.fullState (e1RMTrends) en S.hevyWorkouts
  renderWorkoutPage(_workoutPageMatch[1]);
} else {
  // "Verdiep in Coach" op de activiteitpagina opent /coach?activiteit=ID.
  const _coParam = new URLSearchParams(location.search).get('activiteit');
  if (/^\d+$/.test(_coParam || '')) {
    _coTopicId = Number(_coParam);
    _coachReturnContext = { label: 'activiteit', action: () => { location.href = '/activity/' + _coParam; } };
  }
  if (window.PFQuote) {
    PFQuote.source = () => TAB_TITLES[currentTab] || 'PeakForm';
    PFQuote.onQuote = setCoachQuote;
    const _q = PFQuote.take();
    if (_q) _coChat.quote = { text: String(_q.text).slice(0, 1500), source: String(_q.source || 'PeakForm').slice(0, 60) };
  }
  pfRunSplash(loadPage());
  loadKoppelingen();
  showTabFromUrl(tabFromPath(location.pathname) || 'overview');
  if (currentTab === 'instellingen' && ['#bronnen', '#agenda'].includes(location.hash)) openBronnen(location.hash.slice(1));
}
