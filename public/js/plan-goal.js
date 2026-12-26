// Het plan tot het doel op het scherm (PLA4): op Doelen het hele plan per week en dag,
// op Vandaag, Week en Doelen wat er waarom wijzigde, met terugzetten en voorstellen.
// Alles komt uit GET /api/plan/goal. Dit bestand kiest en maakt op, het rekent geen
// training uit; het optellen van trainingen in de kop is het enige tellen hier.
// app.js levert de koppeling met de rest van de pagina via PFPlanDoel.init. De browser
// leest window.PFPlanDoel, de tests require() dit bestand.
(function (root) {
  'use strict';

  const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const DAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
  const PHASE = { base: ['Basis', '--chart-speed'], build: ['Opbouw', '--accent2'], peak: ['Piek', '--chart-hr'], taper: ['Taper', '--chart-cad'], race_week: ['Wedstrijdweek', '--chart-cad'] };
  const SPORT = { cycling: ['Fiets', '--accent2'], running: ['Loop', '--chart-hr'], strength: ['Kracht', '--chart-cad'], other: ['Overig', '--muted'] };
  const RECENT_DAYS = 7;   // zo lang blijft een wijziging op Vandaag en Week staan
  const SEEN_KEY = 'pf-plan-gezien';

  const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const lower = s => (s.charAt(0).toLowerCase() + s.slice(1)).replace('sweet Spot', 'sweet spot');
  const nl = v => String(v).replace('.', ',');
  const ms = iso => Date.parse(iso + 'T00:00:00Z');
  const addDays = (iso, n) => new Date(ms(iso) + n * 864e5).toISOString().slice(0, 10);
  const dayIndex = iso => (new Date(ms(iso)).getUTCDay() + 6) % 7;
  const mondayOf = iso => addDays(iso, -dayIndex(iso));
  const dateLabel = iso => { const [, m, d] = iso.split('-').map(Number); return d + ' ' + MONTHS[m - 1]; };
  const dayLabel = iso => DAYS[dayIndex(iso)] + ' ' + dateLabel(iso);
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const duration = min => (min < 60 ? min + ' min' : Math.floor(min / 60) + ':' + String(min % 60).padStart(2, '0') + ' u');
  const pace = sec => Math.floor(sec / 60) + ':' + String(Math.round(sec % 60)).padStart(2, '0');

  // ── Trainingen in gewone woorden ──────────────────────────────────────────
  // "3×10min" wordt "3 × 10 min"; de regel van het plan zelf blijft de bron.
  const tidy = t => String(t || '').replace(/(\d)\s*×\s*(\d)/g, '$1 × $2').replace(/(\d)min\b/g, '$1 min');
  // Een getal en zijn eenheid blijven op één regel (alleen op het scherm, na esc).
  const glue = t => t.replace(/(\d) (×|min|u|W|km)(?![a-z])/g, '$1\u00a0$2').replace(/× (\d)/g, '×\u00a0$1');
  function name(s) {
    const run = s.type === 'running', type = s.session_type || s.sessionType;
    if (type === 'endurance' && /^Duur Z2/.test(s.title)) return run ? 'Rustige duurloop' : 'Rustige duurrit';
    if (type === 'recovery' && /^Herstel Z1/.test(s.title)) return run ? 'Herstelloop' : 'Herstelrit';
    const t = tidy(s.title).replace(/ \d+:\d\d-\d+:\d\d\/km/, '').replace(/ Z\d(?= )/, '')
      .replace(new RegExp('\\s' + s.duration + ' min(?! aaneen)'), '').replace(' op gevoel', '').replace(/ min Z2$/, ' min rustig').trim();
    return t || (SPORT[s.type] || SPORT.other)[0];
  }
  // Korter, voor een cel van het overzicht.
  const shortName = s => name(s).replace('Rustige duur', 'Duur').replace('Rustige loop', 'Rustig').replace('Lopen en wandelen ', 'Loop ').replace(/ × /g, '×').replace(/ min(?= klim|$)/, '').replace('Kracht ', '')
    .replace('full body', 'Kracht').replace('bovenlichaam', 'Kracht').replace(', lichte week', ' licht').replace(/^Kort: /, '').replace(/^./, c => c.toUpperCase());

  const target = b => (b.wattMax ? (b.wattMin ? b.wattMin + '-' + b.wattMax : 'tot ' + b.wattMax) + ' W'
    : b.paceMinSec ? (b.paceMaxSec ? pace(b.paceMinSec) + '-' + pace(b.paceMaxSec) : pace(b.paceMinSec) + ' of rustiger') + ' per km' : '');
  // Eén regel onder de naam: het doel van het belangrijkste blok.
  function detail(s) {
    const work = (s.blokken || []).filter(b => b.type === 'work');
    const main = work.find(b => b.herhalingen > 1) || work[work.length - 1];
    if (!main) return '';
    if (main.opGevoel) return main.structuur || 'Op gevoel';
    return ['Zone ' + String(main.zone || '').replace('Z', ''), target(main)].filter(Boolean).join(', ');
  }
  function blockRows(s) {
    const what = b => (b.wandelen ? 'wandelen' : { warmup: 'warming-up', cooldown: 'uitrijden' }[b.type] || '');
    return (s.blokken || []).map(b => {
      const label = b.type === 'cooldown' && s.type === 'running' && !b.wandelen ? 'uitlopen' : what(b);
      const rest = b.herstelBlok;
      return '<li><b>' + (b.herhalingen > 1 ? b.herhalingen + ' × ' : '') + nl(b.duration) + ' min</b><span>' +
        esc([label, b.opGevoel ? (b.wandelen ? '' : lower(b.structuur || 'op gevoel')) : 'zone ' + String(b.zone || '').replace('Z', ''), target(b)].filter(Boolean).join(', ')) +
        (rest ? ', steeds ' + nl(rest.duration) + ' min ' + (rest.wandelen ? 'wandelen' : 'rustig') + ' ertussen' : '') + '</span></li>';
    }).join('');
  }
  function stepText(s) {
    if (s.recoveryHit || s.short) return 'Kort maar op tempo: zo blijft de scherpte terwijl je herstelt.';
    const st = s.planStep || s.step;
    if (!st || st.vorige == null) return '';
    return st.niveau > st.vorige ? 'Een stap zwaarder dan de vorige keer.' : st.niveau < st.vorige ? 'Een stap lichter dan de vorige keer.' : 'Dezelfde stap als de vorige keer.';
  }

  // ── Kiezen uit het plan ───────────────────────────────────────────────────
  const eventsOf = plan => plan.weeks.flatMap(w => w.events || []).sort((a, b) => (a.date < b.date ? -1 : 1));
  const lastGoal = plan => { const l = eventsOf(plan); return l[l.length - 1] || null; };
  const goalName = e => e.name || 'je ' + e.priority + '-doel';
  const openSessions = (plan, today) => plan.weeks.reduce((n, w) => n + (w.sessions || []).filter(s => s.date >= today).length, 0);

  function headline(view, today) {
    const { plan, proposals = [] } = view;
    if (proposals.length) return ['Er ligt een voorstel klaar.', 'Je plan verandert pas als jij kiest.'];
    const goal = lastGoal(plan), n = plural(openSessions(plan, today), 'training', 'trainingen');
    return goal ? ['Je plan staat tot en met ' + goalName(goal) + '.', 'Nog ' + n + ', per dag uitgeschreven.']
      : ['Je plan staat ' + plan.weeks.length + ' weken vooruit.', cap(n) + ', per dag uitgeschreven. Met een doeldatum loopt het door tot die dag.'];
  }

  // Aaneengesloten weken met dezelfde fase; taper en wedstrijdweek horen bij elkaar.
  function phaseBlocks(weeks) {
    const out = [];
    for (const w of weeks) {
      const key = w.phase === 'race_week' ? 'taper' : w.phase, last = out[out.length - 1];
      if (last && last.key === key) last.weeks.push(w); else out.push({ key, weeks: [w] });
    }
    return out;
  }
  // De sport waar de lange training bij hoort: die van het doel, anders de meest geplande duursport.
  function mainSport(weeks) {
    const goal = weeks.flatMap(w => w.events || []).find(e => e.priority === 'A');
    if (goal) return goal.sport;
    const n = t => weeks.reduce((k, w) => k + (w.sessions || []).filter(s => s.type === t).length, 0);
    return n('running') > n('cycling') ? 'running' : n('cycling') ? 'cycling' : null;
  }
  const longest = (w, sport) => (w.sessions || []).filter(s => s.type === sport).sort((a, b) => b.duration - a.duration)[0] || null;
  const fromTo = (a, b) => (a === b ? a : 'van ' + a + ' naar ' + b);
  function blockText(block, sport) {
    if (block.key === 'taper') return 'De uren gaan omlaag, het zware werk blijft kort. Zo sta je fris aan de start.';
    const weeks = block.weeks.filter(w => !w.is_deload);
    const pick = f => { const l = weeks.map(f).filter(Boolean); return l.length ? [l[0], l[l.length - 1]] : null; };
    const key = pick(w => (w.sessions || []).find(s => s.hard && !s.short)) || pick(w => (w.sessions || []).find(s => s.session_type === 'run_walk'));
    // De langste training: van de eerste week naar de langste; een wedstrijdweek telt niet mee.
    const longs = sport ? weeks.filter(w => !(w.events || []).length).map(w => longest(w, sport)).filter(Boolean).map(s => s.duration) : [];
    return [key && cap(fromTo(lower(name(key[0])), lower(name(key[1])))) + '.',
      longs.length && 'Langste ' + (sport === 'running' ? 'loop ' : 'rit ') + fromTo(duration(longs[0]), duration(Math.max(...longs))) + '.'].filter(Boolean).join(' ');
  }

  // Wat de staven kunnen tonen: alle uren, of de langste training per sport.
  function measures(plan) {
    const has = t => plan.weeks.some(w => (w.sessions || []).some(s => s.type === t));
    const goals = new Set(eventsOf(plan).map(e => e.sport)), main = mainSport(plan.weeks);
    return [['uren', 'Uren'], ...['cycling', 'running'].filter(t => has(t) && (goals.has(t) || main === t)).map(t => [t, t === 'cycling' ? 'Langste rit' : 'Langste loop'])];
  }
  const measure = (w, m) => (m === 'uren' ? (w.minutes || {}).total || 0 : (longest(w, m) || {}).duration || 0);

  // Dagen van een wijziging of voorstel, zonder de trainingen die gelijk bleven.
  function changedDays(days) {
    const key = s => [s.type, s.title, s.duration].join('|');
    return Object.entries(days || {}).sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, { voor, na }]) => {
      const rest = [...(na || [])];
      const old = (voor || []).filter(s => { const i = rest.findIndex(x => key(x) === key(s)); if (i < 0) return true; rest.splice(i, 1); return false; });
      return { date, voor: old, na: rest, targetOnly: !old.length && !rest.length, full: !(voor || []).length };
    });
  }
  const isFresh = (c, today, seen = []) => c.status === 'actief' && !seen.includes(c.id) && String(c.at).slice(0, 10) >= addDays(today, -RECENT_DAYS)
    && (c.can_undo || Object.keys(c.days || {}).some(d => d >= today));

  // ── Kaart: wijziging en voorstel ──────────────────────────────────────────
  // De eerste zin is de kop, de rest de uitleg.
  function splitReason(text) {
    const t = tidy(text), i = t.indexOf('. ');
    return i < 0 ? [t, ''] : [t.slice(0, i + 1), t.slice(i + 2)];
  }
  function dayRows(days, max = 4) {
    const all = changedDays(days), targets = all.filter(d => d.targetOnly).length, rows = all.filter(d => !d.targetOnly);
    const text = l => l.map(s => glue(esc(name(s))) + ', ' + duration(s.duration)).join('<br>');
    const row = d => '<li><span>' + dayLabel(d.date) + '</span><div>' + (d.voor.length ? '<s><span class="gp-sr">was </span>' + text(d.voor) + '</s>' : d.full ? '<s><span class="gp-sr">was </span>rust</s>' : '') +
      (d.na.length ? '<b><span class="gp-sr">wordt </span>' + text(d.na) + '</b>' : '<b>vervalt</b>') + '</div></li>';
    const rest = rows.slice(max);
    return (rows.length ? '<ul class="gp-dif">' + rows.slice(0, max).map(row).join('') + '</ul>' : '') +
      (rest.length ? '<details class="gp-more"><summary>Nog ' + plural(rest.length, 'dag', 'dagen') + '</summary><ul class="gp-dif">' + rest.map(row).join('') + '</ul></details>' : '') +
      (targets ? '<p class="gp-small">' + (targets === 1 ? 'Eén dag krijgt' : targets + ' dagen krijgen') + ' andere doelwaarden, verder gelijk.</p>' : '');
  }
  const button = (label, data, primary) => '<button type="button" class="gp-btn' + (primary ? ' gp-btn--p' : '') + '" ' + data + '>' + esc(label) + '</button>';

  function proposalHtml(p) {
    const [head, rest] = splitReason(p.reden);
    const two = p.options.every(o => o.id === 'toepassen' || o.id === 'houden');
    const quiet = !Object.keys(p.days || {}).length && two && p.kind !== 'herstart';
    return '<div class="gp-c" data-prop="' + esc(p.id) + '"><div class="gp-tx"><div class="pf-label">Voorstel, nog niet doorgevoerd</div><h2>' + esc(head) + '</h2>' + (rest ? '<p>' + esc(rest) + '</p>' : '') +
      (quiet ? '<p>Deze en volgende week blijven gelijk. De weken daarna worden opnieuw opgebouwd.</p>' : '') + '</div><div class="gp-da">' + dayRows(p.days, 3) +
      (two ? '</div><div class="gp-ft"><div class="gp-acts">' + p.options.map((o, i) => button(o.label, 'data-keuze="' + esc(o.id) + '"', i === 0)).join('') + '</div><p class="gp-small">' + esc(p.options[0].gevolg) + '</p>'
        : '<div class="gp-opts">' + p.options.map((o, i) => '<button type="button" data-keuze="' + esc(o.id) + '"><b>' + esc(o.label) + (i === 0 ? '<em>advies</em>' : '') + '</b><span>' + esc(o.gevolg) + '</span></button>').join('') + '</div></div><div class="gp-ft">') +
      '<p class="gp-err" role="alert"></p></div></div>';
  }
  function changeHtml(c, { seen = false, today, max = 4 } = {}) {
    const [head, rest] = splitReason(c.reden), day = String(c.at).slice(0, 10);
    const when = day === today ? 'vandaag' : day === addDays(today, -1) ? 'gisteren' : dayLabel(day);
    return '<div class="gp-c" data-change="' + esc(c.id) + '"><div class="gp-tx"><div class="pf-label">' + (c.status === 'actief' ? 'Je plan is aangepast, ' : 'Teruggezet, wijziging van ') + when + '</div><h2>' + esc(head) + '</h2>' + (rest ? '<p>' + esc(rest) + '</p>' : '') +
      '</div><div class="gp-da">' + dayRows(c.days, max) + '</div><div class="gp-ft">' + (c.can_undo || seen ? '<div class="gp-acts">' + (seen ? button('Prima zo', 'data-gezien', true) : '') + (c.can_undo ? button('Zet terug', 'data-terug') : '') + '</div>' : '') +
      (!c.can_undo && c.status === 'actief' && c.undo_reden ? '<p class="gp-small">Terugzetten kan niet meer. ' + esc(c.undo_reden) + '</p>' : '') + '<p class="gp-err" role="alert"></p></div></div>';
  }

  // Vandaag en Week: open voorstellen en anders de nieuwste wijziging, of niets.
  function cardHtml(view, { today, seen = [], done = null }) {
    if (done) return '<div class="gp-c"><h2>' + esc(done.head) + '</h2><p>' + esc(done.text) + '</p></div>';
    if (!view || !view.plan) return '';
    const fresh = (view.changes || []).filter(c => isFresh(c, today, seen)), props = view.proposals || [];
    if (props.length) return props.map(proposalHtml).join('');
    if (!fresh.length) return '';
    return changeHtml(fresh[0], { seen: true, today, max: 2 }) + (fresh.length > 1 ? '<button type="button" class="gp-link" data-alle>Nog ' + plural(fresh.length - 1, 'wijziging', 'wijzigingen') + ' bekijken</button>' : '');
  }
  // Doelen: voorstellen, de nieuwste wijziging en de eerdere eronder.
  function railHtml(view, { today, done = null }) {
    const list = view.changes || [], props = view.proposals || [];
    const now = list.find(c => isFresh(c, today)), rest = list.filter(c => c !== now);
    const calm = '<div class="gp-c"><div class="pf-label">Bijsturen</div><h2>' + (view.automatic ? 'Je plan houdt zichzelf bij.' : 'Je plan verandert niet vanzelf.') + '</h2><p>' +
      (view.automatic ? 'Na elke training en elke ochtend kijkt PeakForm of het beter kan. Verandert er iets, dan lees je hier wat en waarom.' : 'Maak je plan opnieuw als er iets verandert. Trainingen die je zelf koos blijven staan.') + '</p></div>';
    return (done ? cardHtml(view, { today, done }) : '') + props.map(proposalHtml).join('') + (now ? changeHtml(now, { today }) : props.length || done ? '' : calm) +
      (rest.length ? '<details class="gp-more gp-hist"><summary>' + plural(rest.length, 'eerdere wijziging', 'eerdere wijzigingen') + '</summary>' + rest.map(c => changeHtml(c, { today })).join('') + '</details>' : '') +
      '<details class="gp-more gp-stay"><summary>Wat blijft altijd staan?</summary><ul><li>Wat je zelf kiest of verschuift</li><li>Je doelen en je vaste week</li><li>Wat je al gedaan hebt</li></ul><p class="gp-small">Berekend met vaste trainingsregels, geen AI.</p></details>';
  }

  // Een krappe datum die je al kende: de keuzes blijven bereikbaar bij het doel.
  function tightHtml(w, presets) {
    const later = (w.options || []).find(o => o.kind === 'later'), shorter = (w.options || []).find(o => o.kind === 'shorter');
    const opts = [later && ['later', 'Verplaats naar ' + dateLabel(later.date), 'Dan is er tijd om rustig op te bouwen.'], shorter && ['korter', 'Kies de ' + (presets[shorter.preset] || shorter.preset), 'De datum blijft staan.']].filter(Boolean);
    return '<details class="gp-tight"><summary><b>' + esc(goalName(w)) + ' op ' + dateLabel(w.date) + ' is krap.</b> Goed opbouwen kost ' + w.weeksNeeded + ' weken, je hebt er ' + w.weeksLeft + '. <u>Bekijk je keuzes</u></summary><div class="gp-opts">' +
      opts.map(([id, label, text]) => '<button type="button" data-krap="' + id + '"><b>' + esc(label) + '</b><span>' + esc(text) + '</span></button>').join('') +
      '</div><p class="gp-small">Niets kiezen kan ook: datum en afstand blijven staan en je start minder voorbereid.</p><p class="gp-err" role="alert"></p></details>';
  }

  // ── Tijdlijn ──────────────────────────────────────────────────────────────
  const weekTheme = w => (w.phase === 'race_week' ? 'Wedstrijdweek' : (PHASE[w.phase] || PHASE.base)[0] + (w.is_deload ? ', rustige week' : ''));
  const measureText = (w, m) => { const v = measure(w, m); return v ? duration(v) : m === 'uren' && !w.minutes ? 'nog geen tijd ingevuld' : 'geen'; };
  const weekAria = (w, m) => 'Week van ' + dateLabel(w.week_start) + ', ' + lower(weekTheme(w)) + ', ' + measureText(w, m) + (w.status === 'gepland' ? ', verwachting' : ', staat vast') +
    (w.events || []).map(e => ', ' + e.priority + '-doel ' + goalName(e)).join('');
  function timelineHtml(plan, { sel, m, width = 700, changed = new Set() }) {
    const weeks = plan.weeks, n = weeks.length, i = Math.max(0, weeks.findIndex(w => w.week_start === sel));
    const max = Math.max(...weeks.map(w => measure(w, m)), 1), fixed = weeks.filter(w => w.status === 'vast').length;
    const slot = width / n, ms_ = measures(plan), cols = 'style="grid-template-columns:repeat(' + n + ',minmax(0,1fr))"';
    let shown = null, lastAt = -99;
    const months = weeks.map((w, k) => { const mo = MONTHS[+w.week_start.slice(5, 7) - 1]; const ok = mo !== shown && (k - lastAt) * slot > 30 && (n - k) * slot > 24; shown = mo; if (ok) lastAt = k; return '<span>' + (ok ? mo : '') + '</span>'; }).join('');
    return (ms_.length > 1 ? '<div class="gp-seg" role="group" aria-label="Wat de staven tonen">' + ms_.map(([k, l]) => '<button type="button" data-maat="' + k + '" aria-pressed="' + (k === m) + '">' + l + '</button>').join('') + '</div>' : '') +
      '<div class="gp-ph" aria-hidden="true" ' + cols + '>' + phaseBlocks(weeks).map(b => { const [label, col] = PHASE[b.key]; return '<span style="grid-column:span ' + b.weeks.length + '"><i style="background:var(' + col + ')"></i>' + (b.weeks.length * slot > label.length * 7.4 ? label : '&nbsp;') + '</span>'; }).join('') + '</div>' +
      '<div class="gp-bars" role="slider" tabindex="0" aria-label="Kies een week" aria-valuemin="1" aria-valuemax="' + n + '" aria-valuenow="' + (i + 1) + '" aria-valuetext="' + esc(weekAria(weeks[i], m)) + '" ' + cols + '>' +
      weeks.map((w, k) => '<span class="gp-bar' + (w.is_deload ? ' is-rust' : '') + (k === i ? ' is-sel' : '') + (changed.has(w.week_start) ? ' is-chg' : '') + '">' +
        (w.events || []).slice(0, 1).map(e => '<em class="pn-ev pn-ev--' + e.priority.toLowerCase() + '">' + e.priority + '</em>').join('') +
        '<i style="height:' + (measure(w, m) ? Math.max(3, Math.round(measure(w, m) / max * 100)) : 1) + '%;background:var(' + (PHASE[w.phase] || PHASE.base)[1] + ')"></i></span>').join('') +
      (fixed && fixed < n ? '<span class="gp-fc" style="left:' + (fixed / n * 100).toFixed(2) + '%"><b>Verwachting</b></span>' : '') + '</div>' +
      '<div class="gp-mo" aria-hidden="true" ' + cols + '>' + months + '</div>' +
      '<p class="gp-cap">' + (fixed ? (fixed === 1 ? 'De eerste week staat' : 'De eerste ' + fixed + ' weken staan') + ' vast. Wat daarna komt is een verwachting en beweegt mee met wat je doet.' : 'Dit is een verwachting: het beweegt mee met wat je doet.') + ' Lichte staaf: rustige week. Tik op een week.</p>';
  }

  // ── Eén week ──────────────────────────────────────────────────────────────
  const EVENT_RULE = { A: 'Je hoofddoel. Hier piek je.', B: 'Twee rustige dagen ervoor, een erna.', C: 'Telt als de harde training van de week.' };
  // days: het antwoord van /api/plan/goal/week (blokken, gemist, gedaan), of null zolang dat laadt.
  function weekHtml(plan, sel, { today, days = null, changed = new Set(), done = () => false }) {
    const i = Math.max(0, plan.weeks.findIndex(w => w.week_start === sel)), w = plan.weeks[i];
    const list = days ? Object.entries(days).flatMap(([date, l]) => l.map(s => ({ ...s, date, session_type: s.session_type || s.sessionType }))) : w.sessions || [];
    const rows = DAYS.map((d, k) => {
      const date = addDays(w.week_start, k);
      const events = (w.events || []).filter(e => e.date === date).map(e => '<div class="gp-s gp-s--race"><div class="gp-s-h"><span class="gp-d">' + d + '</span><u></u><span class="gp-n"><b>' + esc(cap(goalName(e))) + '</b><small>' + EVENT_RULE[e.priority] + '</small></span><span class="pn-ev pn-ev--' + e.priority.toLowerCase() + '">' + e.priority + '</span></div></div>');
      const sessions = list.filter(s => s.date === date && !s.unplanned).map(s => {
        const type = SPORT[s.type] ? s.type : 'other', isDone = done(s), sub = s.missed ? 'Gemist' : isDone ? 'Gedaan' : detail(s) || (days ? '' : ' '), blocks = blockRows(s), step = stepText(s);
        const tags = (date === today ? '<span class="gp-tag gp-tag--now">vandaag</span>' : '') + (changed.has(date) && !s.missed && !isDone ? '<span class="gp-tag">gewijzigd</span>' : '');
        const head = '<span class="gp-d">' + d + '</span><u style="background:var(' + SPORT[type][1] + ')"></u><span class="gp-n"><b><span>' + glue(esc(name(s))) + '</span>' + tags + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span><span class="gp-m">' + duration(Number(s.duration) || 0) + '</span>';
        const cls = 'gp-s' + (s.missed ? ' is-mis' : '');
        return blocks ? '<details class="' + cls + '"><summary class="gp-s-h">' + head + '</summary><ul class="gp-bl">' + blocks + '</ul>' + (step ? '<p class="gp-step">' + step + '</p>' : '') + '</details>' : '<div class="' + cls + '"><div class="gp-s-h">' + head + '</div></div>';
      });
      return events.concat(sessions).join('');
    });
    const rest = DAYS.filter((d, k) => !rows[k]), all = rows.join('');
    const total = (w.minutes || {}).total;
    return '<div class="gp-wh"><h2 class="pf-tile__title">Week van ' + dateLabel(w.week_start) + '</h2><button type="button" class="gp-ar" data-stap="-1" aria-label="Vorige week"' + (i ? '' : ' disabled') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button><button type="button" class="gp-ar" data-stap="1" aria-label="Volgende week"' + (i < plan.weeks.length - 1 ? '' : ' disabled') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button></div>' +
      '<div class="gp-sub"><span class="pf-chip pf-chip--sm ' + (w.status === 'vast' ? 'pf-chip--ok">Staat vast' : 'pf-chip--info">Verwachting') + '</span><span>' + weekTheme(w) + (total ? ', ' + duration(total) : '') + '</span></div>' +
      (all || '<p class="pl-note">' + (w.minutes ? 'Geen training in deze week.' : 'Voor deze week is nog geen tijd ingevuld. Vul je week in, dan plant PeakForm hem.') + '</p>') +
      (all && rest.length ? '<p class="gp-rest">Rust: ' + rest.join(', ') + '</p>' : '');
  }

  // ── Alle trainingen ───────────────────────────────────────────────────────
  function allHtml(plan, { today, sel, changed = new Set(), wide = false, open = new Set() }) {
    const sport = mainSport(plan.weeks), firstForecast = (plan.weeks.find(w => w.status !== 'vast') || {}).week_start, sports = new Set();
    const cell = s => { sports.add(s.type); return '<span class="gp-x' + (s.hard ? ' is-hard' : '') + (changed.has(s.date) && s.date >= today ? ' is-chg' : '') + '" style="background-color:' + (s.hard ? 'var(' + (SPORT[s.type] || SPORT.other)[1] + ')' : 'color-mix(in srgb,var(' + (SPORT[s.type] || SPORT.other)[1] + ') 17%,transparent)') + '"><span class="gp-xt">' + esc(shortName(s)) + '</span><span class="gp-xm">' + s.duration + '</span></span>'; };
    const row = w => (w.week_start === firstForecast && w !== plan.weeks[0] ? '<p class="gp-line"><span>Vanaf hier is het een verwachting</span></p>' : '') +
      '<button type="button" class="gp-row" data-week="' + w.week_start + '" aria-pressed="' + (w.week_start === sel) + '" aria-label="' + esc(weekAria(w, 'uren') + ', ' + plural((w.sessions || []).length, 'training', 'trainingen')) + '"><b>' + dateLabel(w.week_start) + '</b>' +
      DAYS.map((d, k) => { const date = addDays(w.week_start, k); return '<span class="gp-day' + (date === today ? ' is-now' : '') + '">' + (w.events || []).filter(e => e.date === date).map(e => '<span class="gp-x is-race"><span class="gp-xt">' + esc(cap(goalName(e))) + '</span><span class="gp-xm">' + e.priority + '</span></span>').join('') + (w.sessions || []).filter(s => s.date === date).map(cell).join('') + '</span>'; }).join('') + '</button>';
    const blocks = phaseBlocks(plan.weeks).map(b => {
      const id = b.weeks[0].week_start, goal = b.key === 'taper' ? b.weeks.flatMap(w => w.events || []).find(e => e.priority === 'A') : null;
      return '<details class="gp-blk" data-blok="' + id + '"' + (open.has(id) ? ' open' : '') + '><summary><b>' + (goal ? 'Taper naar ' + esc(goalName(goal)) : PHASE[b.key][0]) + '</b><span>' + plural(b.weeks.length, 'week', 'weken') + '</span><p>' + esc(blockText(b, sport)) + '</p></summary>' + b.weeks.map(row).join('') + '</details>';
    }).join('');
    const full = phaseBlocks(plan.weeks).every(b => open.has(b.weeks[0].week_start));
    return '<div class="gp-ah"><div><h2 class="pf-tile__title">Alle trainingen</h2><span>' + (wide ? 'Duur in minuten' : 'Het getal is minuten') + ', een vol vlak is zwaar.</span></div><button type="button" class="pf-btn-soft" data-uitklap="' + (full ? 'dicht' : 'open') + '">' + (full ? 'Klap in' : 'Toon alles') + '</button></div><div class="gp-hd" aria-hidden="true"><b></b>' + DAYS.map(d => '<span>' + d + '</span>').join('') + '</div>' + blocks +
      '<div class="pl-legend">' + [...sports].map(t => '<span><i style="background:var(' + (SPORT[t] || SPORT.other)[1] + ')"></i>' + (SPORT[t] || SPORT.other)[0] + '</span>').join('') + (eventsOf(plan).length ? '<span><i style="background:var(--text)"></i>Wedstrijd</span>' : '') + '</div>';
  }

  // Dagen die recent wijzigden, voor de markering in het plan.
  const changedDates = (view, today) => new Set((view.changes || []).filter(c => isFresh(c, today)).flatMap(c => Object.keys(c.days || {})).filter(d => d >= today));

  // ── Pagina ────────────────────────────────────────────────────────────────
  let env = null, view = null, sel = null, m = 'uren', done = null, busy = false, stamp = 0, open = new Set(), openInit = false, width = 0, warnings = [];
  const weekCache = new Map();
  const $ = id => root.document.getElementById(id);
  const readSeen = () => { try { return JSON.parse(root.localStorage.getItem(SEEN_KEY)) || []; } catch { return []; } };
  const isWide = () => root.matchMedia('(min-width: 1100px)').matches;

  function setView(v) {
    view = v && 'automatic' in v ? v : null;
    weekCache.clear();
    if (view && view.plan && !view.plan.weeks.some(w => w.week_start === sel)) { sel = (view.plan.weeks[0] || {}).week_start || null; openInit = false; }
  }
  const hasPlan = () => !!(view && view.plan && view.plan.weeks.length);
  async function load() {
    const mine = ++stamp;
    try { const v = await env.api('/api/plan/goal'); if (mine === stamp && !busy) { setView(v); render(); } }
    catch (e) { console.warn('[plan tot doel]', e.message); }
    return view;
  }
  async function week(monday) {
    if (!weekCache.has(monday)) {
      const p = env.api('/api/plan/goal/week/' + monday).then(r => r.days);
      weekCache.set(monday, p);
      p.catch(() => weekCache.delete(monday));
    }
    return weekCache.get(monday);
  }

  function renderCards() {
    const today = env.today(), html = hasPlan() ? cardHtml(view, { today, seen: readSeen(), done }) : '';
    for (const id of ['vdPlan', 'wkPlan']) { const el = $(id); if (el) { el.innerHTML = html; el.hidden = !html; } }
    const rail = $('plChange');
    if (rail && hasPlan()) {
      rail.innerHTML = railHtml(view, { today, done });
      rail.classList.toggle('is-first', !!(view.proposals || []).length || !!done || (view.changes || []).some(c => isFresh(c, today)));
    }
  }
  function renderTimeline() {
    const el = $('plTimeline');
    if (!el) return;
    width = el.clientWidth || width || 700;
    if (!measures(view.plan).some(([k]) => k === m)) m = 'uren';
    const focus = root.document.activeElement, key = el.contains(focus) && (focus.classList.contains('gp-bars') ? '.gp-bars' : '[data-maat="' + focus.dataset.maat + '"]');
    el.innerHTML = timelineHtml(view.plan, { sel, m, width, changed: new Set([...changedDates(view, env.today())].map(mondayOf)) });
    if (key) el.querySelector(key)?.focus();
  }
  function renderWeek() {
    const el = $('plWeekDetail'), monday = sel, now = view;
    if (!el) return;
    const opt = { today: env.today(), changed: changedDates(view, env.today()), done: env.isDone };
    const step = el.contains(root.document.activeElement) && root.document.activeElement.dataset.stap;
    const draw = days => { el.innerHTML = weekHtml(now.plan, monday, { ...opt, days }); if (step) (el.querySelector('[data-stap="' + step + '"]:not([disabled])') || el.querySelector('[data-stap]:not([disabled])'))?.focus(); };
    // Eerst de week uit het overzicht, dan de blokken; bij snel bladeren wint de laatste.
    draw(null);
    week(monday).then(days => { if (sel === monday && view === now) draw(days); }).catch(() => {});
  }
  function renderAll() {
    const el = $('plAll');
    if (!el) return;
    if (!openInit) { openInit = true; open = new Set(phaseBlocks(view.plan.weeks).filter(b => b.weeks.some(w => w.week_start === sel)).map(b => b.weeks[0].week_start)); }
    el.innerHTML = allHtml(view.plan, { today: env.today(), sel, changed: changedDates(view, env.today()), wide: isWide(), open });
  }
  function select(monday, { scroll = false } = {}) {
    if (!monday || monday === sel) { if (scroll) show(); return; }
    sel = monday;
    renderTimeline(); renderWeek();
    for (const b of root.document.querySelectorAll('#plAll [data-week]')) b.setAttribute('aria-pressed', String(b.dataset.week === sel));
    if (scroll) show();
  }
  function show() {
    $('plWeekDetail')?.scrollIntoView({ block: 'start', behavior: root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function renderGoals(data) {
    if (data) warnings = (data.goalWarnings || []).filter(w => /_goal_tight$/.test(w.kind));
    const on = hasPlan();
    for (const [id, show_] of [['plWeekDetail', on], ['plAll', on], ['plChange', on], ['plWhy', !on]]) $(id)?.classList.toggle('hidden', !show_);
    for (const c of root.document.querySelectorAll('[data-krap-chip]')) c.hidden = on;
    $('plTlLegend')?.classList.toggle('hidden', on);
    const tight = $('plTight');
    if (tight) tight.innerHTML = on && !(view.proposals || []).some(p => p.kind === 'doel_in_gevaar') ? warnings.map(w => tightHtml(w, env.presets)).join('') : '';
    if (!on) return false;
    const [heavy, light] = headline(view, env.today());
    $('plTitle').innerHTML = esc(heavy) + ' <span class="pf-verdict__light">' + esc(light) + '</span>';
    renderTimeline(); renderWeek(); renderAll();
    return true;
  }
  function render() { renderCards(); if (env.tab() === 'planning') renderGoals(); env.onView(); }

  // ── Handelingen ───────────────────────────────────────────────────────────
  // Knoppen gaan meteen op slot; pas het antwoord van de server verandert het plan.
  async function act(card, work) {
    if (busy) return;
    busy = true;
    const buttons = [...card.querySelectorAll('button')], err = card.querySelector('.gp-err');
    buttons.forEach(b => { b.disabled = true; });
    card.setAttribute('aria-busy', 'true');
    if (err) err.textContent = '';
    try {
      const { response, message } = await work();
      done = message;
      setView(response);
      if (response.weekPlan) env.setWeekPlan(response.weekPlan);
      busy = false;
      render();
      env.changed();
    } catch (e) {
      busy = false;
      card.removeAttribute('aria-busy');
      buttons.forEach(b => { b.disabled = false; });
      if (err) err.textContent = (e && e.message) || 'Dat lukte niet. Probeer het opnieuw.';
      // Het plan veranderde intussen: laat de huidige stand zien.
      if (e && (e.status === 409 || e.status === 404)) setTimeout(load, 2500);
    }
  }
  const post = (url, body, method = 'POST') => env.api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  function decidedText(p, option) {
    const goal = p.doel && p.doel.name;
    if (option.id === 'houden') return { head: 'Je plan blijft zoals het was.', text: 'Je kunt het altijd nog aanpassen bij Doelen.' };
    if (option.id === 'doorgaan') return { head: 'Je houdt je doel zoals het is.', text: 'Het plan bouwt op zo ver als veilig kan.' };
    if (option.id === 'later') return { head: 'Je doel staat nu op ' + dateLabel(option.date) + '.', text: 'Het hele plan is daarop opnieuw opgebouwd.' };
    if (option.id === 'korter') return shorterText(option.preset, goal);
    return { head: 'Je plan is aangepast.', text: 'Het staat klaar tot en met je laatste doel.' };
  }
  const shorterText = (preset, goal) => ({ head: 'Je doel is nu de ' + (env.presets[preset] || preset) + '.', text: 'Het hele plan is daarop opnieuw opgebouwd.' + (goal ? ' De naam “' + goal + '” wijzig je bij Doelen.' : '') });
  // Een krappe datum alsnog aanpassen: het doel wijzigen en het voorstel dat daaruit volgt
  // meteen overnemen, want de keuze is al gemaakt. Lag er al een voorstel, dan blijft dat open.
  async function changeTight(w, id) {
    const o = w.options.find(x => x.kind === (id === 'later' ? 'later' : 'shorter'));
    const goal = env.goals().find(g => g.date === w.date && (g.name || '') === (w.name || '') && g.sport === (w.kind.startsWith('run') ? 'running' : 'cycling'));
    if (!goal || !o) throw new Error('Dit doel bestaat niet meer.');
    const had = (view.proposals || []).length;
    await post('/api/goal-events/' + goal.id, { ...goal, ...(id === 'later' ? { date: o.date } : { preset: o.preset, duration_min: null }) }, 'PUT');
    let response = await env.api('/api/plan/goal');
    const p = (response.proposals || []).find(x => x.kind === 'doel');
    if (p && !had) response = await post('/api/plan/goal/proposals/' + p.id, { keuze: 'toepassen' });
    return { response, message: had ? null : id === 'later' ? { head: 'Je doel staat nu op ' + dateLabel(o.date) + '.', text: 'Het hele plan is daarop opnieuw opgebouwd.' } : shorterText(o.preset, w.name) };
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset, card = b.closest('.gp-c, .gp-tight');
    if (d.keuze) {
      const p = view.proposals.find(x => x.id === card.dataset.prop), o = p.options.find(x => x.id === d.keuze);
      act(card, async () => ({ response: await post('/api/plan/goal/proposals/' + p.id, { keuze: o.id }), message: decidedText(p, o) }));
    } else if ('terug' in d) act(card, async () => ({ response: await post('/api/plan/goal/changes/' + card.dataset.change + '/undo'), message: { head: 'Teruggezet.', text: 'Deze trainingen staan nu vast. Het plan verandert ze niet meer uit zichzelf.' } }));
    else if (d.krap) act(card, () => changeTight(warnings[[...card.parentNode.children].indexOf(card)], d.krap));
    else if ('gezien' in d) {
      const today = env.today(), ids = view.changes.filter(c => c.id === card.dataset.change || !isFresh(c, today)).map(c => c.id);
      try { root.localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...readSeen(), ...ids])].slice(-60))); } catch { /* privémodus: de kaart komt terug */ }
      renderCards();
    } else if ('alle' in d) env.openGoals();
    else if (d.maat) { m = d.maat; renderTimeline(); }
    else if (d.stap) { const w = view.plan.weeks, i = w.findIndex(x => x.week_start === sel) + Number(d.stap); if (w[i]) select(w[i].week_start); }
    else if (d.uitklap) { open = new Set(d.uitklap === 'open' ? phaseBlocks(view.plan.weeks).map(x => x.weeks[0].week_start) : []); renderAll(); $('plAll').querySelector('[data-uitklap]').focus(); }
    else if (d.week) select(d.week, { scroll: true });
  }
  // De staven zijn één bediening: tikken, slepen of met de pijltjes.
  function bindBars(el) {
    let id = null;
    const at = x => { const r = el.querySelector('.gp-bars').getBoundingClientRect(), w = view.plan.weeks; return w[Math.min(w.length - 1, Math.max(0, Math.floor((x - r.left) / r.width * w.length)))].week_start; };
    el.addEventListener('pointerdown', e => { if (!e.target.closest('.gp-bars') || e.button) return; id = e.pointerId; el.setPointerCapture(id); select(at(e.clientX)); });
    el.addEventListener('pointermove', e => { if (e.pointerId === id) select(at(e.clientX)); });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { id = null; });
    el.addEventListener('keydown', e => {
      if (!e.target.classList.contains('gp-bars')) return;
      const w = view.plan.weeks, i = w.findIndex(x => x.week_start === sel);
      const to = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: w.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      if (w[to]) select(w[to].week_start);
    });
  }

  // e: { api, today, tab, goals, presets, isDone, setWeekPlan, changed, onView, openGoals }
  function init(e) {
    env = e;
    for (const id of ['vdPlan', 'wkPlan', 'plChange', 'plTight', 'plTimeline', 'plWeekDetail', 'plAll']) $(id)?.addEventListener('click', onClick);
    const tl = $('plTimeline');
    if (tl) {
      bindBars(tl);
      new ResizeObserver(() => { if (hasPlan() && tl.clientWidth && Math.abs(tl.clientWidth - width) > 8) renderTimeline(); }).observe(tl);
    }
    $('plAll')?.addEventListener('toggle', ev => { const b = ev.target.dataset && ev.target.dataset.blok; if (b) open[ev.target.open ? 'add' : 'delete'](b); }, true);
    root.matchMedia('(min-width: 1100px)').addEventListener('change', () => { if (hasPlan() && env.tab() === 'planning') renderAll(); });
  }
  // Van tab wisselen ruimt de bevestiging op.
  function leave() { if (done) { done = null; renderCards(); } }

  const api = { init, load, leave, renderCards: () => env && renderCards(), renderGoals, hasPlan, week, view: () => view,
    forecastWeek: monday => (hasPlan() && view.plan.weeks.find(w => w.week_start === monday && w.status === 'gepland')) || null,
    // puur, voor de tests
    name, shortName, detail, blockRows, stepText, duration, headline, phaseBlocks, blockText, measures, changedDays, isFresh, cardHtml, railHtml, tightHtml, timelineHtml, weekHtml, allHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PFPlanDoel = api;
})(typeof window !== 'undefined' ? window : globalThis);
