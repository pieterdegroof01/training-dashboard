// Laadvolgorde bij paginalading (B1, B2). Hevy-workouts worden opgehaald door
// GET /api/hevy/workouts en nieuwe Strava-activiteiten door
// GET /api/strava/activities (incrementele sync); de engine-staat
// (GET /api/state/full) leest de database. Liepen die parallel, dan telde een
// net binnengekomen workout of rit pas bij de volgende lading mee. Daarom:
// eerst de bronnen ophalen (onderling parallel), daarna pas de staat rekenen.
// De overige laders lopen parallel. Faalt een bron, dan wordt de staat toch
// gerekend (op wat al in de database staat). Eén bron: de browser leest
// window.PFLoadOrder, de tests require() dit bestand.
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

  const api = { loadSources };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFLoadOrder = api;
})(typeof window !== 'undefined' ? window : this);
