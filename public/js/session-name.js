// Trainingen in gewone woorden: één naam voor Doelen, Week, Vandaag, Maak je plan en
// de uitleg bij een wijziging. "Duur Z2 70min" heet overal "Rustige duurrit"; duur en
// zone staan ernaast (effort), niet in de naam.
// Alleen voor het scherm. De opgeslagen s.title blijft de sleutel waar engine, coach,
// Hevy en het koppelen van trainingen op rekenen: schrijf deze naam nooit terug.
// Eén bron: de browser leest window.PFSessionName, server en tests require() dit bestand.
(function (root) {
  'use strict';

  const SPLIT = { push: 'push', pull: 'pull', legs: 'benen', full: 'full body', upper: 'bovenlichaam', lower: 'onderlichaam' };
  const FALLBACK = { cycling: 'Fietsen', running: 'Hardlopen', strength: 'Krachttraining', rest: 'Rust' };
  // Zo beginnen de titels van de planner. Al het andere is een eigen naam (Strava, Hevy,
  // zelf ingevuld) en blijft letterlijk staan.
  const PLANNER = /^(?:(?:Back-to-back|Klimblokken|Heuvel|Kort): )*(?:Herstel Z1|Duur Z2|Tempo|Sweet Spot|Drempel|VO2max|Maximaal|Over-unders|Surges|Racesimulatie|Racetempo|Lange rit|Opener|Training \d|Herhaling|Critical speed|Rustige rit|Rustige loop|Lopen en wandelen|(?:Fietsen|Hardlopen) \S+ Z\d$)/;

  // Ook oude plannen met Strava-namen of 'gym' als soort.
  function modality(s) {
    const t = String(s.type || '');
    return /ride|cycling/i.test(t) ? 'cycling' : /run/i.test(t) ? 'running' : s.split || /gym|kracht|weight|strength/i.test(t) ? 'strength' : /^(rest|rust)$/i.test(t) ? 'rest' : '';
  }
  const rawTitle = s => String(s.title || s.titel || '').trim();
  // "3×10min" wordt "3 × 10 min".
  const tidy = t => String(t || '').replace(/(\d)\s*×\s*(\d)/g, '$1 × $2').replace(/(\d)min\b/g, '$1 min');
  // Een getal en zijn eenheid blijven op één regel (alleen op het scherm, na esc).
  const glue = t => t.replace(/(\d) (×|min|u|W|km)(?![a-z])/g, '$1\u00a0$2').replace(/× (\d)/g, '×\u00a0$1');
  // Midden in een zin; een afkorting als VO2max houdt zijn hoofdletter.
  const lower = t => (/^[A-Z]{2}/.test(t) ? t : (t.charAt(0).toLowerCase() + t.slice(1)).replace('sweet Spot', 'sweet spot'));

  function name(s) {
    const mod = modality(s), run = mod === 'running', title = rawTitle(s);
    if (!title) {
      if (s.split) { const k = String(s.split).toLowerCase(); return 'Kracht ' + (SPLIT[k] || s.split); }
      return s.description || FALLBACK[mod] || 'Training';
    }
    if (mod === 'strength' || s.unplanned || !PLANNER.test(title)) return title;
    const easy = run ? 'Rustige duurloop' : 'Rustige duurrit', recovery = run ? 'Herstelloop' : 'Herstelrit';
    return tidy(title
      .replace(/Duur Z2( \d+min)?|^(Fietsen|Hardlopen) duur Z2$/, easy)
      .replace(/Herstel Z1( \d+min)?|^(Fietsen|Hardlopen) herstel Z1$/, recovery)
      .replace(/^(?:Fietsen|Hardlopen) (\S+) Z\d$/, (_, t) => t.charAt(0).toUpperCase() + t.slice(1))
      .replace(/ \d+:\d\d-\d+:\d\d\/km/, '')      // tempo staat bij het blok
      .replace(/ Z\d(?= )/, '')
      .replace(/ \d+(?:[.,]\d+)?min\b(?! aaneen)/, '') // totale duur; "3×10min" heeft geen spatie ervoor
      .replace(' op gevoel', '')
      .replace(/ min Z2$/, ' min rustig')
      .replace(/(\d)\.(\d)/g, '$1,$2')).trim();
  }

  // Het blok waar de training om draait.
  function mainBlock(s) {
    const work = (s.blokken || []).filter(b => b.type === 'work');
    return work.find(b => b.herhalingen > 1) || work[work.length - 1] || null;
  }
  // Wat naast de naam hoort: "zone 2" of "op gevoel". Leeg bij kracht en eigen trainingen.
  function effort(s) {
    if (modality(s) === 'strength' || s.unplanned) return '';
    const b = mainBlock(s), title = rawTitle(s);
    const zone = /^Z(\d)/.exec((b && b.zone) || '') || (!b && PLANNER.test(title) && /\bZ(\d)\b/.exec(title)) || null;
    if (b && b.opGevoel) return zone && title.includes(zone[0] + ' ') ? 'zone ' + zone[1] + ', op gevoel' : 'op gevoel';
    return zone ? 'zone ' + zone[1] : '';
  }

  const api = { name, effort, mainBlock, tidy, glue, lower };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PFSessionName = api;
})(typeof window !== 'undefined' ? window : globalThis);
