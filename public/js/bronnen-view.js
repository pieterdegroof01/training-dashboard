// Bronnenpagina (B3): teksten bij GET /api/bronnen. Status, reden, versheid en
// gevolg komen uit bronnen.js op de server; dit bestand zet ze alleen om in
// korte zinnen en tijden voor Instellingen › Bronnen en de bronstatus op
// Vandaag. Geen eigen drempels. De browser leest window.PFBronnen, de tests
// require() dit bestand.
(function (root) {
  'use strict';

  const TZ = 'Europe/Amsterdam';

  function dag(ms, timeZone = TZ) {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  }

  // Tijd als "Vandaag 07:12", "Gisteren 21:14" of "wo 16 dec". Een kale datum
  // (YYYY-MM-DD, bv. gewicht of slaap) krijgt geen klokuur.
  function wanneer(v, nowMs = Date.now(), timeZone = TZ) {
    if (!v) return null;
    const alleenDatum = /^\d{4}-\d{2}-\d{2}$/.test(String(v));
    const ms = alleenDatum ? Date.parse(v + 'T12:00:00Z') : Date.parse(v);
    if (!Number.isFinite(ms)) return null;
    const d = alleenDatum ? String(v) : dag(ms, timeZone);
    const vandaag = dag(nowMs, timeZone);
    const gisteren = dag(nowMs - 86400000, timeZone);
    const uur = alleenDatum ? '' : ' ' + new Intl.DateTimeFormat('nl-NL', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
    if (d === vandaag) return 'Vandaag' + uur;
    if (d === gisteren) return 'Gisteren' + uur;
    const opts = { timeZone: alleenDatum ? 'UTC' : timeZone, weekday: 'short', day: 'numeric', month: 'short' };
    if (d.slice(0, 4) !== vandaag.slice(0, 4)) opts.year = 'numeric';
    return new Intl.DateTimeFormat('nl-NL', opts).format(new Date(ms)).replace(/\./g, '');
  }

  // Statuslabel en toon voor de chip op een bronkaart.
  function chip(b) {
    if (b.status === 'ok') return { tekst: 'Bijgewerkt', toon: 'ok' };
    if (b.status === 'geen_data') return { tekst: 'Nog geen data', toon: '' };
    if (b.laatsteFout && b.laatsteFout.actueel) return { tekst: 'Laatste poging mislukt', toon: 'bad' };
    if (b.id === 'voeding') return { tekst: 'Vandaag nog leeg', toon: 'warn' };
    return { tekst: 'Verouderd', toon: 'warn' };
  }

  function lijst(namen) {
    return namen.length < 2 ? namen.join('') : namen.slice(0, -1).join(', ') + ' en ' + namen[namen.length - 1];
  }

  // Oordeelregel boven de sectie.
  function oordeel(bronnen) {
    const p = (bronnen || []).filter(b => b.status === 'verouderd');
    if (!p.length) return { titel: 'Alle bronnen bijgewerkt.', sub: 'Geen bron loopt achter, dus elke tab rekent met de nieuwste data.', toon: 'ok' };
    const tabs = [...new Set(p.flatMap(b => b.minderBetrouwbaar || []))];
    return {
      titel: (p.length === 1 ? p[0].label + ' vraagt aandacht.' : p.length + ' bronnen vragen aandacht.'),
      sub: p.map(b => b.label + ': ' + chip(b).tekst.toLowerCase()).join(' · ') + (tabs.length ? '. Minder betrouwbaar: ' + lijst(tabs) + '.' : ''),
      toon: p.some(b => b.laatsteFout && b.laatsteFout.actueel) ? 'bad' : 'warn',
    };
  }

  // Compacte status op Vandaag: stil als alles klopt, opvallend bij een probleem.
  function vandaagStatus(bronnen) {
    if (!bronnen || !bronnen.length) return null;
    const p = bronnen.filter(b => b.status === 'verouderd');
    if (!p.length) return { probleem: false, tekst: 'Bronnen bijgewerkt' };
    const tekst = p.length === 1 ? p[0].label + ': ' + chip(p[0]).tekst.toLowerCase() : lijst(p.map(b => b.label)) + ' lopen achter';
    return { probleem: true, tekst, toon: oordeel(bronnen).toon };
  }

  const SOORT = { webhook: 'Webhook', sync: 'Synchronisatie', ophalen: 'Ophalen', import: 'CSV-import', handmatig: 'Handmatig', coach: 'Via de coach' };
  const BRON = { strava: 'Strava', hevy: 'Hevy', garmin: 'Garmin', gewicht: 'Gewicht', slaap: 'Slaap', voeding: 'Voeding' };

  // Synclog-regel als zin. Een geslaagde ophaling zonder nieuwe items is ruis
  // (Hevy haalt bij elke paginalading op) en valt weg in relevant().
  function gebeurtenis(ev) {
    const s = SOORT[ev.kind] || ev.kind;
    const n = ev.item_count;
    if (!ev.ok) return s + ' mislukt' + (ev.error ? ': ' + ev.error : '');
    if (ev.kind === 'handmatig' || ev.kind === 'coach') return s + (n > 1 ? ', ' + n + ' ingevoerd' : ', ingevoerd');
    return s + ': ' + (n === 1 ? '1 nieuw' : (n || 0) + ' nieuw');
  }

  function relevant(events, max = 12) {
    return (events || []).filter(e => !e.ok || (e.item_count || 0) > 0).slice(0, max);
  }

  const api = { wanneer, chip, oordeel, vandaagStatus, gebeurtenis, relevant, BRON };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFBronnen = api;
})(typeof window !== 'undefined' ? window : this);
