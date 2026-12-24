// Weekinvoer met schuiven en dagdelen: hoeveel tijd heb je per dag, en voor welke
// sport. Staat op Doelen (elke week, deze week, volgende) en op Week (de week
// die je bekijkt). Dit bestand tekent en vertaalt handelingen naar tijdvakken;
// opslaan doet app.js via de acties die het meegeeft.
// Een tijdvak: { minutes, modalities, time_of_day, biweekly_from? }, zelfde vorm
// als availability.js. De tijd is een maximum; wat er getraind wordt bepaalt de
// planner volgens de canon. De browser leest window.PFWeekEditor, de tests
// require() dit bestand.
(function (root) {
  'use strict';

  const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const SHORT = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
  const LONG = ['Maandag', 'Dinsdag', 'Woensdag', 'Donderdag', 'Vrijdag', 'Zaterdag', 'Zondag'];
  const SPORT = { cycling: 'fietsen', running: 'lopen', strength: 'kracht' };
  const CHOICES = [['cycling'], ['running'], ['cycling', 'running'], ['strength']];
  // Minstens zes uur uit elkaar, zie weekSuggestion.js.
  const PARTS = [['Ochtend', '08:00'], ['Middag', '14:00'], ['Avond', '20:00']];
  const STEP = 15, MAX = 360;

  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const copy = v => JSON.parse(JSON.stringify(v));
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

  function duration(m) {
    const h = Math.floor(m / 60), r = m % 60;
    return h ? h + ' uur' + (r ? ' ' + r : '') : r + ' min';
  }
  // Index in PARTS, of -1 zonder tijd. Zelfde grenzen als weekSuggestion.partOfHour.
  function partOf(time) {
    if (!time) return -1;
    const h = Number(time.slice(0, 2));
    return h < 12 ? 0 : h < 17 ? 1 : 2;
  }
  // Een starttijd van vóór de dagdelen (18:30) blijft zichtbaar.
  function partLabel(time) {
    const p = partOf(time);
    return p < 0 ? '' : PARTS[p][0] + (PARTS[p][1] === time ? '' : ' ' + time);
  }
  const sportLabel = mods => ['cycling', 'running', 'strength'].filter(m => mods.includes(m)).map(m => SPORT[m]).join(' of ');
  const sortSlots = list => list.sort((a, b) => (a.time_of_day || '').localeCompare(b.time_of_day || ''));
  const sameWeek = (from, monday) => Math.round((Date.parse(monday + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / (7 * 86400000)) % 2 === 0;

  function patternFor(slots, dayIndex, monday) {
    return (slots || []).filter(s => s.day === DAYS[dayIndex] && (!s.biweekly_from || sameWeek(s.biweekly_from, monday)))
      .map(s => ({ minutes: s.minutes, modalities: [...s.modalities], time_of_day: s.time_of_day || null }));
  }
  function sameSlots(a, b) {
    const key = l => l.map(s => [s.time_of_day || '', Number(s.minutes), [...s.modalities].sort()].join()).sort().join(';');
    return key(a) === key(b);
  }

  // Tweede of derde training op een dag: het eerste vrije dagdeel na de bestaande
  // trainingen, anders het eerste vrije. Een training zonder dagdeel krijgt er dan
  // ook een. Geeft null als elk dagdeel bezet is.
  function addTraining(slots, fixedTimes, last, sports) {
    const next = copy(slots);
    const taken = new Set([...next.map(s => s.time_of_day), ...(fixedTimes || [])].filter(Boolean).map(partOf));
    for (const s of next) {
      if (s.time_of_day) continue;
      const free = [0, 1, 2].find(p => !taken.has(p));
      if (free === undefined) return null;
      s.time_of_day = PARTS[free][1];
      taken.add(free);
    }
    const max = Math.max(-1, ...taken);
    const part = [0, 1, 2].find(p => p > max && !taken.has(p)) ?? [0, 1, 2].find(p => !taken.has(p));
    if (part === undefined) return null;
    const hasStrength = next.some(s => s.modalities.includes('strength'));
    const may = m => !sports || sports.includes(m);
    const sport = !hasStrength && may('strength') ? ['strength'] : last && !last.includes('strength') ? [...last]
      : [['cycling', 'running'].find(may) || 'strength'];
    const added = { minutes: 60, modalities: sport, time_of_day: PARTS[part][1] };
    if (next[0] && next[0].biweekly_from) added.biweekly_from = next[0].biweekly_from;
    next.push(added);
    return { slots: sortSlots(next), index: next.indexOf(added) };
  }

  // opts: { tabs, pattern, sports, monday(), today(), data(), actions }
  //   tabs:    true = Elke week, Deze week en Volgende; anders alleen de week van monday()
  //   pattern: true zonder tabs = alleen Elke week, zonder meldingen (zie mountPattern)
  //   sports:  toegestane sporten; bij één sport geen sportkeuze en geen +
  //   data(): { pattern: slots[] | null, suggestion: { weeks, slots } | null,
  //             day(date): slots[], fixed: users.patterns, fixedLabel(f) }
  //   actions: savePattern(slots), saveDay(date, slots), skipFixed(id, date, skip),
  //            replan('deze' | 'volgende') → tekst. Allemaal async.
  function mount(el, opts) {
    const sports = opts.sports && opts.sports.length ? opts.sports : ['cycling', 'running', 'strength'];
    const choices = CHOICES.filter(c => c.every(m => sports.includes(m)));
    const first = () => (st.last && st.last.every(m => sports.includes(m)) ? [...st.last] : [...choices[0]]);
    const st = { tab: opts.tabs || opts.pattern ? 'every' : 'week', open: null, last: null, msg: null, drag: null, scrolled: false };
    let queue = Promise.resolve();

    const every = () => st.tab === 'every';
    const monday = () => (st.tab === 'next' ? addDays(opts.monday(), 7) : opts.monday());
    const dateOf = i => addDays(monday(), i);
    const past = i => !every() && dateOf(i) < opts.today();
    const pattern = d => d.pattern || (d.suggestion && d.suggestion.slots) || [];
    const slotsOf = (d, i) => every()
      ? sortSlots(pattern(d).filter(s => s.day === DAYS[i]).map(({ day, ...s }) => copy(s)))
      : sortSlots(copy(d.day(dateOf(i)) || []).map(s => ({ minutes: s.minutes, modalities: s.modalities, time_of_day: s.time_of_day || null })));
    const fixedOf = (d, i) => (d.fixed || []).filter(f => f.day === DAYS[i]);
    const skipped = (f, i) => !every() && (f.skipDates || []).includes(dateOf(i));
    const differs = (d, i) => !every() && !!d.pattern && !past(i) && !sameSlots(slotsOf(d, i), patternFor(d.pattern, i, monday()));

    function headline(d, over) {
      let total = 0, days = 0, strength = 0;
      for (let i = 0; i < 7; i++) {
        const list = slotsOf(d, i).map((s, j) => (over && over.i === i && over.j === j ? { ...s, minutes: over.m } : s));
        if (over && over.i === i && !list.length) list.push({ minutes: over.m, modalities: first() });
        const fixed = fixedOf(d, i).filter(f => !skipped(f, i));
        const m = list.reduce((t, s) => t + s.minutes, 0) + fixed.reduce((t, f) => t + (Number(f.duration) || 0), 0);
        if (m) days++;
        total += m;
        strength += list.filter(s => s.minutes && s.modalities.length === 1 && s.modalities[0] === 'strength').length + fixed.filter(f => f.modality === 'strength').length;
      }
      if (!days) return every() ? '<b>Schuif je tijd open.</b> De rest blijft rust.' : '<b>Rustweek.</b> Er wordt niets gepland.';
      return '<b>' + duration(total) + '</b> op ' + days + (days === 1 ? ' dag' : ' dagen') + (strength ? ', ' + strength + ' keer kracht' : '');
    }

    const slider = (i, j, m, label) => '<input type="range" class="we-range" data-key="r' + i + '-' + j + '" data-i="' + i + '" data-j="' + j + '" min="0" max="' + MAX + '" step="' + STEP +
      '" value="' + m + '" style="--we-fill:' + (m / MAX * 100) + '%" aria-label="' + esc(label) + '" aria-valuetext="' + (m ? duration(m) : 'rust') + '">';

    function row(d, i) {
      const list = slotsOf(d, i), fixed = fixedOf(d, i), gone = past(i);
      const active = fixed.filter(f => !skipped(f, i));
      const on = list.length || active.length;
      let h = '<div class="we-day' + (on ? '' : ' is-off') + (gone ? ' is-past' : '') + '"><b class="we-dn">' + SHORT[i] + (every() ? '' : '<small>' + Number(dateOf(i).slice(8)) + '</small>') + '</b><div class="we-list">';
      for (const f of fixed) {
        const skip = skipped(f, i), key = i + '-f' + f.id;
        const name = '<span class="we-part">' + (skip ? 'overgeslagen' : 'vast') + '</span> ';
        h += '<div class="we-t' + (skip ? ' is-skip' : '') + '">' + (gone ? '<span class="we-nm">' + name + esc(d.fixedLabel(f)) + '</span>'
          : '<button type="button" class="we-nm" data-key="o' + esc(key) + '" data-act="open" data-open="' + esc(key) + '" aria-expanded="' + (st.open === key) + '">' + name + esc(d.fixedLabel(f)) + '</button>') +
          '<output>' + (skip ? '' : duration(f.duration)) + '</output></div>';
      }
      list.forEach((s, j) => {
        const part = partLabel(s.time_of_day), sport = sportLabel(s.modalities), key = i + '-' + j;
        const name = part ? '<span class="we-part">' + part + '</span> ' + sport : cap(sport);
        h += '<div class="we-t">' + (gone ? '<span class="we-nm">' + name + '</span>'
          : '<button type="button" class="we-nm" data-key="o' + key + '" data-act="open" data-open="' + key + '" aria-expanded="' + (st.open === key) + '">' + name + '</button>') +
          '<output data-out="' + key + '">' + duration(s.minutes) + '</output>' + (gone ? '' : slider(i, j, s.minutes, LONG[i] + ' ' + (part ? part + ' ' : '') + sport)) + '</div>';
      });
      if (!on) h += '<div class="we-t"><span class="we-nm">' + (gone ? 'Voorbij' : 'Rust') + '</span><output data-out="' + i + '-0">' + (gone ? '' : '0 min') + '</output>' + (gone ? '' : slider(i, 0, 0, LONG[i])) + '</div>';
      if (differs(d, i)) h += '<div class="we-sub">Anders dan normaal</div>';
      else if (every() && list.some(s => s.biweekly_from)) h += '<div class="we-sub">Om de week' + (sameWeek(list.find(s => s.biweekly_from).biweekly_from, opts.monday()) ? ', deze week wel' : ', volgende week wel') + '</div>';
      h += '</div>';
      h += on && !gone && sports.length > 1 && list.length + active.length < 3
        ? '<button type="button" class="we-plus" data-key="p' + i + '" data-act="plus" data-i="' + i + '" aria-label="Nog een training op ' + LONG[i].toLowerCase() + '">+</button>' : '<span></span>';
      if (st.open && !gone && st.open.startsWith(i + '-')) h += panel(d, i, st.open.slice(2), list, fixed);
      return h + '</div>';
    }

    function panel(d, i, ref, list, fixed) {
      const close = '<button type="button" class="we-btn we-btn--main" data-key="done" data-act="close">Klaar</button>';
      if (ref[0] === 'f') {
        const f = fixed.find(x => 'f' + x.id === ref);
        if (!f) return '';
        const skip = skipped(f, i);
        return '<div class="we-panel"><div class="we-acts"><p>' + (every() ? 'Deze training staat vast. Wijzigen doe je bij Vaste sessies.' : skip ? 'Overgeslagen in deze week.' : 'Deze training staat vast.') + '</p>' +
          (every() ? '' : '<button type="button" class="we-btn" data-act="skip" data-id="' + esc(f.id) + '" data-i="' + i + '" data-skip="' + !skip + '">' + (skip ? 'Toch doen' : 'Sla deze week over') + '</button>') + close + '</div></div>';
      }
      const j = Number(ref), s = list[j];
      if (!s) return '';
      const others = new Set(list.filter((x, k) => k !== j).map(x => partOf(x.time_of_day)));
      const cur = partOf(s.time_of_day);
      const chip = (act, val, label, on) => '<button type="button" class="we-btn" data-key="' + act + val + '" data-act="' + act + '" data-val="' + val + '" aria-pressed="' + on + '">' + label + '</button>';
      const biweekly = (list.find(x => x.biweekly_from) || {}).biweekly_from;
      const mode = !biweekly ? '' : sameWeek(biweekly, opts.monday()) ? 'this' : 'next';
      return '<div class="we-panel" role="group" aria-label="' + LONG[i] + ' aanpassen">' +
        (choices.length < 2 ? '' : '<fieldset><legend>Wat doe je?</legend><div class="we-chips">' + choices.map((c, k) => chip('sport', k, cap(sportLabel(c)), c.length === s.modalities.length && c.every(m => s.modalities.includes(m)))).join('') + '</div></fieldset>') +
        '<fieldset><legend>Wanneer?</legend><div class="we-chips">' + (list.length > 1 ? '' : chip('part', -1, 'Maakt niet uit', cur < 0)) +
        PARTS.map((p, k) => (others.has(k) && k !== cur ? '' : chip('part', k, p[0], k === cur))).join('') + '</div></fieldset><div class="we-acts">' +
        (every() ? '<label>Hoe vaak <select data-key="freq" data-i="' + i + '">' + [['', 'elke week'], ['this', 'om de week, vanaf nu'], ['next', 'om de week, vanaf volgende']]
          .map(([v, l]) => '<option value="' + v + '"' + (v === mode ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' : '') +
        (differs(d, i) ? '<button type="button" class="we-btn" data-act="normal" data-i="' + i + '">Terug naar normaal</button>' : '') +
        '<button type="button" class="we-btn" data-act="remove">Haal weg</button>' + close + '</div></div>';
    }

    function render() {
      if (st.drag) return; // een schuif in de hand niet onder de vinger vervangen
      const d = opts.data();
      const focus = el.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      const suggested = every() && !d.pattern && d.suggestion && d.suggestion.slots.length;
      const tab = (v, l) => '<button type="button" data-key="t' + v + '" data-act="tab" data-val="' + v + '" aria-pressed="' + (st.tab === v) + '">' + l + '</button>';
      const changed = !every() && [0, 1, 2, 3, 4, 5, 6].some(i => differs(d, i) || (!past(i) && fixedOf(d, i).some(f => skipped(f, i))));
      const busy = !every() && [0, 1, 2, 3, 4, 5, 6].some(i => !past(i) && (slotsOf(d, i).length || fixedOf(d, i).some(f => !skipped(f, i))));
      el.innerHTML = '<div class="we">' +
        (opts.tabs ? '<div class="we-tabs" role="group" aria-label="Welke week">' + tab('every', 'Elke week') + tab('week', 'Deze week') + tab('next', 'Volgende') + '</div>' : '') +
        '<p class="we-head">' + headline(d) + '</p>' +
        (suggested ? '<div class="we-sug"><p>Voorstel uit je laatste ' + d.suggestion.weeks + ' weken Strava en Hevy. Nog niet bewaard; pas aan wat niet klopt.</p><button type="button" class="we-btn we-btn--main" data-key="accept" data-act="accept">Gebruik deze week</button></div>' : '') +
        '<div class="we-days">' + DAYS.map((_, i) => row(d, i)).join('') + '</div>' +
        '<div class="we-foot"><p>' + (every() ? 'Schuif hoeveel tijd je hoogstens hebt; helemaal links is rust.' + (sports.length > 1 ? ' Met + train je nog een keer op die dag.' : '')
          : d.pattern ? 'Wat je hier verandert, geldt alleen voor die week.' : 'Schuif hoeveel tijd je hoogstens hebt; helemaal links is rust.') + '</p>' +
        (st.tab === 'next' ? '<button type="button" class="pf-btn-text" data-act="same">Zelfde als deze week</button>' : '') +
        (busy ? '<button type="button" class="pf-btn-text" data-act="rest">Hele week rust</button>' : '') +
        (changed ? '<button type="button" class="pf-btn-text" data-act="usual">Terug naar gewone week</button>' : '') + '</div>' +
        (st.msg && st.open === null && !opts.pattern ? '<div class="we-bar" role="status"><p>' + esc(st.msg.text) + '</p><div>' +
          (st.msg.plan && opts.tabs ? '<button type="button" class="pf-btn-text" data-act="plan">Plan bijwerken</button>' : '') +
          (st.msg.always != null ? '<button type="button" class="pf-btn-text" data-act="always">Voortaan elke week</button>' : '') +
          (st.msg.undo ? '<button type="button" class="pf-btn-text" data-act="undo">Ongedaan maken</button>' : '') + '</div></div>' : '') + '</div>';
      if (focus) { const f = [...el.querySelectorAll('[data-key]')].find(x => x.dataset.key === focus); if (f) f.focus({ preventScroll: true }); }
    }

    // Opslaan gaat achter elkaar, zodat een snelle tweede wijziging de eerste niet inhaalt.
    // De acties werken de gegevens in app.js meteen bij; bij een fout laadt app.js opnieuw.
    function run(fn, msg) {
      st.msg = msg || null;
      const p = fn();
      queue = Promise.all([queue, p]).catch(e => { st.msg = { text: 'Opslaan mislukt: ' + e.message }; }).then(render);
      render();
    }

    function setDay(d, i, slots) {
      if (slots.length) st.last = [...slots[slots.length - 1].modalities];
      const before = slotsOf(d, i);
      if (every()) {
        const old = d.pattern ? copy(d.pattern) : [];
        const next = [...copy(pattern(d)).filter(s => s.day !== DAYS[i]), ...slots.map(s => ({ day: DAYS[i], ...s }))];
        return run(() => opts.actions.savePattern(next), { text: 'Bewaard. ' + LONG[i] + ' is nu ' + (slots.some(s => s.biweekly_from) ? 'om de week' : 'elke week') + ' zo.', plan: true, undo: () => opts.actions.savePattern(old) });
      }
      const date = dateOf(i);
      const normal = d.pattern && sameSlots(slots, patternFor(d.pattern, i, monday()));
      run(() => opts.actions.saveDay(date, slots), {
        text: !d.pattern ? 'Bewaard voor ' + LONG[i].toLowerCase() + '.' : normal ? LONG[i] + ' is weer zoals elke week.' : LONG[i] + ' is alleen ' + (st.tab === 'next' ? 'volgende' : opts.tabs ? 'deze' : 'die') + ' week anders.',
        plan: true, always: normal ? null : { i, slots }, undo: () => opts.actions.saveDay(date, before) });
    }

    // Een hele week in één keer: per dag de nieuwe tijdvakken, plus vaste sessies overslaan of terugzetten.
    function setWeek(d, slotsFor, skip, text) {
      const back = [], todo = [];
      for (let i = 0; i < 7; i++) {
        if (past(i)) continue;
        const date = dateOf(i), before = slotsOf(d, i), next = slotsFor(i);
        if (!sameSlots(before, next)) { todo.push(() => opts.actions.saveDay(date, next)); back.push(() => opts.actions.saveDay(date, before)); }
        for (const f of fixedOf(d, i)) {
          if (skipped(f, i) === skip) continue;
          todo.push(() => opts.actions.skipFixed(f.id, date, skip));
          back.push(() => opts.actions.skipFixed(f.id, date, !skip));
        }
      }
      // Alles tegelijk aanroepen: app.js toont het meteen en bewaart op volgorde.
      const all = list => () => Promise.all(list.map(f => f()));
      run(all(todo), { text, plan: true, undo: all(back) });
    }

    const act = {
      tab(b) { st.tab = b.dataset.val; st.open = null; st.msg = null; render(); },
      open(b) { st.open = st.open === b.dataset.open ? null : b.dataset.open; render(); show(); },
      close() { st.open = null; render(); },
      plus(b, d) {
        const i = Number(b.dataset.i);
        const r = addTraining(slotsOf(d, i), fixedOf(d, i).filter(f => !skipped(f, i)).map(f => f.timeOfDay), st.last, sports);
        if (!r) return;
        st.open = i + '-' + r.index;
        setDay(d, i, r.slots);
        show();
      },
      sport(b, d) { edit(d, s => { s.modalities = [...choices[Number(b.dataset.val)]]; }); },
      part(b, d) { const k = Number(b.dataset.val); edit(d, s => { s.time_of_day = k < 0 ? null : PARTS[k][1]; }); },
      remove(b, d) { const [i, j] = st.open.split('-').map(Number); const l = slotsOf(d, i); l.splice(j, 1); st.open = null; setDay(d, i, l); },
      normal(b, d) { const i = Number(b.dataset.i); st.open = null; setDay(d, i, patternFor(d.pattern, i, monday())); },
      skip(b) {
        const { id } = b.dataset, date = dateOf(Number(b.dataset.i)), skip = b.dataset.skip === 'true';
        st.open = null;
        run(() => opts.actions.skipFixed(id, date, skip), { text: skip ? 'Deze keer overgeslagen.' : 'Staat er weer in.', plan: true, undo: () => opts.actions.skipFixed(id, date, !skip) });
      },
      accept(b, d) { run(() => opts.actions.savePattern(copy(d.suggestion.slots)), { text: 'Bewaard. Elke week staat nu zo ingevuld.', plan: true, undo: () => opts.actions.savePattern([]) }); },
      rest(b, d) { st.open = null; setWeek(d, () => [], true, 'Hele week rust. Daarna gaat je gewone week verder.'); },
      usual(b, d) { st.open = null; setWeek(d, i => (d.pattern ? patternFor(d.pattern, i, monday()) : slotsOf(d, i)), false, 'Weer je gewone week.'); },
      same(b, d) {
        st.open = null;
        setWeek(d, i => copy(d.day(addDays(opts.monday(), i)) || []).map(s => ({ minutes: s.minutes, modalities: s.modalities, time_of_day: s.time_of_day || null })), false, 'Volgende week is nu gelijk aan deze week.');
      },
      always(b, d) {
        const { i, slots } = st.msg.always, old = copy(d.pattern || []), date = dateOf(i);
        const next = [...old.filter(s => s.day !== DAYS[i]), ...slots.map(s => ({ day: DAYS[i], ...s }))];
        // Daarna de dag opnieuw bewaren: gelijk aan het patroon volgt hij het weer.
        run(() => Promise.all([opts.actions.savePattern(next), opts.actions.saveDay(date, slots)]),
          { text: LONG[i] + ' is nu elke week zo.', plan: true, undo: () => Promise.all([opts.actions.savePattern(old), opts.actions.saveDay(date, slots)]) });
      },
      undo() { const { undo } = st.msg; run(undo, null); },
      async plan() {
        const which = st.tab === 'next' ? 'volgende' : 'deze';
        st.msg = { text: 'Je plan wordt bijgewerkt…' };
        render();
        try { await queue; st.msg = { text: await opts.actions.replan(which) }; }
        catch (e) { st.msg = { text: 'Plannen mislukt: ' + e.message, plan: true }; }
        render();
      },
    };

    function edit(d, change) {
      const [i, j] = st.open.split('-').map(Number);
      const l = slotsOf(d, i), s = l[j];
      if (!s) return;
      change(s);
      sortSlots(l);
      st.open = i + '-' + l.indexOf(s);
      setDay(d, i, l);
    }
    function show() { const p = el.querySelector('.we-panel'); if (p) p.scrollIntoView({ block: 'nearest' }); }

    el.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (b && el.contains(b)) act[b.dataset.act](b, opts.data());
    });

    // Omlaag scrollen met je vinger op een schuif mag de tijd niet veranderen: de
    // browser meldt dan pointercancel en de oude waarde komt terug.
    el.addEventListener('pointerdown', e => {
      st.scrolled = false;
      st.drag = e.target.matches('.we-range') ? { el: e.target, value: e.target.value } : null;
    });
    el.addEventListener('pointercancel', () => {
      if (!st.drag) return;
      st.drag.el.value = st.drag.value;
      live(st.drag.el);
      st.drag = null;
      st.scrolled = true;
    });
    el.addEventListener('pointerup', () => { st.drag = null; });

    function live(r) {
      const m = Number(r.value), i = Number(r.dataset.i), j = Number(r.dataset.j);
      r.style.setProperty('--we-fill', (m / MAX * 100) + '%');
      r.setAttribute('aria-valuetext', m ? duration(m) : 'rust');
      el.querySelector('[data-out="' + i + '-' + j + '"]').textContent = duration(m);
      el.querySelector('.we-head').innerHTML = headline(opts.data(), { i, j, m });
    }
    el.addEventListener('input', e => { if (e.target.matches('.we-range')) live(e.target); });
    el.addEventListener('change', e => {
      const t = e.target, d = opts.data();
      if (t.dataset.key === 'freq') {
        const i = Number(t.dataset.i), from = { this: opts.monday(), next: addDays(opts.monday(), 7) }[t.value];
        return setDay(d, i, slotsOf(d, i).map(({ biweekly_from, ...s }) => (from ? { ...s, biweekly_from: from } : s)));
      }
      if (!t.matches('.we-range')) return;
      st.drag = null;
      if (st.scrolled) return render();
      const i = Number(t.dataset.i), j = Number(t.dataset.j), m = Number(t.value), l = slotsOf(d, i);
      if (l[j]) { if (m) l[j].minutes = m; else { l.splice(j, 1); st.open = null; } }
      else if (m) l.push({ minutes: m, modalities: first(), time_of_day: null });
      else return render();
      setDay(d, i, l);
    });

    render();
    return { render };
  }

  // Losse invoer van het vaste patroon, zonder opslaan (route "Maak je plan").
  // slots: vorm van PUT /api/week-pattern. onChange(slots) na elke wijziging.
  // monday: maandag van deze week, voor om de week. set(slots) vult opnieuw.
  function mountPattern(el, { slots, sports, monday, onChange }) {
    let pattern = copy(slots || []);
    const ed = mount(el, {
      tabs: false, pattern: true, sports, monday: () => monday, today: () => monday,
      data: () => ({ pattern, suggestion: null, day: () => [], fixed: [], fixedLabel: () => '' }),
      actions: { savePattern: async next => { pattern = next; if (onChange) onChange(copy(next)); } },
    });
    return { get: () => copy(pattern), set(next) { pattern = copy(next || []); ed.render(); } };
  }

  const API = { mount, mountPattern, duration, partOf, partLabel, sportLabel, addTraining, patternFor, sameSlots };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.PFWeekEditor = API;
})(typeof window !== 'undefined' ? window : globalThis);
