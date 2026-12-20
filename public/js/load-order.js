// Laadvolgorde.
//
// Paginalading (LT4, besluit Pieter 2026-12-20): loadThenSync. Alle laders lezen
// alleen de database (GET /api/strava/activities?sync=0, /api/hevy/workouts?sync=0)
// en lopen parallel met de engine-staat; de pagina staat er zodra die klaar zijn.
// Daarna haalt sync() op de achtergrond nieuwe Strava- en Hevy-data op
// (POST /api/bronnen/sync). Kwam er iets nieuws binnen, dan ververst onNew() de
// pagina; een nieuwe rit verschijnt dus een paar seconden later. Dit vervangt de
// B1/B2-keuze "eerst ophalen, dan rekenen" voor de paginalading.
//
// Sync-knop: loadSources. Eerst de bronnen ophalen (onderling parallel), daarna pas
// de staat rekenen, zodat wat je net binnenhaalt meteen meetelt (B1, B2). Faalt een
// bron, dan wordt de staat toch gerekend (op wat al in de database staat).
//
// Eén bron: de browser leest window.PFLoadOrder, de tests require() dit bestand.
(function (root) {
  'use strict';

  // first: laders die vóór state klaar moeten zijn. hevy: oude naam (B1),
  // telt als één extra eerste lader.
  function loadSources({ others = [], first = [], hevy = null, state }) {
    const before = [...first, ...(hevy ? [hevy] : [])];
    const sourcesThenState = Promise.allSettled(before.map(fn => Promise.resolve().then(() => fn())))
      .then(() => state());
    return Promise.allSettled([...others.map(fn => Promise.resolve().then(() => fn())), sourcesThenState]);
  }

  // loaders: parallel, alleen database. sync: achtergrondophaling, geeft het aantal
  // nieuwe items terug. onNew(n): ververst de pagina als n > 0. Een fout in sync of
  // onNew breekt de pagina niet. Geeft { loaded, synced }: loaded is klaar zodra de
  // pagina er staat, synced zodra de achtergrondsync (en eventuele verversing) klaar is.
  function loadThenSync({ loaders = [], sync = null, onNew = null }) {
    const loaded = Promise.allSettled(loaders.map(fn => Promise.resolve().then(() => fn())));
    const synced = loaded.then(async () => {
      if (!sync) return 0;
      let nieuw = 0;
      try { nieuw = Number(await sync()) || 0; } catch { return 0; }
      if (nieuw > 0 && onNew) { try { await onNew(nieuw); } catch { /* pagina blijft staan */ } }
      return nieuw;
    });
    return { loaded, synced };
  }

  const api = { loadSources, loadThenSync };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFLoadOrder = api;
})(typeof window !== 'undefined' ? window : this);
