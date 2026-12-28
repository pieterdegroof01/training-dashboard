'use strict';
// Telt gebeurtenissen per sleutel binnen een tijdvenster, in het geheugen.
// ponytail: één appproces; bij meerdere instanties telt elk apart, dan naar Postgres.
function createLimiter(max, windowMs, now = () => Date.now()) {
  const hits = new Map(); // sleutel → tijdstippen
  function fresh(key) {
    const t = now();
    for (const [k, times] of hits) {
      const left = times.filter(x => t - x < windowMs);
      if (left.length) hits.set(k, left); else hits.delete(k);
    }
    return hits.get(key) || [];
  }
  const isFull = key => fresh(key).length >= max;
  const add = key => { hits.set(key, [...fresh(key), now()]); };
  return {
    isFull, add,
    // true = mag niet meer; anders telt deze poging mee.
    hit(key) { if (isFull(key)) return true; add(key); return false; },
    undo(key) { hits.set(key, fresh(key).slice(0, -1)); },
    reset(key) { hits.delete(key); },
  };
}

module.exports = { createLimiter };
