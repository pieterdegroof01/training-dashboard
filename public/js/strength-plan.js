// Kracht in "Maak je plan" en daarna (KR5): de vragen naar het krachtschema, de
// oefeningen bij een krachttraining, en het paneel op Week en Vandaag waarin je een
// oefening wisselt, het schema in Hevy zet of je schema aanpast. Rekent zelf niets:
// sets, herhalingen, meldingen en grenzen komen van de server (strengthStart.js),
// die de krachtcanon gebruikt. De browser leest window.PFKracht, de tests require()
// dit bestand.
(function (root) {
  'use strict';

  const MAX_TRAININGS = 7, FIRST_ROUTINES = 6;
  // Sleutels van strengthPlan.MUSCLES; een klein deel, in gewone woorden.
  const SPIEREN = [['quadriceps', 'Bovenbenen voor'], ['hamstrings', 'Bovenbenen achter'], ['glutes', 'Billen'], ['calves', 'Kuiten'], ['chest', 'Borst'], ['upper_back', 'Bovenrug'], ['lats', 'Brede rugspier'],
    ['lower_back', 'Onderrug'], ['shoulders', 'Schouders'], ['biceps', 'Biceps'], ['triceps', 'Triceps'], ['abdominals', 'Buik'], ['full_body', 'Hele lichaam'], ['other', 'Iets anders']];
  const MATERIAAL = [['sportschool', 'Sportschool'], ['dumbbells', 'Thuis met dumbbells'], ['lichaamsgewicht', 'Zonder materiaal', 'Prima om te beginnen. Voor echt zware kracht heb je later gewicht nodig.']];

  const esc = t => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const komma = n => String(n).replace('.', ',');
  const maanden = m => (m === 6 ? 'een half jaar' : m % 12 ? m + ' maanden' : m === 12 ? 'een jaar' : (m === 24 ? 'twee' : m / 12) + ' jaar');

  // ── Zelf ingevuld schema: tekst ↔ oefeningen ──────────────────────────────
  // Eén oefening per regel: "Squat 3 x 8", "Bankdrukken 4x6-8 80 kg", "Plank 3 x 45 s",
  // "Squat 1 x 5 + 3 x 8". Wat er niet staat wordt nooit geraden.
  const GROEP = /(\d{1,3})\s*(?:[x×*]|sets?\s+(?:van|x|×)?)\s*(\d{1,4})(?:\s*(?:-|–|tot|t\/m)\s*(\d{1,3}))?\s*(seconden|sec|s|minuten|min)?(?![a-z\d])/gi;
  function leesOefeningen(tekst) {
    const exercises = [];
    for (const regel of String(tekst || '').split('\n').map(r => r.trim()).filter(Boolean)) {
      const groepen = [...regel.matchAll(GROEP)];
      const title = (groepen.length ? regel.slice(0, groepen[0].index) : regel).replace(/[\s:;,.\-–]+$/, '').replace(/^[-•*\s]+/, '');
      if (!title) return { error: 'Zet voor elke regel de naam van de oefening, bijvoorbeeld Squat 3 x 8' };
      if (!groepen.length) return { error: 'Zet achter ' + title + ' je sets en herhalingen, bijvoorbeeld 3 x 8' };
      const sets = [];
      groepen.forEach((g, i) => {
        const rest = regel.slice(g.index + g[0].length, groepen[i + 1]?.index), kg = /(\d+(?:[.,]\d+)?)\s*kg/i.exec(rest) || /(\d+(?:[.,]\d+)?)\s*kg/i.exec(i ? '' : title);
        const tijd = g[4] ? Number(g[2]) * (/^m/i.test(g[4]) ? 60 : 1) : null;
        for (let n = 0; n < Number(g[1]) && n < 21; n++) sets.push({ type: 'normal', reps: tijd ? null : Number(g[2]), repsMax: !tijd && g[3] ? Number(g[3]) : null,
          weightKg: kg ? Number(kg[1].replace(',', '.')) : null, seconds: tijd });
      });
      if (!sets.length) return { error: 'Zet achter ' + title + ' minstens één set' };
      exercises.push({ title, sets });
    }
    return exercises.length ? { exercises } : { error: 'Vul minstens één oefening in' };
  }

  // Gelijke sets bij elkaar: "3 × 6 tot 8, 80 kg". kort: zoals iemand het typt.
  function setsTekst(sets, kort) {
    const groepen = [];
    for (const s of sets || []) {
      const wat = (s.seconds ? s.seconds + ' s' : s.reps == null ? 'tot je niet meer kunt' : s.reps + (s.repsMax > s.reps ? (kort ? '-' : ' tot ') + s.repsMax : '')) + (s.weightKg ? (kort ? ' ' : ', ') + komma(s.weightKg) + ' kg' : '');
      const l = groepen[groepen.length - 1], key = s.type + wat;
      if (l && l.key === key) l.n++; else groepen.push({ key, n: 1, wat, warm: s.type === 'warmup' });
    }
    return groepen.filter(g => kort || !g.warm || groepen.every(x => x.warm)).map(g => g.n + (kort ? ' x ' : ' × ') + g.wat).join(' + ');
  }
  const naarTekst = exercises => (exercises || []).map(e => e.title + ' ' + setsTekst(e.sets, true)).join('\n');

  // ── De vragen ──────────────────────────────────────────────────────────────
  const legeTraining = () => ({ id: null, naam: '', tekst: '' });
  const leeg = () => ({ bron: null, hevy: [], zelf: [legeTraining()], zelfOpen: false, alle: false, spier: {}, vraag: [], mat: null, erv: null, uit: null, open: null, swaps: {} });

  // Vult in wat al bewaard is. ctx: context van GET /api/strength-choice of /api/plan/start.
  function vooraf(k, ctx) {
    const c = ctx?.choice;
    for (const t of ctx?.trainings || []) for (const e of t.exercises) if (e.muscle) k.spier[e.title] = e.muscle;
    k.hevy = (ctx?.trainings || []).filter(t => t.hevyRoutineId).map(t => t.hevyRoutineId);
    const zelf = (ctx?.trainings || []).filter(t => !t.hevyRoutineId).map(t => ({ id: t.id, naam: t.name, tekst: naarTekst(t.exercises) }));
    if (zelf.length) { k.zelf = zelf; k.zelfOpen = true; }
    if (!c) return k;
    k.bron = c.source;
    if (c.source === 'peakform') Object.assign(k, { mat: c.equipment, swaps: { ...c.swaps }, erv: { novice: 'new', intermediate: 'mid' }[ctx.level] || (ctx.level ? 'long' : null) });
    return k;
  }

  const zelfZichtbaar = (k, ctx) => k.zelfOpen || !ctx.hevy || (ctx.routines && !ctx.routines.length);
  const ingevuld = t => t.naam.trim() || t.tekst.trim();
  const vraagtPauze = (k, ctx) => !ctx.known && (k.bron === 'eigen' || ['mid', 'long'].includes(k.erv));

  function klaar(k, ctx) {
    if (!k.bron) return false;
    if (k.bron === 'peakform') return !!k.mat && (ctx.known || !!k.erv);
    return (k.hevy.length > 0 || (zelfZichtbaar(k, ctx) && k.zelf.some(ingevuld))) && k.vraag.every(t => k.spier[t]);
  }

  // → { answer } voor de server, of { error }.
  function antwoord(k, ctx) {
    const pause = vraagtPauze(k, ctx) ? k.uit : null;
    if (k.bron === 'peakform') return { answer: { source: 'peakform', equipment: k.mat, ...(ctx.known ? {} : { experience: k.erv }), pause, swaps: k.swaps } };
    const trainings = k.hevy.map(id => ({ hevyRoutineId: id }));
    for (const [i, t] of (zelfZichtbaar(k, ctx) ? k.zelf : []).entries()) {
      if (!ingevuld(t)) continue;
      const naam = t.naam.trim() || 'Training ' + (i + 1), r = leesOefeningen(t.tekst);
      if (r.error) return { error: naam + ': ' + r.error };
      trainings.push({ ...(t.id ? { id: t.id } : {}), name: naam, exercises: r.exercises.map(e => ({ ...e, ...(k.spier[e.title] ? { muscle: k.spier[e.title] } : {}) })) });
    }
    return { answer: { source: 'eigen', trainings, pause } };
  }

  const optie = (veld, waarde, titel, sub, aan) => '<button type="button" class="pm-opt" id="kr-' + veld + '-' + esc(waarde) + '" data-kr="' + veld + '" data-waarde="' + esc(waarde) + '" aria-pressed="' + !!aan + '"><b>' + esc(titel) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</button>';
  const opties = (veld, nu, lijst, een) => '<div class="pm-opts' + (een ? ' pm-een' : '') + '">' + lijst.map(([w, t, s]) => optie(veld, w, t, s, nu === w)).join('') + '</div>';
  const kopje = t => '<h3 class="pm-tussen">' + t + '</h3>';
  const enLijst = l => (l.length > 1 ? l.slice(0, -1).join(', ') + ' en ' : '') + l[l.length - 1];
  // Eén vraag. Beantwoord klapt hij dicht tot een regel die je weer opent met een tik;
  // de regel houdt het id van het gekozen antwoord, zodat de focus daar blijft.
  const vraag = (k, veld, titel, lijst, kop = true) => {
    const nu = lijst.find(([w]) => w === (veld === 'uit' ? k.uit || '' : k[veld]));
    if (!nu || k.open === veld) return (kop ? kopje(titel) : '') + opties(veld, nu?.[0], lijst, true);
    return '<button type="button" class="kr-rij" id="kr-' + veld + '-' + esc(nu[0]) + '" data-kr="open" data-waarde="' + veld + '" aria-expanded="false"><span>' + esc(titel) + '</span><b>' + esc(nu[1]) + '</b><i>Wijzig</i></button>';
  };
  const letter = i => String.fromCharCode(65 + i);

  function eigenHtml(k, ctx) {
    let h = '';
    if (ctx.hevy) {
      const r = ctx.routines;
      h += kopje('Welke routines uit Hevy?');
      if (ctx.routinesFout) h += '<p class="pl-note">' + esc(ctx.routinesFout) + '. Je kunt je trainingen ook zelf invullen.</p>';
      else if (!r) h += '<span class="pf-skel" style="height:120px"></span>';
      else if (!r.length) h += '<p class="pl-note">Er staan geen routines in je Hevy. Vul je training hieronder in.</p>';
      else {
        const toon = k.alle ? r : r.filter((x, i) => i < FIRST_ROUTINES || k.hevy.includes(x.hevyRoutineId));
        h += '<div class="pm-opts pm-een">' + toon.map(x => {
          const n = k.hevy.indexOf(x.hevyRoutineId), namen = x.exercises.slice(0, 3).map(e => e.title).join(', ');
          return optie('hevy', x.hevyRoutineId, (n >= 0 ? letter(n) + '. ' : '') + x.name, x.exercises.length + (x.exercises.length === 1 ? ' oefening: ' : ' oefeningen: ') + namen, n >= 0);
        }).join('') + '</div>' + (r.length > toon.length ? '<button type="button" class="pf-btn-text" data-kr="alle">Toon alle ' + r.length + ' routines</button>' : '') +
          (k.hevy.length > 1 ? '<p class="pl-note">Je doet ze op volgorde van aantikken: A, B, C.</p>' : '');
      }
    }
    if (!zelfZichtbaar(k, ctx)) return h + '<button type="button" class="pf-btn-text" data-kr="zelfOpen">Zelf een training invullen</button>';
    h += k.zelf.map((t, i) => '<div class="kr-zelf"><div class="fg"><label for="kr-naam-' + i + '">Training ' + (i + 1) + '</label><input id="kr-naam-' + i + '" data-krveld="naam" data-i="' + i + '" maxlength="100" autocomplete="off" placeholder="Naam, bijvoorbeeld Benen" value="' + esc(t.naam) + '"></div>' +
      '<div class="fg"><label for="kr-tekst-' + i + '">Oefeningen, één per regel</label><textarea id="kr-tekst-' + i + '" data-krveld="tekst" data-i="' + i + '" rows="4" placeholder="Squat 3 x 8 80 kg&#10;Leg curl 3 x 12">' + esc(t.tekst) + '</textarea></div></div>').join('') +
      (k.zelf.length + k.hevy.length < MAX_TRAININGS ? '<button type="button" class="pf-btn-text" data-kr="meer">Nog een training</button>' : '') +
      (ctx.hevy ? '' : '<p class="pl-note">Gebruik je Hevy? Koppel het bij Instellingen, dan kies je hier je routines.</p>');
    if (k.vraag.length) h += '<div class="kr-spier" id="krSpier">' + kopje('Welke spiergroep train je hiermee?') + '<p class="pl-note">Deze ' + (k.vraag.length === 1 ? 'oefening kennen' : 'oefeningen kennen') + ' we niet. Zo weten we wanneer je benen rust nodig hebben.</p><div class="pm-velden">' +
      k.vraag.map((t, i) => '<div class="fg"><label for="kr-spier-' + i + '">' + esc(t) + '</label><select id="kr-spier-' + i + '" data-krveld="spier" data-titel="' + esc(t) + '"><option value="">Kies een spiergroep</option>' +
        SPIEREN.map(([w, n]) => '<option value="' + w + '"' + (k.spier[t] === w ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>').join('') + '</div></div>';
    return h;
  }

  function pauzeHtml(k, ctx) {
    const L = ctx.limits, w = L.pauseWeeks;
    return vraag(k, 'uit', w.short + ' weken of langer gestopt?', [['', 'Nee'], ['short', w.short + ' tot ' + w.long + ' weken', 'Je begint lichter'],
      ['long', 'Langer dan ' + w.long + ' weken', 'Je begint lichter'], ['reset', 'Langer dan ' + L.resetMonths + ' maanden', 'Je begint opnieuw, licht']]);
  }

  // Hoe het schema bij de rest past. naast: 'fietsen', 'lopen' of null; hoofd: kracht is het hoofddoel.
  function html(k, ctx, { naast = null, hoofd = false } = {}) {
    const m = ctx.limits.levelMonths, pf = k.bron === 'peakform';
    return '<div class="kr" data-kr-vorm>' + vraag(k, 'bron', 'Schema', [['eigen', 'Mijn eigen schema', 'PeakForm kiest de dagen, je schema blijft zoals het is'],
      ['peakform', 'Een schema van PeakForm', naast && !hoofd ? 'Hele lichaam, passend naast je ' + naast : 'Passend bij je doel en je ervaring']], false) +
      (k.bron === 'eigen' ? eigenHtml(k, ctx) : '') +
      (pf ? vraag(k, 'mat', 'Waar train je?', MATERIAAL) : '') +
      (pf && ctx.known ? '<p class="pl-note">Je ervaring halen we uit je trainingen in Hevy.</p>' : '') +
      (pf && k.mat && !ctx.known ? vraag(k, 'erv', 'Deed je al aan krachttraining?', [['new', 'Nee, of korter dan ' + maanden(m.intermediate), 'Je begint licht'],
        ['mid', maanden(m.intermediate).replace(/^./, c => c.toUpperCase()) + ' tot ' + maanden(m.advanced)], ['long', 'Langer dan ' + maanden(m.advanced)]]) : '') +
      (k.bron && vraagtPauze(k, ctx) ? pauzeHtml(k, ctx) : '') + '</div>';
  }

  // Verwerkt een tik in de vragen. true als er iets veranderde.
  function klik(k, b) {
    const v = b.dataset.kr, w = b.dataset.waarde;
    if (v === 'hevy') { const i = k.hevy.indexOf(w); if (i >= 0) k.hevy.splice(i, 1); else if (k.hevy.length < MAX_TRAININGS) k.hevy.push(w); }
    else if (v === 'open') k.open = w;
    else if (v === 'alle') k.alle = true;
    else if (v === 'zelfOpen') k.zelfOpen = true;
    else if (v === 'meer') k.zelf.push(legeTraining());
    else if (['bron', 'mat', 'erv', 'uit'].includes(v)) { if (v === 'mat' && k.mat !== w) k.swaps = {}; k[v] = w || null; k.open = null; }
    else return false;
    return true;
  }
  function veld(k, inp) {
    const { krveld: v, i, titel } = inp.dataset;
    if (v === 'spier') { if (inp.value) k.spier[titel] = inp.value; else delete k.spier[titel]; }
    else if (v === 'naam' || v === 'tekst') { k.zelf[i][v] = inp.value; if (v === 'tekst') k.vraag = []; }
    else return false;
    return true;
  }
  // Routines pas ophalen als iemand zijn eigen schema kiest. klaar() tekent opnieuw.
  function laadRoutines(k, ctx, opnieuw) {
    if (k.bron !== 'eigen' || !ctx.hevy || ctx.routines || ctx.bezig || ctx.routinesFout) return;
    ctx.bezig = true;
    root.api('/api/hevy/routines').then(r => {
      ctx.routines = r.routines;
      k.hevy = k.hevy.filter(id => r.routines.some(x => x.hevyRoutineId === id));
    }, e => { ctx.routinesFout = e.message; }).then(() => { ctx.bezig = false; opnieuw(); });
  }

  // ── Oefeningen bij een training ────────────────────────────────────────────
  const over = rpe => { const n = 10 - rpe, w = v => v + (v === 1 ? ' herhaling' : ' herhalingen'); return Number.isInteger(n) ? w(n) : Math.floor(n) + ' of ' + w(Math.ceil(n)); };
  const oefeningenVan = (s, d) => (s.exercises?.length ? s.exercises : d?.trainings?.[s.strengthTrainingId]?.exercises) || [];

  function samenvatting(s, d) {
    const n = oefeningenVan(s, d).length, licht = s.strengthLighter ? 'lichtere week' : d?.start ? (d.start.kind === 'restart' ? 'rustige herstart' : 'licht begin') : '';
    return [s.strengthSource === 'eigen' ? 'Je eigen schema' : '', n ? n + (n === 1 ? ' oefening' : ' oefeningen') : '', licht].filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase());
  }

  // open: oefening-id waarvan de alternatieven openstaan.
  function oefeningenHtml(s, d, { open = null, wissel = true } = {}) {
    const lijst = oefeningenVan(s, d), pf = s.strengthSource === 'peakform', st = d?.start;
    if (!lijst.length) return '';
    let h = lijst.map(e => {
      const x = pf ? d?.exercises?.[e.exerciseId] : null;
      const keuze = (x?.opties || []).filter(o => !lijst.some(y => y.exerciseId === o.id));
      const isOpen = open === e.exerciseId && keuze.length;
      return '<div class="kr-oef"><b>' + esc(x?.naam || e.title) + '</b><em>' + esc(setsTekst(e.sets)) + '</em>' + (x ? '<span>' + esc(x.uitvoering) + '</span>' : '') +
        (wissel && keuze.length ? '<button type="button" class="pf-btn-text" data-krdoe="wissel" data-id="' + e.exerciseId + '" id="kr-w-' + esc(s.strengthTrainingId) + '-' + e.exerciseId + '" aria-expanded="' + !!isOpen + '">Andere oefening</button>' : '') +
        (isOpen ? '<div class="kr-alt" role="group" aria-label="Kies een andere oefening">' + keuze.map(o => '<button type="button" class="pf-chip" data-krdoe="kies" data-van="' + e.exerciseId + '" data-naar="' + o.id + '">' + esc(o.naam) + '</button>').join('') + '</div>' : '') + '</div>';
    }).join('');
    const n = [];
    if (pf) {
      const bw = d?.equipment === 'lichaamsgewicht', rpe = lijst[0].sets[0]?.rpe;
      if (st?.kind === 'restart') n.push(bw ? 'Kies een variant die ruim onder je kunnen ligt.' : 'Neem ongeveer ' + Math.round(st.loadFraction * 100) + '% van het gewicht van vóór je pauze.');
      if (rpe) n.push('Stop elke set als je nog ' + over(rpe) + ' over hebt' + (st?.kind === 'restart' ? '.' : bw ? '; kies de variant die daarbij past.' : '; kies het gewicht dat daarbij past.'));
      if (d?.lightLoad) n.push('Zijn je dumbbells daar te licht voor? Doe ' + d.lightLoad.reps + ' tot ' + d.lightLoad.repsMax + ' herhalingen, tot je er nog ' + (10 - d.lightLoad.rpe) + ' over hebt.');
    } else if (st?.kind === 'restart') n.push('Begin met de helft van je sets, op ongeveer ' + Math.round(st.loadFraction * 100) + '% van je oude gewicht.');
    else if (st?.kind === 'novice') n.push('Je was er lang uit. Doe nu ' + st.sets + ' sets van ' + st.reps + ' per oefening, met steeds nog ' + st.left + ' herhalingen over.');
    if (s.strengthLighter) n.push(pf ? 'Lichtere week: minder sets, ' + (d?.equipment === 'lichaamsgewicht' ? 'dezelfde oefeningen.' : 'hetzelfde gewicht.') : 'Lichtere week: doe de helft van je sets op hetzelfde gewicht.');
    return h + (n.length ? '<p class="pl-note">' + n.join(' ') + '</p>' : '');
  }

  // Nieuwe keuze na een tik op een alternatief, zolang er nog niets bewaard is.
  function wisselIn(swaps, d, van, naar) {
    const origineel = d.exercises[van].origineel, uit = { ...swaps };
    if (origineel === naar) delete uit[origineel]; else uit[origineel] = naar;
    return uit;
  }

  // Canonmeldingen: wat je nu anders doet meteen, de rest achter "Waarom zo?".
  const meldingen = (d, main) => (d?.notices || []).filter(n => n.main === main).map(n => '<p class="pl-note">' + esc(n.text) + '</p>').join('');
  function verloopHtml(d) {
    const c = d?.course;
    if (!c) return '';
    return c.steps.map(s => '<div class="pl-row"><span>' + esc(s.label) + '</span><b>' + esc(s.text) + '</b></div>').join('') + c.progress.map(t => '<p class="pl-note">' + esc(t) + '</p>').join('');
  }

  // ── Naar Hevy ──────────────────────────────────────────────────────────────
  // Schrijft alleen na een tik; de server maakt per training één routine.
  const HV = { bezig: false, uit: null };
  function hevyHtml(ctx) {
    if (!ctx?.hevy) return '<p class="pl-note">Koppel Hevy bij Instellingen, dan zet je dit schema met één tik in de app waarmee je traint.</p>';
    const r = HV.uit, uniek = l => [...new Set(l)];
    let h = '<p class="pl-note">PeakForm maakt per training een eigen routine in Hevy. Je andere routines blijven zoals ze zijn.</p>';
    if (r?.error) h += '<p class="pl-note" role="alert"><b>' + esc(r.error) + '.</b></p>';
    if (r?.routines?.length) {
      const zelf = r.routines.filter(x => x.status === 'aangepast_in_hevy'), klaarGezet = r.routines.filter(x => x.status !== 'aangepast_in_hevy');
      if (klaarGezet.length) h += '<p class="pl-note" role="status"><b>In Hevy ' + (klaarGezet.every(x => x.status === 'bijgewerkt') ? 'bijgewerkt' : 'klaargezet') + ':</b> ' + enLijst(klaarGezet.map(x => esc(x.title.replace('PeakForm: ', '')))) + '.</p>';
      if (zelf.length) h += '<p class="pl-note"><b>' + enLijst(zelf.map(x => esc(x.title.replace('PeakForm: ', '')))) + '</b> heb je in Hevy zelf aangepast, dus die laten we staan.</p><button type="button" class="pf-btn-text" data-krdoe="vervang">Toch vervangen door dit schema</button>';
    }
    if (r?.missing?.length) h += '<p class="pl-note"><b>Staat niet in Hevy:</b> ' + uniek(r.missing.map(x => x.name)).map(esc).join(', ') + '. Doe die zonder te loggen.</p>';
    if (r?.variants?.length) h += '<p class="pl-note"><b>Heet anders in Hevy:</b> ' + uniek(r.variants.map(x => x.name + ' staat er als ' + x.hevyTitle)).map(esc).join('; ') + '.</p>';
    if (r?.leftover?.length) h += '<p class="pl-note"><b>Hoort niet meer bij je schema:</b> ' + r.leftover.map(x => esc(x.title)).join(', ') + '. Verwijder die zelf in Hevy.</p>';
    const klaarNu = r && !r.error;
    return h + '<button type="button" class="pf-btn-soft kr-hevy" data-krdoe="hevy"' + (HV.bezig ? ' disabled' : '') + '>' + (HV.bezig ? 'Bezig met Hevy' : klaarNu || ctx.synced ? 'Werk bij in Hevy' : 'Zet in Hevy') + '</button>';
  }
  async function naarHevy(ctx, overwrite, opnieuw) {
    if (HV.bezig) return;
    HV.bezig = true; HV.uit = null; opnieuw();
    try { HV.uit = await root.api('/api/strength-plan/hevy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(overwrite ? { overwrite: true } : {}) }); ctx.synced = ctx.synced || true; }
    catch (e) { HV.uit = { ...(e.body || {}), error: e.message }; }
    HV.bezig = false; opnieuw();
  }

  // ── Paneel op Week en Vandaag ──────────────────────────────────────────────
  let P = null; // { date, idx, ctx, d, open, vorm, k, fout, bezig, opener }
  const put = body => root.api('/api/strength-choice', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const sessie = () => root.PFKrachtSessie(P.date, P.idx);

  function paneelHtml() {
    const s = sessie(), kopTekst = P.vorm ? 'Krachtschema aanpassen' : (s?.title || 'Kracht').replace(/^Kracht: /, '');
    let h = '<div class="pl-tile-h"><h2 class="pf-tile__title" id="krTitel" tabindex="-1">' + esc(kopTekst) + '</h2><button type="button" class="pf-btn-text" data-krdoe="sluit">Sluiten</button></div>';
    if (P.fout) h += '<div class="alert alert-error" role="alert">' + esc(P.fout) + '</div>';
    if (!P.ctx) return h + (P.fout ? '' : '<span class="pf-skel" style="height:220px"></span>');
    if (P.vorm) return h + html(P.k, P.ctx, { naast: P.naast, hoofd: P.hoofd }) + '<div class="pl-acts kr-acts"><button type="button" class="pf-btn-soft pf-btn-soft--primary" id="krBewaar" data-krdoe="bewaar"' + (P.bezig || !klaar(P.k, P.ctx) ? ' disabled' : '') + '>' + (P.bezig ? 'Je week wordt gepland' : 'Bewaar en plan opnieuw') + '</button><button type="button" class="pf-btn-text" data-krdoe="terug">Terug</button></div>';
    const w = meldingen(P.d, false);
    return h + '<p class="pl-note">' + esc(samenvatting(s, P.d)) + (s?.duration ? ', ' + s.duration + ' min' : '') + '.</p>' + (oefeningenHtml(s || {}, P.d, { open: P.open, wissel: !P.gedaan }) || '<p class="pl-note">Bij deze training staan geen oefeningen. Kies een krachtschema, dan komen ze er vanaf je volgende plan bij.</p>') +
      meldingen(P.d, true) + (w || P.d?.course ? '<details class="pm-meer"><summary>Hoe gaat je kracht verder?</summary>' + verloopHtml(P.d) + w + '</details>' : '') +
      (s?.strengthSource === 'peakform' && !P.gedaan ? '<h3 class="pm-tussen">Naar Hevy</h3>' + hevyHtml(P.ctx) : '') +
      '<div class="kr-los"><button type="button" class="pf-btn-text" data-krdoe="schema">' + (P.ctx.choice ? 'Krachtschema aanpassen' : 'Krachtschema kiezen') + '</button></div>';
  }
  function tekenPaneel(focus) {
    if (!P) return;
    const el = document.getElementById('krSheet'), id = focus || document.activeElement?.id;
    el.innerHTML = paneelHtml();
    if (id) document.getElementById(id)?.focus({ preventScroll: true });
    if (P.vorm && P.ctx) laadRoutines(P.k, P.ctx, () => tekenPaneel());
  }
  function sluit() {
    if (!P) return;
    document.getElementById('krSheet').classList.remove('is-open');
    document.getElementById('krScrim').classList.remove('is-open');
    P.opener?.focus?.({ preventScroll: true });
    P = null;
  }

  async function paneelKlik(e) {
    const b = e.target.closest('button');
    if (!b || !P || P.bezig) return;
    P.fout = '';
    if (b.dataset.kr) { if (klik(P.k, b)) tekenPaneel(); return; }
    const doe = b.dataset.krdoe, nu = P;
    if (doe === 'sluit') sluit();
    else if (doe === 'wissel') { P.open = P.open === b.dataset.id ? null : b.dataset.id; tekenPaneel(); }
    else if (doe === 'schema') { P.vorm = true; P.k = vooraf(leeg(), P.ctx); tekenPaneel('krTitel'); }
    else if (doe === 'terug') { P.vorm = false; tekenPaneel('krTitel'); }
    else if (doe === 'hevy' || doe === 'vervang') naarHevy(P.ctx, doe === 'vervang', () => { if (P === nu) tekenPaneel(); });
    else if (doe === 'kies') {
      P.bezig = true;
      try { await put({ swap: { from: b.dataset.van, to: b.dataset.naar } }); HV.uit = null; await root.loadUserData(); await laadPaneel(nu); if (P === nu) P.open = null; }
      catch (err) { nu.fout = err.message; }
      nu.bezig = false; if (P === nu) tekenPaneel('krTitel');
    } else if (doe === 'bewaar') {
      const r = antwoord(P.k, P.ctx);
      if (r.error) { P.fout = r.error; tekenPaneel(); return; }
      P.bezig = true; tekenPaneel();
      try { await put({ answer: r.answer }); HV.uit = null; await root.loadUserData(); if (P === nu) { nu.bezig = false; sluit(); } return; }
      catch (err) { if (err.body?.unknown?.length) nu.k.vraag = err.body.unknown; nu.fout = err.message; }
      nu.bezig = false; if (P === nu) tekenPaneel(nu.k.vraag.length ? 'kr-spier-0' : null);
    }
  }
  async function laadPaneel(p) {
    const r = await root.api('/api/strength-choice?date=' + p.date);
    p.ctx = { ...r.context, routines: p.ctx?.routines }; p.d = r.details;
  }

  // Opent het paneel bij krachttraining idx op date. naast en hoofd: zie html().
  async function open(date, idx, { naast = null, hoofd = false, gedaan = false } = {}) {
    if (!document.getElementById('krSheet')) {
      document.body.insertAdjacentHTML('beforeend', '<div class="st-scrim" id="krScrim"></div><aside class="st-sheet kr-sheet" id="krSheet" role="dialog" aria-modal="true" aria-labelledby="krTitel"></aside>');
      const el = document.getElementById('krSheet');
      document.getElementById('krScrim').addEventListener('click', sluit);
      el.addEventListener('click', paneelKlik);
      const invoer = e => {
        if (!P?.k || !e.target.dataset.krveld || (e.type === 'input') !== (e.target.tagName !== 'SELECT')) return;
        veld(P.k, e.target);
        document.getElementById('krBewaar').disabled = !klaar(P.k, P.ctx);
      };
      el.addEventListener('input', invoer); el.addEventListener('change', invoer);
      document.addEventListener('keydown', e => { if (e.key === 'Escape') sluit(); });
    }
    const p = P = { date, idx, naast, hoofd, gedaan, ctx: null, d: null, open: null, vorm: false, k: null, fout: '', bezig: false, opener: document.activeElement };
    HV.uit = null;
    tekenPaneel();
    document.getElementById('krSheet').classList.add('is-open');
    document.getElementById('krScrim').classList.add('is-open');
    try { await laadPaneel(p); } catch (e) { p.fout = e.message; }
    if (P === p) tekenPaneel('krTitel');
  }

  const API = { leesOefeningen, setsTekst, naarTekst, leeg, vooraf, klaar, antwoord, html, klik, veld, laadRoutines, samenvatting, oefeningenHtml, wisselIn, meldingen, verloopHtml, hevyHtml, naarHevy, open };
  if (typeof module === 'object' && module.exports) module.exports = API;
  else root.PFKracht = API;
})(typeof window !== 'undefined' ? window : this);
