// Laadvolgorde bij paginalading (B1). Hevy-workouts worden opgehaald door
// GET /api/hevy/workouts; de engine-staat (GET /api/state/full) leest de
// database. Liepen die parallel, dan telde een net binnengekomen workout pas
// bij de volgende lading mee. Daarom: Hevy eerst, daarna pas de staat rekenen.
// De overige laders lopen parallel. Faalt Hevy, dan wordt de staat toch
// gerekend (op wat al in de database staat). Eén bron: de browser leest
// window.PFLoadOrder, de tests require() dit bestand.
(function (root) {
  'use strict';

  function loadSources({ others = [], hevy, state }) {
    const hevyThenState = Promise.resolve()
      .then(() => hevy())
      .catch(() => {})
      .then(() => state());
    return Promise.allSettled([...others.map(fn => Promise.resolve().then(() => fn())), hevyThenState]);
  }

  const api = { loadSources };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFLoadOrder = api;
})(typeof window !== 'undefined' ? window : this);
