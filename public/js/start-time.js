// Begintijd van een training: tonen, wijzigen (deze keer of elke week) en melden als de
// agenda op de telefoon een wijziging nog niet heeft opgehaald (AGN3). Tijden berekent de
// server (startTimes.js); hier staat geen rekenwerk. De browser leest window.PFTijd, de
// tests require() dit bestand.
(function (root) {
  'use strict';
  const sessionName = typeof require === 'function' ? require('./session-name.js') : root.PFSessionName;
  const DAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
  const WHY = {
    deze_keer: 'je koos deze tijd zelf', elke_week: 'je koos deze tijd voor elke week', vast: 'dit is de tijd van je vaste sessie', eigen: 'deze tijd staat in je vaste week',
    dagdeel: 'dit is jouw tijd voor het dagdeel uit je vaste week', gewoon: 'dit is je gewone tijd',
    zes_uur: 'verschoven, zodat er zes uur tussen kracht en duur zit', ruimte: 'verschoven, omdat de training anders niet op de dag past',
  };
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const toHm = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const weekday = date => DAYS[new Date(date + 'T12:00:00Z').getUTCDay()];
  const dateText = date => new Date(date + 'T12:00:00Z').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const and = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' en ' + l[l.length - 1]);

  const isOpen = s => !!s && s.completionScore === undefined && !s.matchedActivityId && !s.matchedWorkoutId && !s.stravaId && !s.missed && !s.unplanned && !/^(rest|rust)$/i.test(s.type || '');
  // Begintijd om te tonen; bij een gedane training zegt de geplande tijd niets meer.
  const time = s => (isOpen(s) && s.startTime) || null;
  const canChange = (s, date, today) => isOpen(s) && !!s.startTime && date >= today;
  // Op volgorde van de dag, met de plek in het weekplan erbij: routes werken met die plek.
  const inOrder = list => (list || []).map((s, i) => ({ s, i })).sort((a, b) => (a.s.startTime || '').localeCompare(b.s.startTime || '') || a.i - b.i);

  // ── Paneel ────────────────────────────────────────────────────────────────
  function options(value) {
    const l = [];
    for (let m = 300; m <= 1320; m += 15) l.push(toHm(m));
    if (!l.includes(value)) l.push(value);
    return l.sort().map(t => '<option' + (t === value ? ' selected' : '') + '>' + t + '</option>').join('');
  }
  function sheetHtml({ session: s, date, value, busy, error, result }) {
    const day = weekday(date), fixed = s.source === 'fixed', min = Number(s.duration) || 0, off = busy ? ' disabled' : '';
    const own = s.startReason === 'deze_keer' || s.startReason === 'elke_week';
    return '<div class="pl-tile-h"><h2 class="pf-tile__title" id="tdTitel" tabindex="-1">Begintijd</h2><button type="button" class="pf-btn-text" data-td="sluit">Sluiten</button></div>' +
      '<p class="td-ses"><b>' + esc(sessionName.name(s)) + '</b><span>' + cap(dateText(date)) + ', ' + s.startTime + (min ? ' tot ' + toHm(toMin(s.startTime) + min) : '') + '</span></p>' +
      '<p class="pl-note">Waarom deze tijd: ' + WHY[s.startReason in WHY ? s.startReason : 'gewoon'] + '.</p>' +
      '<div class="fg"><label for="tdTijd">Andere begintijd</label><select id="tdTijd"' + off + '>' + options(value || s.startTime) + '</select></div>' +
      '<div class="td-acts"><button type="button" class="pf-btn-soft pf-btn-soft--primary" data-td="een"' + off + '>Alleen deze ' + day + '</button>' +
      (fixed ? '' : '<button type="button" class="pf-btn-soft" data-td="elke"' + off + '>Elke ' + day + '</button>') +
      (own ? '<button type="button" class="pf-btn-text" data-td="terug"' + off + '>' + (s.startReason === 'elke_week' ? 'Niet meer elke ' + day : 'Terugzetten') + '</button>' : '') + '</div>' +
      (fixed ? '<p class="pl-note">De tijd voor elke week wijzig je bij Vaste sessies op Doelen.</p>' : '') +
      (error ? '<p class="alert alert-error" role="alert">' + esc(error) + '</p>' : '') +
      '<div role="status">' + (result || []).map((t, i) => '<p class="pl-note">' + (i ? esc(t) : '<b>' + esc(t) + '</b>') + '</p>').join('') + '</div>';
  }

  // Wat er na het opslaan te melden is. r: antwoord van de server; kind: een, elke of terug.
  function resultText({ list, index, date, kind, r, agenda }) {
    const s = list[index], day = weekday(date), out = [];
    out.push(kind === 'elke' ? 'Elke ' + day + ' om ' + s.startTime + '.' : kind === 'een' ? 'Alleen op ' + dateText(date) + ' om ' + s.startTime + '.' : 'Teruggezet naar ' + s.startTime + '.');
    const name = i => sessionName.name(list[i]);
    for (const m of r.moved || []) out.push(name(m.index) + ' schuift mee van ' + m.from + ' naar ' + m.to + '.');
    for (const c of r.clashes || []) {
      if (c.kind === 'overlap') out.push('Let op: dit overlapt met ' + sessionName.lower(name(c.index)) + ' om ' + list[c.index].startTime + '.');
      else out.push('Let op: tussen het begin van kracht en duur zit nu ' + String(Math.round(c.minutes / 6) / 10).replace('.', ',') + ' uur. Je plan rekent met minstens zes uur, zodat de ene training de andere niet in de weg zit.');
    }
    if (agenda) out.push('Je agenda neemt dit over zodra je telefoon hem weer ophaalt, meestal binnen enkele uren.');
    return out;
  }

  // ── Agenda loopt achter ───────────────────────────────────────────────────
  const when = (date, today) => {
    const n = Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
    return n === 0 ? 'vandaag' : n === 1 ? 'morgen' : weekday(date);
  };
  function lagLine({ date, was, now }, today) {
    const day = cap(when(date, today)) + ': ', at = x => (x.time ? ' om ' + x.time : '');
    const lower = x => sessionName.lower(x.name);
    if (!was) return day + lower(now) + at(now) + ' ontbreekt nog.';
    if (!now) return day + lower(was) + at(was) + ' staat er nog in, maar is vervallen.';
    if (was.name !== now.name) return day + 'er staat nog ' + lower(was) + at(was) + ', het is nu ' + lower(now) + at(now) + '.';
    if (was.time !== now.time) return day + lower(now) + ' staat er nog' + (was.time ? ' om ' + was.time : ' zonder tijd') + ', het is nu ' + (now.time || 'zonder tijd') + '.';
    if (was.minutes !== now.minutes) return day + lower(now) + ' duurt nu ' + now.minutes + ' in plaats van ' + was.minutes + ' minuten.';
    return day + 'de blokken van ' + lower(now) + ' zijn gewijzigd.';
  }
  function fetchedText(iso, now = new Date()) {
    const d = new Date(iso), t = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    return (d.toDateString() === now.toDateString() ? 'vandaag' : d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })) + ' om ' + t;
  }
  // dates: de dagen die dit scherm toont. Leeg als de agenda voor die dagen klopt.
  function lagHtml(feed, dates, today, now) {
    const list = ((feed && feed.lag) || []).filter(x => dates.includes(x.date));
    if (!list.length) return '';
    const lines = list.slice(0, 3).map(x => lagLine(x, today)), more = list.length - lines.length;
    return '<div class="gp-c"><h2>Je agenda loopt achter</h2><p>' + lines.map(esc).join('<br>') + (more ? '<br>En nog ' + more + (more === 1 ? ' wijziging.' : ' wijzigingen.') : '') + '</p>' +
      '<p class="gp-small">Open de Agenda-app op je telefoon om hem te verversen. Laatst opgehaald ' + fetchedText(feed.fetchedAt, now) + '. PeakForm zelf klopt altijd.</p></div>';
  }

  // ── Browser ───────────────────────────────────────────────────────────────
  let env = null, P = null, feed = null;
  const $ = id => root.document.getElementById(id);

  function renderLag() {
    const today = env.today(), next = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
    for (const [id, dates] of [['vdAgenda', [today, next]], ['wkAgenda', env.weekDates()]]) {
      const el = $(id), html = lagHtml(feed, dates, today);
      if (!el) continue;
      if (el.innerHTML !== html) el.innerHTML = html;
      el.hidden = !html;
    }
  }
  async function loadLag() {
    try { feed = (await env.api('/api/calendar-feed')).feed; } catch { return; } // de melding is extra; zonder verandert er niets
    renderLag();
  }

  function draw(focus) {
    if (!P) return;
    const id = focus || root.document.activeElement?.id;
    $('tdSheet').innerHTML = sheetHtml({ ...P, session: P.session });
    if (id) $(id)?.focus({ preventScroll: true });
  }
  function close() {
    if (!P) return;
    for (const id of ['tdSheet', 'tdScrim']) $(id).classList.remove('is-open');
    const { opener, key } = P;
    P = null;
    // De knop kan opnieuw getekend zijn.
    (opener && opener.isConnected && opener !== root.document.body ? opener : key && root.document.querySelector(key))?.focus?.({ preventScroll: true });
  }
  async function save(kind) {
    const p = P, body = { title: p.session.title ?? null, time: kind === 'terug' ? null : p.value || p.session.startTime, every: kind === 'elke' };
    Object.assign(p, { busy: true, error: '', result: null });
    draw();
    try {
      const r = await env.api('/api/weekplan/' + p.date + '/' + p.index + '/tijd', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const list = r.weekPlan[p.date];
      Object.assign(p, { session: list[p.index], value: null, result: resultText({ list, index: p.index, date: p.date, kind, r, agenda: !!(feed && feed.fetchedAt) }) });
      env.saved(r.weekPlan);
      loadLag();
    } catch (e) {
      p.error = e.message || 'Opslaan lukte niet. Probeer het opnieuw.';
      if (e.status === 409) env.reload();
    }
    p.busy = false;
    if (P === p) draw('tdTitel');
  }
  function open(date, index, key) {
    const session = env.session(date, index);
    if (!canChange(session, date, env.today())) return;
    if (!$('tdSheet')) {
      root.document.body.insertAdjacentHTML('beforeend', '<div class="st-scrim" id="tdScrim"></div><aside class="st-sheet td-sheet" id="tdSheet" role="dialog" aria-modal="true" aria-labelledby="tdTitel"></aside>');
      $('tdScrim').addEventListener('click', close);
      $('tdSheet').addEventListener('click', e => {
        const b = e.target.closest('[data-td]');
        if (!b || !P || P.busy) return;
        if (b.dataset.td === 'sluit') close(); else save(b.dataset.td);
      });
      $('tdSheet').addEventListener('change', e => { if (P && e.target.id === 'tdTijd') P.value = e.target.value; });
      root.document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    }
    P = { date, index, session, value: null, busy: false, error: '', result: null, opener: root.document.activeElement, key };
    draw();
    for (const id of ['tdSheet', 'tdScrim']) $(id).classList.add('is-open');
    draw('tdTitel');
  }

  // e: { api, today, weekDates, session(datum, plek), saved(weekPlan), reload }
  function init(e) {
    env = e;
    // Terug uit de Agenda-app: kijk of hij intussen is bijgewerkt.
    root.document.addEventListener('visibilitychange', () => { if (!root.document.hidden && feed && (feed.lag || []).length) loadLag(); });
  }

  const api = { init, open, loadLag, renderLag: () => env && renderLag(), time, canChange, inOrder, sheetHtml, resultText, lagHtml };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFTijd = api;
})(typeof window !== 'undefined' ? window : this);
