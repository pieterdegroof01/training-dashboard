// plan-maken.js — Route "Maak je plan" (PM4), pad /plan. Van sport en niveau naar
// een voorbeeldweek en een opgeslagen plan. Rekent zelf niets: niveau, tempo,
// eerste weekinvulling, voorbeeld en prognose komen van de server
// (GET/POST /api/plan/start, POST /api/plan/check, POST /api/weekplan/preview),
// die dezelfde engine en canon gebruikt als het echte plan.
// Gebruikt uit app.js: api, S, showTab, _plEsc, formatSecToPace, loadUserData,
// loadAvailabilitySlots; uit goal-form.js: PFGoalForm; uit week-editor.js: PFWeekEditor;
// uit strength-plan.js: PFKracht (krachtvragen en oefeningen, KR5).
(function () {
  const BEWAAR = 'pf-plan-concept';
  const SPORT = { running: { naam: 'Hardlopen', doe: 'loop', keer: 'loopjes', een: 'loop' }, cycling: { naam: 'Fietsen', doe: 'fiets', keer: 'ritten', een: 'rit' }, strength: { naam: 'Kracht', doe: 'train', keer: 'krachttrainingen', een: 'krachttraining' } };
  const DAG = ['Zo', 'Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za'];
  const FASE = { base: 'Basis', build: 'Opbouw', peak: 'Piek', taper: 'Afbouw', race_week: 'Afbouw' };
  const el = () => document.getElementById('pmRoot');
  const esc = t => _plEsc(t);

  let W = null;     // GET /api/plan/start
  let A = null;     // antwoorden
  let V = null;     // voorbeeld
  let klaar = null; // antwoord van opslaan
  let G = null;     // wat het doel vraagt: weken, passende datum, verwachte tijd
  let nr = 0;       // laatste aanvraag; oudere antwoorden tellen niet

  const leeg = () => ({
    stap: 0, sport: {}, hoofd: null, doel: null, week: 'volgende', slots: null, slotsVan: null,
    running: { niveau: null, keer: 2, min: 30, tempo: null, afstand: 10, tijd: '', letsel: false, letselDatum: '' },
    cycling: { niveau: null, keer: 3, min: 60, lang: 90, pauze: 'kort', ftp: null, soort: '20min', watt: '' },
    int: 'normal', kracht: PFKracht.leeg(),
    d: { soort: null, km: 0, duur: 0, hm: 0, rijd: 'steady', loop: 'uit', tijd: '', onder: 'vlak', wanneer: null, datum: '' },
  });

  const uur = m => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; return h ? h + ' uur' + (r ? ' ' + r : '') : r + ' min'; };
  const datum = d => new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });
  const gekozen = () => ['running', 'cycling', 'strength'].filter(k => A.sport[k]);
  const hoofd = () => { const l = gekozen(); return l.length > 1 ? (l.includes(A.hoofd) ? A.hoofd : null) : l[0] || null; };
  const sporten = () => gekozen().sort((a, b) => (b === hoofd()) - (a === hoofd()));
  const duur = () => sporten().filter(k => k !== 'strength'); // duursporten, hoofdsport eerst
  const kracht = () => !!A.sport.strength, krachtHoofd = () => hoofd() === 'strength';
  const bekend = k => W[k].known;

  // ── Stappen ────────────────────────────────────────────────────────────────
  const stappen = () => ['sport', 'niveau', ...(A.doel === 'event' || intensiteiten().length > 1 ? ['doel'] : []), 'tijd', 'voorbeeld'];
  const stap = () => stappen()[A.stap];

  // Rustig, gewoon of stevig (canon:PER-31). Stevig pas als niveau, FTP en ritten
  // van nu het toelaten; de planner toetst dat elke week opnieuw.
  function magStevig() {
    if (hoofd() !== 'cycling' || A.doel === 'fit' || !A.doel || A.cycling.ftp === 'gevoel') return false;
    const w = W.cycling, f = A.cycling;
    const [n, min] = bekend('cycling') ? [w.perWeek, w.weekMin] : f.niveau === 'active' ? [f.keer, (f.keer - 1) * f.min + f.lang] : [0, 0];
    return n >= W.limits.hardMinRides && min >= W.limits.qualityWeekMin;
  }
  // Sweet spot is in de canon middelzwaar en telt niet als harde sessie (PER-31).
  const matig = () => (hoofd() === 'cycling' ? ', soms met middelzware ritten erbij' : '');
  const intensiteiten = () => (!A.doel || krachtHoofd() ? [] : [
    ...(A.doel === 'ftp' ? [] : [['easy', 'Rustig', 'Alles op praattempo']]),
    ['normal', 'Gewoon', A.doel === 'fit' ? 'Vooral rustig, met af en toe een vlot stuk zodra je eraan toe bent' : 'Eén harde training per week, zodra je eraan toe bent' + matig()],
    ...(magStevig() ? [['hard', 'Stevig', 'Twee harde trainingen per week' + matig()]] : [])]);
  const intensiteit = () => (intensiteiten().some(i => i[0] === A.int) ? A.int : 'normal');

  function antwoorden() {
    const a = { mainSport: hoofd(), goalType: A.doel, second: duur().length > 1, ...(krachtHoofd() ? { endurance: duur() } : { intensity: intensiteit() }) };
    if (kracht()) {
      const k = PFKracht.antwoord(A.kracht, W.strength);
      if (k.error) throw new Error(k.error);
      a.strength = k.answer;
    }
    if (A.sport.running) {
      const r = A.running;
      if (!bekend('running')) a.run = r.niveau === 'new' ? { level: 'new' } : { level: r.niveau, runsPerWeek: r.keer, minutesPerRun: r.min };
      if (!krachtHoofd() && (bekend('running') || r.niveau === 'active')) {
        if (r.tempo === 'zelf') a.race = { distanceKm: Number(r.afstand), timeSec: PFGoalForm.parseClock(r.tijd) };
        else if (r.tempo === 'strava') a.thresholdPace = W.running.thresholdPace;
      }
      if (r.letsel || W.injuryDate) a.runInjuryDate = r.letsel ? r.letselDatum || null : null;
    }
    if (A.sport.cycling) {
      const f = A.cycling;
      if (!bekend('cycling')) a.ride = f.niveau === 'new' ? { level: 'new' }
        : { level: f.niveau, ridesPerWeek: f.keer, minutesPerRide: f.min, longestRide: f.lang, weeksOff: f.pauze === 'lang' ? W.limits.rideRestartLongWeeks : W.limits.rideRestartWeeks };
      if (!krachtHoofd() && (bekend('cycling') || f.niveau === 'active') && f.ftp === 'zelf') a.ftpTest = { kind: f.soort, watts: Number(f.watt) };
    }
    return a;
  }

  const niveauKlaar = k => {
    const x = A[k];
    if (!bekend(k) && !x.niveau) return false;
    if (k === 'running' && x.letsel && !x.letselDatum) return false;
    if (krachtHoofd() || (!bekend(k) && x.niveau !== 'active')) return true;
    if (k === 'running') return x.tempo === 'zelf' ? PFGoalForm.parseClock(x.tijd) > 0 : !!x.tempo;
    return x.ftp === 'zelf' ? Number(x.watt) > 0 : !!x.ftp;
  };

  const magVerder = () => ({
    sport: () => !!hoofd() && !!A.doel,
    niveau: () => duur().every(niveauKlaar) && (!kracht() || PFKracht.klaar(A.kracht, W.strength)),
    doel: () => A.doel !== 'event' || !!event(),
    tijd: () => [hoofd(), ...(kracht() ? ['strength'] : [])].every(k => (A.slots || []).some(s => s.modalities.includes(k))),
    voorbeeld: () => !!V && !V.fout && Object.keys(V.days || {}).length > 0,
  })[stap()]();

  // ── Bouwstenen ─────────────────────────────────────────────────────────────
  const kop = (klein, zwaar, licht) => '<header class="vd-head"><div class="vd-head-t"><div class="pl-date">' + klein + '</div><h1 class="pf-verdict" tabindex="-1" id="pmTitle">' + zwaar + ' <span class="pf-verdict__light">' + licht + '</span></h1></div>' +
    (klaar ? '' : '<div class="vd-acts"><button type="button" class="pf-btn-text" data-doe="later">Later afmaken</button></div>') + '</header>';
  const teller = () => 'Stap ' + (A.stap + 1) + ' van ' + (stappen().length - 1);
  const keuze = (pad, waarde, titel, sub, aan) => '<button type="button" class="pm-opt" data-pad="' + pad + '" data-waarde="' + waarde + '" aria-pressed="' + !!aan + '"><b>' + titel + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</button>';
  const opties = (pad, nu, lijst, vorm) => '<div class="pm-opts' + (vorm ? ' ' + vorm : '') + '">' + lijst.map(([w, t, s]) => keuze(pad, w, t, s, nu === w)).join('') + '</div>';
  const kies = (pad, label, nu, lijst) => '<div class="fg"><label for="pm-' + pad + '">' + label + '</label><select id="pm-' + pad + '" data-veld="' + pad + '">' + lijst.map(([w, t]) => '<option value="' + w + '"' + (String(w) === String(nu) ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></div>';
  const invoer = (pad, label, nu, extra) => '<div class="fg"><label for="pm-' + pad + '">' + label + '</label><input id="pm-' + pad + '" data-veld="' + pad + '" value="' + esc(nu) + '" ' + extra + '></div>';
  const tegel = (titel, inhoud) => '<section class="pf-tile">' + (titel ? '<h2 class="pf-tile__title">' + titel + '</h2>' : '') + inhoud + '</section>';
  const noot = (t, id) => '<p class="pl-note"' + (id ? ' id="' + id + '" role="status"' : '') + '>' + t + '</p>';
  const feit = (w, l) => '<div><b>' + w + '</b><span>' + l + '</span></div>';

  function stapSport() {
    const l = gekozen(), h = hoofd(), rest = k => l.filter(x => x !== k).map(x => SPORT[x].naam).join(' en ').replace(' en F', ' en f').replace(' en K', ' en k');
    return kop(teller(), 'Waar train je voor?', 'Kies wat het beste past.') +
      tegel('Wat wil je trainen?', '<div class="pm-opts">' + ['running', 'cycling', 'strength'].map(k => keuze('sport.' + k, 1, SPORT[k].naam, '', A.sport[k])).join('') + '</div>' + noot('Je kunt er meer kiezen.') +
        (l.length > 1 ? '<h2 class="pf-tile__title pm-tussen">Welke gaat voor?</h2>' + opties('hoofd', h, l.map(k => [k, SPORT[k].naam, rest(k) + (l.length > 2 ? ' komen' : ' komt') + ' ernaast']), l.length > 2 ? 'pm-een' : '') : '')) +
      (h ? tegel('Je doel', opties('doel', A.doel, h === 'strength' ? [['strength', 'Sterker worden', 'Steeds meer gewicht aankunnen'], ['hypertrophy', 'Meer spiermassa', 'Grotere spieren, met meer sets en herhalingen']] : h === 'running'
        ? [['event', 'Een afstand halen', 'Van 5 km tot marathon'], ['fit', 'Fitter worden', 'Zonder einddatum, elke week rustig opbouwen']]
        : [['event', 'Een tocht of wedstrijd', 'Toertocht, granfondo, tijdrit of koers'], ['ftp', 'Sterker worden', 'Een hogere FTP, het vermogen dat je een uur volhoudt'], ['fit', 'Fitter worden', 'Zonder einddatum, elke week rustig opbouwen']], h === 'cycling' ? 'pm-een' : '')) : '');
  }

  function niveauTegel(k) {
    const x = A[k], w = W[k], L = W.limits, run = k === 'running', twee = duur().length > 1;
    const titel = twee ? SPORT[k].naam : 'Hoeveel ' + SPORT[k].doe + ' je nu?';
    let h;
    if (bekend(k)) {
      h = '<span class="pf-chip pf-chip--ok pf-chip--sm">Uit je laatste vier weken op Strava</span><div class="pm-feit">' + feit(w.perWeek + '×', 'per week') +
        (w.usualMin ? feit(uur(w.usualMin), 'gewone ' + SPORT[k].een) : '') + (w.longestMin ? feit(uur(w.longestMin), 'langste ' + SPORT[k].een) : '') + '</div>' +
        noot('Klopt dit niet, dan mist er een training in Strava. Je plan volgt wat daar staat.');
    } else {
      h = opties(k + '.niveau', x.niveau, run
        ? [['new', 'Ik begin net', 'Minder dan ' + L.runNoviceMaxKm + ' km gelopen in het afgelopen jaar'], ['back', 'Ik pak het weer op', 'Een maand of langer niet gelopen, daarvoor wel'], ['active', 'Ik loop al']]
        : [['new', 'Ik begin net', 'Minder dan ' + L.rideNoviceMaxRides + ' ritten in het afgelopen jaar'], ['back', 'Ik pak het weer op', L.rideRestartWeeks + ' weken of langer niet gefietst, daarvoor wel'], ['active', 'Ik fiets al']], 'pm-een');
      if (!run && x.niveau === 'back') h += '<h3 class="pm-tussen">Hoe lang lag je stil?</h3>' + opties('cycling.pauze', x.pauze, [['kort', 'Tot ' + L.rideRestartLongWeeks + ' weken'], ['lang', 'Langer']]);
      if (x.niveau === 'back' || x.niveau === 'active') {
        const n = x.niveau === 'back' && !run ? '' : kies(k + '.keer', 'Keer per week', x.keer, [1, 2, 3, 4, 5, 6].map(v => [v, v + ' keer']));
        h += (x.niveau === 'back' ? '<h3 class="pm-tussen">Hoeveel ' + (run ? 'liep' : 'fietste') + ' je vóór je stopte?</h3>' : '') +
          '<div class="pm-velden">' + n + kies(k + '.min', run ? 'Per keer' : 'Gewone rit', x.min, (run ? [10, 15, 20, 25, 30, 40, 50, 60, 75, 90] : [30, 45, 60, 75, 90, 120, 150]).map(v => [v, uur(v)])) +
          (run ? '' : kies('cycling.lang', 'Langste rit', x.lang, [30, 45, 60, 90, 120, 150, 180, 240, 300].filter(v => v >= x.min).map(v => [v, uur(v)]))) + '</div>';
      }
      if (x.niveau === 'new') h += noot(run ? 'Je begint met lopen en wandelen om en om. Een tempo hoef je nog niet te weten.' : 'Je begint met rustige ritten op praattempo. Een vermogensmeter heb je niet nodig.');
      if (x.niveau === 'back') h += noot('Je begint lager dan je gewend was, met rustige ' + SPORT[k].keer + ' op gevoel.');
      if (W.activities === 0 && S.koppelingen?.strava?.gekoppeld) h += noot('Je trainingen uit Strava komen nog binnen. Wil je daarop wachten, laad dan zo opnieuw.') + '<button type="button" class="pf-btn-text" data-doe="herlaad">Opnieuw laden</button>';
    }
    if (run && (bekend(k) || x.niveau === 'active' || x.niveau === 'back')) {
      h += '<div class="pm-opts pm-een pm-los"><button type="button" class="pm-opt" data-doe="letsel" aria-pressed="' + x.letsel + '"><b>Loopblessure gehad?</b><span>Tik aan als dat het afgelopen jaar was. Je plan bouwt dan rustiger op.</span></button></div>' +
        (x.letsel ? '<div class="pm-velden">' + invoer('running.letselDatum', 'Wanneer ongeveer?', x.letselDatum, 'type="date" max="' + W.today + '"') + '</div>' : '');
    }
    return tegel(titel, h) + (krachtHoofd() ? '' : bekend(k) || x.niveau === 'active' ? drempelTegel(k) : '');
  }

  function drempelTegel(k) {
    const x = A[k], L = W.limits;
    if (k === 'running') {
      return tegel('Hoe snel ben je?', opties('running.tempo', x.tempo, [
        ...(W.running.thresholdPace ? [['strava', 'Uit je trainingen', 'Drempeltempo ' + formatSecToPace(W.running.thresholdPace) + ' per km']] : []),
        ['zelf', 'Ik vul zelf een tijd in', 'Voluit gelopen in de laatste ' + L.raceMaxAgeWeeks + ' weken'], ['gevoel', 'Weet ik niet', 'Je begint met rustige loopjes op gevoel']], 'pm-een') +
        (x.tempo === 'zelf' ? '<div class="pm-velden">' + kies('running.afstand', 'Afstand', x.afstand, [[5, '5 km'], [10, '10 km'], [21.1, 'Halve marathon']]) + invoer('running.tijd', 'Tijd (mm:ss of u:mm:ss)', x.tijd, 'inputmode="text" autocomplete="off" placeholder="57:00"') + '</div>' : '') +
        noot('', 'pmTempo'));
    }
    return tegel('Hoe sterk ben je?', opties('cycling.ftp', x.ftp, [
      ...(W.cycling.ftp ? [['strava', 'FTP van ' + W.cycling.ftp + ' W', 'Uit je ritten met een vermogensmeter']] : []),
      ['zelf', 'Ik vul mijn vermogen in', 'Uit een test of een FTP die je kent'], ['gevoel', 'Weet ik niet', 'Je traint op gevoel, een vermogensmeter hoeft niet']], 'pm-een') +
      (x.ftp === 'zelf' ? '<div class="pm-velden">' + kies('cycling.soort', 'Wat weet je?', x.soort, [['20min', 'Beste 20 minuten'], ['ramp', 'Beste minuut van een ramptest'], ['ftp', 'Mijn FTP']]) + invoer('cycling.watt', 'Vermogen in watt', x.watt, 'type="number" inputmode="numeric" min="40" max="700"') + '</div>' : '') +
      noot('', 'pmFtp'));
  }

  // ── Stap doel ──────────────────────────────────────────────────────────────
  // Startwaarden komen uit de snelkeuzes van het doelformulier (goal-form.js);
  // een toertocht is een granfondo met een eigen afstand.
  const FIETS = [['tocht', 'Toertocht', 'Zelf de afstand kiezen', 'gran_fondo'], ['fondo', 'Granfondo', 'Lang, met beklimmingen', 'gran_fondo'], ['tt', 'Tijdrit', 'Alleen tegen de klok', 'time_trial'],
    ['klim', 'Klimtijdrit', 'Eén berg op', 'hill_climb_tt'], ['crit', 'Criterium', 'Korte rondes in een groep', 'criterium'], ['weg', 'Wegwedstrijd', 'Koers op de weg', 'road_race']];
  const LOOP = [['5k', '5 km'], ['10k', '10 km'], ['half_marathon', 'Halve marathon'], ['marathon', 'Marathon'], ['eigen', 'Andere afstand', 'Van 3 tot 42 km']];
  const KM = { tocht: [30, 250, 5, 100], fondo: [30, 250, 5, 140], eigen: [3, 42, 1, 12] };
  const fietst = () => hoofd() === 'cycling';
  const metKm = () => A.d.soort in KM;
  const loopKm = () => (A.d.soort === 'eigen' ? A.d.km : PFGoalForm.presetFor('running', A.d.soort).distance_km);
  const loopPreset = () => (A.d.soort === 'eigen' ? PFGoalForm.runPresetForKm(A.d.km) : A.d.soort);
  const fietsPreset = () => FIETS.find(f => f[0] === A.d.soort)[3];
  const duurBijKm = km => Math.max(60, Math.min(720, Math.round(km / W.limits.rideSpeedKmh * 4) * 15));
  // Boven deze grens rekent de engine altijd met een lange, gelijkmatige inspanning.
  const patroonTelt = () => A.d.duur <= W.limits.longRideMin && A.d.hm < W.limits.longRideElevation;
  const eigenDoel = () => (W.goal && W.goal.sport === hoofd() ? W.goal : null);
  const streeftijd = () => (!fietst() && A.d.loop === 'tijd' && loopActief() ? PFGoalForm.parseClock(A.d.tijd) : null);
  const loopActief = () => bekend('running') || A.running.niveau === 'active';

  function startDoel() {
    const d = A.d;
    d.km = KM[d.soort]?.[3] || 0; d.loop = 'uit'; d.tijd = '';
    if (!fietst() || d.soort === 'houd') return;
    const p = PFGoalForm.presetFor('cycling', fietsPreset());
    d.duur = d.soort === 'tocht' ? duurBijKm(d.km) : p.duration_min;
    d.hm = d.soort === 'tocht' ? 500 : p.elevation_m;
    d.rijd = p.effort_pattern;
  }

  function doelNaam() {
    if (!fietst()) return A.d.soort === 'eigen' ? A.d.km + ' km' : LOOP.find(l => l[0] === A.d.soort)[1];
    return FIETS.find(f => f[0] === A.d.soort)[1] + (metKm() ? ' ' + A.d.km + ' km' : '');
  }
  const doelDatum = () => (A.d.wanneer === 'kies' ? G?.date : A.d.wanneer === 'datum' ? A.d.datum : null);

  // Het doel in de vorm van POST /api/goal-events, of null zolang er iets mist.
  function event() {
    const d = A.d;
    if (A.doel !== 'event' || !d.soort || !hoofd()) return null;
    if (d.soort === 'houd') return eigenDoel();
    const date = doelDatum(), tijd = streeftijd();
    if (!date || date < W.today || (!fietst() && d.loop === 'tijd' && loopActief() && !(tijd > 0))) return null;
    const vast = { name: doelNaam(), date, priority: 'A', sport: hoofd(), days: 1 };
    return fietst()
      ? { ...vast, preset: fietsPreset(), duration_min: d.duur, elevation_m: d.hm, effort_pattern: patroonTelt() ? d.rijd : 'steady', surface: 'road' }
      : { ...vast, preset: loopPreset(), duration_min: tijd ? Math.round(tijd / 60) : null, surface: d.onder === 'heuvel' ? 'trail' : 'road' };
  }

  const schuif = (pad, label, [min, max, stap], v, tekst) => '<div class="pm-sch"><label for="pm-' + pad + '">' + label + '</label><output id="pmUit-' + pad.split('.')[1] + '">' + tekst + '</output><input type="range" class="we-range" id="pm-' + pad + '" data-schuif="' + pad.split('.')[1] + '" min="' + min + '" max="' + max + '" step="' + stap + '" value="' + v + '" style="--we-fill:' + ((v - min) / (max - min) * 100) + '%" aria-valuetext="' + tekst + '"></div>';
  const schuifTekst = (k, v) => (k === 'duur' ? uur(v) : k === 'hm' ? v + ' m' : v + ' km');

  function doelDetails() {
    const d = A.d;
    if (fietst()) {
      return tegel('Hoe lang en hoe zwaar?', (metKm() ? schuif('d.km', 'Afstand', KM[d.soort], d.km, schuifTekst('km', d.km)) : '') +
        schuif('d.duur', metKm() ? 'Verwachte duur' : 'Duur', metKm() ? [60, 720, 15] : [10, 300, 5], d.duur, schuifTekst('duur', d.duur)) +
        schuif('d.hm', 'Hoogtemeters', [0, 5000, 50], d.hm, schuifTekst('hm', d.hm)) +
        (patroonTelt() ? '<h3 class="pm-tussen">Hoe rijd je hem?</h3>' + opties('d.rijd', d.rijd, [['steady', 'Gelijkmatig', 'Op je eigen tempo'], ['variable', 'Wisselend', 'In een groep, met versnellingen']]) : ''));
    }
    return tegel('', (d.soort === 'eigen' ? schuif('d.km', 'Afstand', KM.eigen, d.km, schuifTekst('km', d.km)) : '') +
      (loopActief() ? '<h3 class="pm-tussen">Wat wil je bereiken?</h3>' + opties('d.loop', d.loop, [['uit', 'Uitlopen'], ['tijd', 'Een tijd lopen']]) +
        (d.loop === 'tijd' ? '<div class="pm-velden">' + invoer('d.tijd', 'Streeftijd (mm:ss of u:mm:ss)', d.tijd, 'inputmode="text" autocomplete="off" placeholder="' + (loopKm() > 12 ? '1:55:00' : '55:00') + '"') + '</div>' + noot('', 'pmStreef') : '') : '') +
      '<h3 class="pm-tussen">Hoe is het parcours?</h3>' + opties('d.onder', d.onder, [['vlak', 'Vooral vlak'], ['heuvel', 'Heuvels of trail']]));
  }

  const wekenTot = date => Math.floor((Date.parse(date) - Date.parse(G.startMonday)) / 6048e5) + 1;
  const krap = () => { const e = event(); return !!(e && G?.weeks && wekenTot(e.date) < G.weeks); };
  function wanneerTekst() {
    const date = doelDatum();
    if (!G || !date) return '';
    if (date < W.today) return 'Kies een datum die nog komt.';
    const n = wekenTot(date);
    if (!krap()) return n + (n === 1 ? ' week.' : ' weken.') + (G.weeks ? ' Genoeg tijd om rustig op te bouwen.' : '');
    return '<b>Dat is te kort om rustig naar dit doel op te bouwen.</b> Je hebt ' + n + (n === 1 ? ' week' : ' weken') + ' en daar zijn er ' + G.weeks + ' voor nodig. Je kunt door, maar reken er niet op dat je de hele afstand haalt. <button type="button" class="pf-btn-text" data-doe="neem">Kies ' + datum(G.date) + '</button>';
  }
  function streefTekst() {
    const t = streeftijd(), km = loopKm();
    if (!t) return 'Vul een tijd in, bijvoorbeeld ' + (km > 12 ? '1:55:00' : '55:00') + '.';
    const k = G?.predictedSec, traag = k ? Math.round((k - t) / 60) : 0;
    return 'Dat is ' + formatSecToPace(Math.round(t / km)) + ' per km. ' +
      (k ? 'Met je tempo van nu kom je uit op ongeveer ' + PFGoalForm.formatClock(Math.round(k / 30) * 30) + (traag >= 1 ? ', ' + traag + ' min langzamer.' : '. Dit doel is haalbaar.')
        : loopKm() > 21.1 ? 'Op de marathon is je tijd vooraf niet goed te voorspellen.' : 'Of dat haalbaar is, zie je na je eerste snelle loop.') + ' Je traint op je tempo van nu.';
  }

  function intensTegel() {
    const l = intensiteiten();
    if (l.length < 2) return '';
    return tegel('Hoe intensief wil je trainen?', opties('int', intensiteit(), l, 'pm-een') +
      (fietst() && A.doel !== 'fit' && !magStevig() ? noot('Twee harde trainingen per week kan vanaf ' + W.limits.hardMinRides + ' ritten per week en met een bekende FTP.') : '') +
      (intensiteit() === 'easy' && streeftijd() ? noot('<b>Voor een snellere tijd helpt één harde training per week.</b>') : ''));
  }

  function stapDoel() {
    const d = A.d, w = eigenDoel();
    if (A.doel !== 'event') return kop(teller(), 'Hoe intensief?', 'Je kunt dit later aanpassen.') + intensTegel();
    return kop(teller(), fietst() ? 'Wat ga je rijden?' : 'Welke afstand?', 'Je plan past zich aan je doel aan.') +
      tegel('Je doel', opties('d.soort', d.soort, [...(w ? [['houd', esc(w.name || 'Je huidige doel'), 'Je doel op ' + datum(w.date) + ' houden']] : []),
        ...(fietst() ? FIETS.map(f => f.slice(0, 3)) : LOOP)])) +
      (d.soort && d.soort !== 'houd' ? doelDetails() + tegel('Wanneer?', opties('d.wanneer', d.wanneer, [['datum', 'Ik heb een datum'], ['kies', 'Kies voor mij', G?.date ? '<span id="pmKies">' + datum(G.date) + '</span>' : '<span id="pmKies"></span>']]) +
        (d.wanneer === 'datum' ? '<div class="pm-velden">' + invoer('d.datum', 'Datum', d.datum, 'type="date" min="' + W.today + '"') + '</div>' : '') + noot('', 'pmWanneer')) : '') + (d.soort ? intensTegel() : '');
  }

  // Weken, datum en verwachte tijd bij het gekozen doel. Alleen de teksten
  // veranderen, zodat een schuif onder de vinger blijft staan.
  let nrDoel = 0, wachtDoel = null;
  function zetDoelTekst() {
    const zet = (id, t) => { const n = document.getElementById(id); if (n) n.innerHTML = t; };
    zet('pmKies', G?.date ? datum(G.date) : ''); zet('pmWanneer', wanneerTekst());
    if (document.getElementById('pmStreef')) zet('pmStreef', streefTekst());
    if (stap() === 'doel' && !klaar) document.getElementById('pmVerder').disabled = !magVerder();
  }
  async function haalDoel() {
    const d = A.d, n = ++nrDoel;
    if (!d.soort || d.soort === 'houd') { G = null; return; }
    const target = fietst() ? { preset: fietsPreset(), durationMin: d.duur, distanceKm: metKm() ? d.km : null } : { preset: loopPreset(), distanceKm: loopKm() };
    try {
      const r = await post('/api/plan/check', { week: A.week, answers: antwoorden(), target });
      if (n !== nrDoel) return;
      G = r.target; zetDoelTekst();
    } catch (e) { if (n === nrDoel) fout(e.message); }
  }
  function schuifDoel(e) {
    const k = e.target.dataset.schuif, v = Number(e.target.value), d = A.d;
    const toon = (key, val) => {
      const inp = document.getElementById('pm-d.' + key), t = schuifTekst(key, val);
      if (!inp) return;
      inp.value = val; inp.style.setProperty('--we-fill', ((val - inp.min) / (inp.max - inp.min) * 100) + '%'); inp.setAttribute('aria-valuetext', t);
      document.getElementById('pmUit-' + key).textContent = t;
    };
    if (k === 'km' && fietst()) { d.duur = Math.max(60, Math.min(720, Math.round(d.duur * v / d.km / 15) * 15)); toon('duur', d.duur); }
    d[k] = v; V = null; G = null; toon(k, v);
    if (e.type === 'change') { hertekenZelfde(); return; }
    clearTimeout(wachtDoel); wachtDoel = setTimeout(haalDoel, 250);
  }

  const krachtTegel = () => tegel('Welk krachtschema?', PFKracht.html(A.kracht, W.strength, { naast: duur().length ? (duur()[0] === 'running' ? 'lopen' : 'fietsen') : null, hoofd: krachtHoofd() }));
  function stapNiveau() {
    const d = duur(), tegels = d.map(niveauTegel);
    if (kracht()) tegels[krachtHoofd() ? 'unshift' : 'push'](krachtTegel());
    return kop(teller(), krachtHoofd() ? 'Hoe wil je trainen?' : d.every(bekend) ? 'Klopt dit?' : d.length > 1 ? 'Wat doe je nu?' : 'Hoe ' + SPORT[d[0]].doe + ' je nu?', krachtHoofd() ? 'Met je eigen schema of dat van ons.' : 'Je plan begint bij wat je al doet.') + tegels.join('');
  }

  function weekSom() {
    const m = (A.slots || []).reduce((t, s) => t + s.minutes, 0), n = (A.slots || []).length;
    return n ? n + (n === 1 ? ' training' : ' trainingen') + ', hoogstens ' + uur(m) + ' per week.' : 'Schuif een dag open.';
  }
  function tijdNoot() {
    const h = hoofd(), n = (A.slots || []).filter(s => s.modalities.includes(h)).length, adv = h === 'running' ? W.limits.runDaysAdvised : W.limits.rideDaysAdvised;
    if (kracht()) { const t = krachtNoot(); if (t || krachtHoofd()) return t || 'Dit is hoeveel tijd je hoogstens hebt. Kracht komt eerst, de rest schuift eromheen.'; }
    return !n ? '<b>Kies minstens één ' + (h === 'running' ? 'loopdag' : 'fietsdag') + '.</b>'
      : n < adv ? '<b>' + (n === 1 ? 'Eén keer' : n + ' keer') + ' per week kan.</b> ' + adv + ' keer is ons advies als je sneller vooruit wilt.'
        : 'Dit is je maximum per dag. Je eerste weken zijn korter; het plan groeit ernaartoe.';
  }
  // Wat er aan de krachtdagen te weinig, te kort of te veel is. Grenzen van de server.
  function krachtNoot() {
    const L = W.strength.limits, l = (A.slots || []).filter(s => s.modalities.includes('strength')), n = new Set(l.map(s => s.day)).size;
    const [min, max] = krachtHoofd() ? L.goalRange : [L.supportAdvised, L.supportRange[1]];
    const andere = (A.slots || []).filter(s => !s.modalities.includes('strength')).length;
    if (!n) return '<b>Kies nog een krachtdag.</b> ' + (gekozen().length > 1 ? 'Tik op + bij een dag, of op de naam van een training, en kies Kracht.' : 'Schuif een dag open.');
    if (l.some(s => s.minutes < L.sessionMin)) return '<b>Reken op minstens ' + L.sessionMin + ' minuten per krachttraining.</b> Een korter vak blijft leeg.';
    if (n > max) return '<b>' + n + ' keer kracht is te veel' + (krachtHoofd() ? '' : ' naast je ' + (hoofd() === 'running' ? 'lopen' : 'fietsen')) + '.</b> Je plan gebruikt er ' + max + '.';
    if (n < min) return krachtHoofd() ? '<b>Eén keer per week is weinig.</b> Kies er minstens ' + min + ' voor je doel.' : '<b>Eén keer kracht per week kan.</b> ' + min + ' keer is ons advies.';
    if (krachtHoofd() && andere > L.enduranceSessions) return '<b>Je plan gebruikt ' + L.enduranceSessions + ' duurtrainingen per week.</b> Zo blijft er genoeg over voor je kracht.';
    return '';
  }
  const stapTijd = () => kop(teller(), 'Hoeveel tijd heb je?', '<span id="pmSom">' + weekSom() + '</span>') +
    tegel('', (A.slotsVan === 'strava' ? '<span class="pf-chip pf-chip--ok pf-chip--sm">Ingevuld uit je laatste weken</span>' : '') + '<div id="pmWeek"></div>' + noot(tijdNoot(), 'pmTijd'));

  // ── Voorbeeld ──────────────────────────────────────────────────────────────
  const komma = n => String(n).replace('.', ',');
  // Eén regel per training, gelezen uit de blokken van de planner.
  function uitlegSessie(s) {
    const bl = s.blokken || [], werk = bl.filter(b => b.type === 'work');
    const kern = werk.find(b => b.herhalingen > 1) || werk[0] || bl[0];
    if (!kern) return '';
    if (s.runWalk && s.runWalk.wandelen) {
      const n = werk.reduce((t, b) => t + (b.herhalingen || 1), 0);
      return komma(bl[0].duration) + ' min wandelen, ' + n + ' × ' + komma(kern.duration) + ' min lopen met steeds ' + komma(kern.herstelBlok?.duration ?? 0) + ' min wandelen, ' + komma(bl[bl.length - 1].duration) + ' min wandelen';
    }
    const doel = kern.paceMinSec && kern.paceMaxSec ? formatSecToPace(kern.paceMinSec) + ' tot ' + formatSecToPace(kern.paceMaxSec) + ' per km'
      : kern.paceMinSec ? 'Rustiger dan ' + formatSecToPace(kern.paceMinSec) + ' per km'
        : kern.wattMin && kern.wattMax ? kern.wattMin + ' tot ' + kern.wattMax + ' W' : '';
    const zwaar = kern.herhalingen > 1 || /^(Z[3-6]|SS)$/.test(kern.zone || '');
    const vorm = kern.herhalingen > 1 ? kern.herhalingen + ' × ' + komma(kern.duration) + ' min' : '';
    return [vorm, doel || (kern.opGevoel && kern.structuur ? kern.structuur : zwaar ? 'Stevig, je kunt nog losse woorden zeggen' : 'Zo rustig dat je nog kunt praten')].filter(Boolean).join(', ');
  }
  const kleur = s => (s.type === 'strength' ? '--chart-cad' : /run/i.test(s.type) ? '--chart-hr' : '--accent2');

  function prognose() {
    const f = V.forecast.filter(w => w.minutes);
    if (f.length < 2) return '';
    const top = Math.max(...f.map(w => w.minutes.total), 1), ti = f.findIndex(w => w.minutes.total === top), doelweek = V.forecast.some(w => w.weeks_to_event != null);
    const licht = w => w.is_deload || w.phase === 'taper' || w.phase === 'race_week';
    const naam = w => (w.is_deload ? 'Rustweek' : FASE[w.phase] || 'Basis');
    return tegel(doelweek ? 'Tot je doel: ' + f.length + ' weken' : 'De eerste ' + f.length + ' weken',
      noot('Trainingstijd per week, van ' + uur(f[0].minutes.total) + ' in week 1' + (ti > 0 ? ' naar ' + uur(top) + ' in week ' + (ti + 1) : '') + '.') +
      '<div class="pm-gr" aria-hidden="true">' + f.map((w, i) => '<div class="' + (licht(w) ? 'is-licht' : '') + '" title="Week ' + (i + 1) + ': ' + uur(w.minutes.total) + '">' + (i === 0 || i === ti ? '<b>' + (top < 120 ? w.minutes.total : Math.floor(w.minutes.total / 60) + ':' + String(w.minutes.total % 60).padStart(2, '0')) + '</b>' : '') + '<i style="height:' + Math.max(4, Math.round(w.minutes.total / top * 96)) + 'px"></i></div>').join('') + '</div>' +
      noot((f.some(licht) ? 'Lichte balken zijn rustigere weken. ' : '') + (doelweek ? 'De laatste weken train je minder, zodat je uitgerust start.' : 'Daarna gaat je plan gewoon door.')) +
      '<details class="pm-meer"><summary>Alle weken bekijken</summary>' + f.map((w, i) => '<div class="pl-row"><span>Week ' + (i + 1) + ', ' + naam(w).toLowerCase() + '</span><b>' + uur(w.minutes.total) + '</b></div>').join('') + '</details>');
  }

  // Dagen die iemand op Week al los had ingevuld, gaan voor de vaste week.
  function eigenDagen() {
    const l = W.ownDays.filter(d => d >= (A.week === 'deze' ? W.today : V.week_start) && (Date.parse(d) - Date.parse(V.week_start)) / 864e5 < 7).map(d => DAG[new Date(d + 'T12:00:00').getDay()].toLowerCase());
    if (!l.length) return '';
    return noot('Voor ' + (l.length > 1 ? l.slice(0, -1).join(', ') + ' en ' : '') + l[l.length - 1] + ' had je op Week al iets ingevuld. Dat gaat deze ene week voor.');
  }

  // Canonmeldingen bij kracht. Naast een duursport staat het verloop erbij, want de
  // prognose ernaast gaat dan over de trainingstijd.
  function krachtUitleg() {
    const d = V.strength;
    if (!d) return '';
    const eigen = d.source === 'eigen' && Object.keys(d.trainings).length > 1 ? noot('Je trainingen wisselen elkaar af in de volgorde van je schema. Mis je er een, dan is die daarna als eerste aan de beurt.') : '';
    return tegel('Je kracht', PFKracht.meldingen(d, true) + eigen + '<details class="pm-meer"><summary>Meer over je kracht</summary>' + PFKracht.meldingen(d, false) + (duur().length ? PFKracht.verloopHtml(d) : '') + '</details>');
  }

  function stapVoorbeeld() {
    if (!V) return kop('Je eerste week', 'Je plan wordt gemaakt.', 'Een paar tellen.') + tegel('', '<span class="pf-skel" style="height:220px"></span>');
    if (V.fout) return kop('Je eerste week', 'Dat lukte niet.', esc(V.fout)) + tegel('', '<button type="button" class="pf-btn-soft" data-doe="opnieuw">Probeer opnieuw</button>');
    const dagen = Object.entries(V.days).flatMap(([d, l]) => [...l].sort((a, b) => (a.timeOfDay || '').localeCompare(b.timeOfDay || '')).map((s, i) => [d, s, i, l.length]));
    const rij = ([d, s, i, n]) => {
      const isKracht = s.type === 'strength' && !!s.strengthSource, open = isKracht && A.kracht.open === s.strengthTrainingId;
      const uitleg = [n > 1 ? PFWeekEditor.partLabel(s.timeOfDay) : '', isKracht ? PFKracht.samenvatting(s, V.strength) : uitlegSessie(s)].filter(Boolean).join('. ');
      const lijst = isKracht ? PFKracht.oefeningenHtml(s, V.strength, { open: A.kracht.wissel }) : '';
      return '<div class="pm-ses' + (i ? ' is-zelfde' : '') + '"><b>' + (i ? '' : DAG[new Date(d + 'T12:00:00').getDay()]) + '</b><u style="background:var(' + kleur(s) + ')"></u><div><strong>' + PFSessionName.glue(esc(PFSessionName.name(s).replace(/^Kracht: /, ''))) + '</strong><span>' + esc(uitleg) + '</span></div><em>' + uur(s.duration || 0) + '</em></div>' +
        (lijst ? '<details class="pm-meer pm-oefs" data-training="' + esc(s.strengthTrainingId) + '"' + (open ? ' open' : '') + '><summary>Oefeningen bekijken</summary>' + lijst + '</details>' : '');
    };
    const waarom = (V.diagnostics || []);
    const waarsch = waarom.filter(n => n.tone === 'warn'), info = waarom.filter(n => n.tone !== 'warn');
    return kop(V.week_start === W.monday ? 'Deze week' : 'Week van ' + datum(V.week_start), 'Dit wordt je plan.', event() ? esc(event().name) + ' op ' + datum(event().date) + '.' : A.doel === 'ftp' ? 'Gericht op een hogere FTP.' : A.doel === 'strength' ? 'Gericht op sterker worden.' : A.doel === 'hypertrophy' ? 'Gericht op meer spiermassa.' : 'Elke week rustig opbouwen.') +
      '<div class="pm-duo"><div>' + tegel('Je eerste week', (dagen.length ? dagen.map(rij).join('') : noot(V.week_start === W.monday ? 'Deze week is er geen dag meer over. Begin maandag, dan staat er een volle week.' : 'In deze week past nog geen training. Maak bij de vorige stap een dag langer.')) + eigenDagen()) + krachtUitleg() +
      (krap() ? tegel('', noot('<b>Je datum is krap.</b> Rustig opbouwen duurt ' + G.weeks + ' weken. Zie dit als een begin en reken niet op de hele afstand.')) : '') +
      (waarsch.length || info.length ? tegel('', waarsch.map(n => '<p class="pl-note"><b>' + esc(n.title) + '.</b> ' + esc(n.text) + '</p>').join('') +
        (info.length ? '<details class="pm-meer"><summary>Waarom zo?</summary>' + info.map(n => '<p class="pl-note"><b>' + esc(n.title) + '.</b> ' + esc(n.text) + '</p>').join('') + '</details>' : '')) : '') +
      '</div><div>' + (duur().length ? prognose() : tegel('Hoe gaat het verder?', PFKracht.verloopHtml(V.strength))) + tegel('Wanneer begin je?', opties('week', A.week, [['volgende', 'Maandag', 'Een volle eerste week'], ['deze', 'Vandaag', 'De rest van deze week']])) + '</div></div>';
  }

  const hevyTegel = () => '<h2 class="pf-tile__title">Je krachtschema in Hevy</h2>' + PFKracht.hevyHtml(W.strength);
  const stapKlaar = () => kop('Klaar', 'Je plan staat.', klaar.autoPlan ? 'Elke zondag staat de volgende week voor je klaar, aangepast aan wat je hebt gedaan.' : 'Een volgende week plan je op Week met Plan opnieuw maken.') +
    (klaar.message ? tegel('', noot('Er is nog geen week gepland: ' + esc(klaar.message))) : '') +
    (kracht() && A.kracht.bron === 'peakform' ? '<section class="pf-tile" id="pmHevy">' + hevyTegel() + '</section>' : '') +
    tegel('Komt er iets tussen?', noot('Tik op Week een dag weg of maak hem korter en maak je plan opnieuw. De rest van de week schuift mee.')) +
    '<div class="wl-nav"><span></span><button type="button" class="pf-btn-soft pf-btn-soft--primary" data-doe="naarweek">Bekijk mijn week</button></div>';

  // ── Tekenen ────────────────────────────────────────────────────────────────
  function teken(focus) {
    const r = el();
    if (!r) return;
    if (!W) { r.innerHTML = '<span class="pf-skel" style="height:220px"></span>'; return; }
    try { sessionStorage.setItem(BEWAAR, JSON.stringify(A)); } catch (e) { /* concept is gemak */ }
    if (klaar) r.innerHTML = stapKlaar();
    else {
      const n = stappen().length - 1, s = stap();
      const doos = { sport: stapSport, niveau: stapNiveau, doel: stapDoel, tijd: stapTijd, voorbeeld: stapVoorbeeld }[s]();
      const i = doos.indexOf('</header>') + 9;
      r.innerHTML = doos.slice(0, i) + (s === 'voorbeeld' ? '' : '<div class="pm-bar" aria-hidden="true">' + Array.from({ length: n }, (_, j) => '<i class="' + (j <= A.stap ? 'is-aan' : '') + '"></i>').join('') + '</div>') +
        '<div id="pmMsg" role="alert" class="hidden"></div>' + doos.slice(i) +
        '<div class="wl-nav"><button type="button" class="pf-btn-text' + (A.stap ? '' : ' invisible') + '" data-doe="terug">Terug</button><button type="button" class="pf-btn-soft pf-btn-soft--primary" id="pmVerder" data-doe="verder">' + (s === 'voorbeeld' ? 'Start dit plan' : stappen()[A.stap + 1] === 'voorbeeld' ? 'Bekijk mijn plan' : 'Verder') + '</button></div>';
      document.getElementById('pmVerder').disabled = !magVerder();
      if (s === 'tijd') zetWeek();
      if (s === 'niveau') { rekenMee(); if (kracht()) PFKracht.laadRoutines(A.kracht, W.strength, () => { if (stap() === 'niveau' && !klaar) hertekenZelfde(); }); }
      if (s === 'doel') { zetDoelTekst(); if (!G) haalDoel(); }
    }
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  }

  function hertekenZelfde() {
    const f = document.activeElement, pad = f?.dataset?.pad, waarde = f?.dataset?.waarde, doe = f?.dataset?.doe, id = f?.id;
    teken();
    const r = el();
    (id && document.getElementById(id) || pad && r.querySelector('[data-pad="' + pad + '"][data-waarde="' + waarde + '"]') || doe && r.querySelector('[data-doe="' + doe + '"]'))?.focus({ preventScroll: true });
  }

  function fout(t) {
    const m = document.getElementById('pmMsg');
    if (!m) return;
    m.className = t ? 'alert alert-error' : 'hidden';
    m.textContent = t || '';
    if (t) m.scrollIntoView({ block: 'nearest' });
  }

  const post = (pad, body) => api(pad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const doelBody = () => (event() ? { goal: event() } : {});

  // Tempo onder stap 2, zodra het antwoord compleet is.
  let wacht = null;
  function rekenMee() {
    clearTimeout(wacht);
    const t = document.getElementById('pmTempo');
    if (!t) return;
    if (A.running.tempo === 'gevoel') { t.textContent = 'Je tempo komt erbij zodra er een snelle loop op Strava staat, of als je hier later een tijd invult.'; return; }
    if (A.running.tempo === 'strava') { t.textContent = tempoTekst(W.running.easyPace); return; }
    if (!(PFGoalForm.parseClock(A.running.tijd) > 0)) { t.textContent = ''; return; }
    wacht = setTimeout(async () => {
      try {
        const { easyPace } = await post('/api/plan/check', { answers: { mainSport: 'running', goalType: 'fit', race: { distanceKm: Number(A.running.afstand), timeSec: PFGoalForm.parseClock(A.running.tijd) } } });
        t.textContent = tempoTekst(easyPace);
      } catch (e) { t.textContent = e.message; }
    }, 350);
  }
  const tempoTekst = p => (p ? 'Rustig lopen wordt ongeveer ' + formatSecToPace(p[0]) + ' tot ' + formatSecToPace(p[1]) + ' per km.' : '');

  function zetWeek() {
    PFWeekEditor.mountPattern(document.getElementById('pmWeek'), {
      slots: A.slots || [], sports: sporten(), monday: W.monday,
      onChange: slots => {
        A.slots = slots; A.slotsVan = 'zelf'; V = null;
        document.getElementById('pmSom').textContent = weekSom();
        document.getElementById('pmTijd').innerHTML = tijdNoot();
        document.getElementById('pmVerder').disabled = !magVerder();
        try { sessionStorage.setItem(BEWAAR, JSON.stringify(A)); } catch (e) { /* concept is gemak */ }
      },
    });
  }

  // Eerste invulling van de week: eigen vast patroon, anders vaste dagen uit de
  // historie, anders een voorstel bij niveau en doel. Wat iemand zelf schoof, blijft.
  async function vulWeek() {
    const check = await post('/api/plan/check', { answers: antwoorden(), ...doelBody() });
    if (A.slotsVan === 'zelf' && (A.slots || []).every(s => s.modalities.every(m => A.sport[m]))) return;
    // Een eigen patroon of historie zonder kracht krijgt van de server krachtdagen erbij.
    const metKracht = async l => (kracht() ? (await post('/api/plan/check', { answers: antwoorden(), ...doelBody(), slots: l })).slots : l);
    const past = l => (l || []).map(s => ({ ...s, modalities: s.modalities.filter(m => A.sport[m]) })).filter(s => s.modalities.length);
    const bruikbaar = l => l.some(s => s.modalities.includes(hoofd()));
    const eigen = past(W.weekPattern);
    if (bruikbaar(eigen)) { A.slots = await metKracht(eigen); A.slotsVan = 'patroon'; return; }
    let uit = [];
    if (duur().some(bekend)) { try { uit = past((await api('/api/week-pattern/suggestion')).slots); } catch (e) { /* dan het voorstel */ } }
    A.slots = bruikbaar(uit) ? await metKracht(uit) : check.slots;
    A.slotsVan = bruikbaar(uit) ? 'strava' : 'voorstel';
  }

  // stil: na een andere oefening blijft de week staan tot de nieuwe er is.
  async function haalVoorbeeld(stil) {
    const n = ++nr;
    if (stil !== true) { V = null; teken(); }
    let uit;
    try { uit = await post('/api/weekplan/preview', { week: A.week, answers: antwoorden(), slots: A.slots, ...doelBody() }); if (uit.message) uit = { fout: uit.message }; }
    catch (e) { uit = { fout: e.message }; }
    if (n !== nr) return;
    V = uit;
    if (stil === true) hertekenZelfde(); else teken();
  }

  async function verder() {
    const s = stap(), b = document.getElementById('pmVerder');
    if (!magVerder()) return;
    b.disabled = true; fout('');
    try {
      if (s === 'voorbeeld') {
        b.textContent = 'Plan opslaan';
        klaar = await post('/api/plan/start', { week: A.week, answers: antwoorden(), slots: A.slots, ...doelBody() });
        try { sessionStorage.removeItem(BEWAAR); } catch (e) { /* niets */ }
        if (S.account) S.account.onboardingKlaar = true;
        // Het plan staat; verversen van de andere tabs mag dat niet laten mislukken.
        try { await loadUserData(); await loadAvailabilitySlots(); } catch (e) { console.warn('Verversen na plan:', e.message); }
      } else {
        if (s === 'niveau') {
          const { unknownExercises: u } = await post('/api/plan/check', { answers: antwoorden() });
          // Een onbekende oefening: eerst de spiergroep, anders telt hij niet mee voor je benen.
          if (kracht() && u.length) { A.kracht.vraag = u; teken('kr-spier-0'); document.getElementById('krSpier').scrollIntoView({ block: 'center' }); return; }
        }
        if (stappen()[A.stap + 1] === 'tijd') await vulWeek();
        A.stap++;
        if (stap() === 'voorbeeld') { haalVoorbeeld(); window.scrollTo(0, 0); return; }
      }
      teken('pmTitle'); window.scrollTo(0, 0);
    } catch (e) { teken(); fout(e.message); }
  }

  async function later() {
    try { await post('/api/data', { settings: { onboardingDone: S.data?.settings?.onboardingDone || new Date().toISOString() } }); if (S.account) S.account.onboardingKlaar = true; } catch (e) { fout(e.message); return; }
    showTab('week');
  }

  // Zet een antwoord en ruimt op wat er niet meer bij past.
  function zet(pad, waarde) {
    const [a, b] = pad.split('.');
    const eerst = hoofd();
    if (a === 'sport') { A.sport[b] = !A.sport[b]; if (!A.sport[A.hoofd]) A.hoofd = null; }
    else if (b) A[a][b] = typeof A[a][b] === 'number' ? Number(waarde) : waarde;
    else A[a] = waarde;
    if ((a === 'sport' || a === 'hoofd')) {
      if (hoofd() !== eerst && (hoofd() !== 'cycling' && A.doel === 'ftp' || krachtHoofd() !== ['strength', 'hypertrophy'].includes(A.doel))) A.doel = null;
      if (hoofd() !== eerst) A.d.soort = null;
      if (A.slotsVan !== 'zelf') A.slots = null;
    }
    if (a === 'cycling' && A.cycling.lang < A.cycling.min) A.cycling.lang = A.cycling.min;
    if (pad === 'd.soort') startDoel();
    if (a === 'd' && b === 'soort' || a === 'running' || a === 'cycling') G = null;
    if (a !== 'week') V = null;
  }

  function klik(e) {
    const b = e.target.closest('button');
    if (!b || !el().contains(b) || b.closest('#pmWeek')) return;
    if (b.dataset.kr) { if (PFKracht.klik(A.kracht, b)) { V = null; if (A.slotsVan !== 'zelf') A.slots = null; hertekenZelfde(); } return; }
    if (b.dataset.krdoe) { krachtDoe(b); return; }
    if (b.dataset.pad) { zet(b.dataset.pad, b.dataset.waarde); if (b.dataset.pad === 'week') haalVoorbeeld(); else hertekenZelfde(); return; }
    ({ verder, later,
      terug: () => { nr++; A.stap = Math.max(0, A.stap - 1); teken('pmTitle'); window.scrollTo(0, 0); },
      neem: () => { A.d.wanneer = 'kies'; V = null; hertekenZelfde(); },
      letsel: () => { A.running.letsel = !A.running.letsel; hertekenZelfde(); },
      opnieuw: haalVoorbeeld, herlaad: () => laad(true),
      naarweek: () => { const vooruit = klaar.week_start > W.monday; open.vers = true; showTab('week'); if (typeof changeWeek === 'function') { changeWeek(0); if (vooruit) changeWeek(1); } },
    })[b.dataset.doe]?.();
  }

  function krachtDoe(b) {
    const doe = b.dataset.krdoe, k = A.kracht;
    if (doe === 'hevy' || doe === 'vervang') { PFKracht.naarHevy(W.strength, doe === 'vervang', () => { const t = document.getElementById('pmHevy'); if (t) t.innerHTML = hevyTegel(); }); return; }
    k.open = b.closest('[data-training]').dataset.training;
    if (doe === 'wissel') { k.wissel = k.wissel === b.dataset.id ? null : b.dataset.id; hertekenZelfde(); return; }
    k.swaps = PFKracht.wisselIn(k.swaps, V.strength, b.dataset.van, b.dataset.naar); k.wissel = null;
    b.closest('.kr-alt').querySelectorAll('button').forEach(x => { x.disabled = true; });
    haalVoorbeeld(true);
  }

  function wijzig(e) {
    if (e.target.dataset?.krveld) {
      if ((e.type === 'input') !== (e.target.tagName !== 'SELECT')) return;
      PFKracht.veld(A.kracht, e.target); V = null;
      document.getElementById('pmVerder').disabled = !magVerder();
      return;
    }
    if (e.target.dataset?.schuif) { schuifDoel(e); return; }
    const v = e.target.dataset?.veld;
    if (!v || (e.type === 'input') !== (e.target.tagName === 'INPUT')) return;
    zet(v, e.target.value);
    if (e.type === 'change') { hertekenZelfde(); return; }
    // Typen tekent niet opnieuw, anders gaat een klik op Verder verloren.
    document.getElementById('pmVerder').disabled = !magVerder();
    if (v === 'running.tijd') rekenMee();
    if (v.startsWith('d.')) zetDoelTekst();
  }

  async function laad(houd) {
    W = null; teken();
    try { W = await api('/api/plan/start'); }
    catch (e) { el().innerHTML = '<section class="pf-tile"><p class="pl-note">Laden mislukt: ' + esc(e.message) + '</p><button type="button" class="pf-btn-soft" data-doe="herlaad">Probeer opnieuw</button></section>'; return; }
    if (!houd || !A) {
      A = leeg(); PFKracht.vooraf(A.kracht, W.strength);
      try { const c = JSON.parse(sessionStorage.getItem(BEWAAR)); if (c && c.running && c.cycling) A = { ...A, ...c, d: { ...A.d, ...c.d }, kracht: { ...A.kracht, ...c.kracht }, stap: Math.min(c.stap || 0, 1) }; } catch (e) { /* opnieuw beginnen */ }
      if (!A.running.tempo && W.running.thresholdPace) A.running.tempo = 'strava';
      if (!A.cycling.ftp && W.cycling.ftp) A.cycling.ftp = 'strava';
      if (W.injuryDate && !A.running.letselDatum) { A.running.letsel = true; A.running.letselDatum = W.injuryDate; }
      if (!hoofd()) A.stap = 0;
    }
    teken();
  }

  function open() {
    const r = el();
    if (!r) return;
    if (!r.dataset.klaar) {
      r.dataset.klaar = '1';
      r.addEventListener('click', klik);
      r.addEventListener('input', wijzig);
      r.addEventListener('change', wijzig);
    }
    klaar = null; V = null;
    laad();
  }

  window.PFPlanMaken = { open, uitlegSessie };
  if (currentTab === 'planmaken') open();
})();
