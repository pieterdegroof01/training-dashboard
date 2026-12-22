// Krachtsessie van vandaag (G16): wat deed je op de vorige training van dezelfde split?
// Leest alleen Hevy-gegevens terug, rekent of adviseert niets.
(function (root) {
  const LABEL = { legs: 'beendag', push: 'pushdag', pull: 'pulldag', upper: 'bovenlichaamdag', full: 'full-body-dag' };

  // Fijner dan de engine (_splitKey voegt push en pull samen): de oefeningen moeten overeenkomen.
  function splitOf(text) {
    const t = String(text || '').toLowerCase();
    if (/\blegs?\b|\bbenen\b|\bbeen|lower|onderlichaam/.test(t)) return 'legs';
    if (/full|volledig|total/.test(t)) return 'full';
    if (/push|chest/.test(t)) return 'push';
    if (/pull|\bback\b/.test(t)) return 'pull';
    if (/upper|bovenlichaam/.test(t)) return 'upper';
    return null;
  }

  // Zwaarste werkset; bij gelijk gewicht de set met de meeste herhalingen, daarna de langste.
  function bestSet(sets) {
    const val = s => [s.weight_kg || 0, s.reps || 0, s.duration_seconds || 0];
    return sets.reduce((a, b) => {
      const x = val(a), y = val(b), i = x.findIndex((v, k) => v !== y[k]);
      return i >= 0 && y[i] > x[i] ? b : a;
    });
  }

  function setLabel(s) {
    const kg = s.weight_kg > 0 ? String(Math.round(s.weight_kg * 100) / 100).replace('.', ',') + ' kg' : '';
    if (kg && s.reps) return kg + ' × ' + s.reps;
    if (s.reps) return s.reps + ' herh.';
    const sec = s.duration_seconds ? s.duration_seconds + ' s' : '';
    return [kg, sec].filter(Boolean).join(' × ');
  }

  // Lokale datum: een workout van 's avonds laat staat in UTC soms op een andere dag.
  function localDate(iso) {
    const d = new Date(iso);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // session: geplande krachtsessie; dayStartMs: begin van vandaag, de workout van vandaag telt niet als vorige.
  function previous(session, workouts, dayStartMs) {
    // Gekozen Hevy-workout (vaste of losse sessie): dezelfde routine of naam, geen split raden.
    const name = t => String(t || '').trim().toLowerCase();
    const own = session && session.hevyTitle ? session : null;
    const split = own ? null : splitOf(session && session.split) || splitOf(session && session.title);
    if (!split && !own) return null;
    const out = { split, label: own ? own.hevyTitle : LABEL[split], via: null, date: null, exercises: [] };
    const past = (workouts || [])
      .filter(w => Date.parse(w.start_time) < dayStartMs)
      .sort((a, b) => Date.parse(b.start_time) - Date.parse(a.start_time));
    // Eigen namen (zoals Anterior of Posterior) noemen geen split. Voor een beendag telt dan de
    // beenbelasting die de engine al per workout geeft (feed.legLoadClass).
    const hit = w => {
      if (own) return (!!own.hevyRoutineId && w.routine_id === own.hevyRoutineId) || name(w.title) === name(own.hevyTitle);
      const ws = splitOf(w.title);
      return ws ? ws === split : split === 'legs' && ['moderate', 'heavy', 'very_heavy'].includes(w.feed && w.feed.legLoadClass);
    };
    for (const w of past.filter(hit)) {
      const exercises = (w.exercises || []).map(e => {
        const work = (e.sets || []).filter(s => s.type !== 'warmup' && (s.reps > 0 || s.duration_seconds > 0));
        return work.length ? { name: e.title || '', sets: work.length, best: setLabel(bestSet(work)) } : null;
      }).filter(Boolean);
      if (exercises.length) return { ...out, via: own || splitOf(w.title) ? null : (w.title || null), date: localDate(w.start_time), exercises };
    }
    return out;
  }

  const api = { splitOf, bestSet, setLabel, previous };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PFStrengthSession = api;
})(typeof window !== 'undefined' ? window : this);
