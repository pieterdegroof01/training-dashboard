// Kaart van het coachgeheugen (M6m): vaste, deterministische opmaak, geen
// krachtensimulatie. Vijf categorieën op een vijfhoek rond het midden, de
// punten in een waaier rond hun categorie, en de koppeldoelen (oefening,
// sessietype, doel, gesprek, ...) op een buitenring in de richting van de
// punten die ernaar wijzen. Zelfde invoer geeft altijd dezelfde kaart.
// Browser: window.PFMemoryMap. Node (tests): module.exports.
(function (root) {
  // Breed (desktop) en smal (telefoon): smal is hoger dan breed, met minder
  // en kortere labels, zodat tekst op 390 px breed nog minstens 11 px is.
  const SIZES = {
    wide:   { W: 760, H: 520, catRx: 150, catRy: 112, outRx: 318, outRy: 226, maxTargets: 24, labelMax: 18, charW: 6.3 },
    narrow: { W: 400, H: 600, catRx: 104, catRy: 150, outRx: 160, outRy: 266, maxTargets: 12, labelMax: 13, charW: 7.2 },
  };
  const MAX_TARGETS = SIZES.wide.maxTargets;

  const rad = d => d * Math.PI / 180;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // items: [{ id, category, expired, links:[{kind,target,label}], source_conversation_id }]
  // opts.categories: volgorde; opts.catLabel(key); opts.convLabel(id) voor bronnen
  // die niet als koppeling in de lijst staan.
  function layout(items, opts = {}) {
    const S = SIZES[opts.size] || SIZES.wide;
    const { W, H } = S, CX = W / 2, CY = H / 2 + 2;
    const CAT_RX = S.catRx, CAT_RY = S.catRy, OUT_RX = S.outRx, OUT_RY = S.outRy;
    const short = s => { s = String(s || ''); return s.length > S.labelMax ? s.slice(0, S.labelMax - 1).trimEnd() + '…' : s; };
    const pillW = s => Math.round(short(s).length * S.charW + 22);
    const categories = opts.categories || ['blessure', 'voorkeur', 'afspraak', 'gevoel', 'doel'];
    const catLabel = opts.catLabel || (k => k);
    const convLabel = opts.convLabel || (id => 'Gesprek ' + id);
    items = Array.isArray(items) ? items : [];

    const cats = categories.map((key, i) => {
      const a = -90 + i * (360 / categories.length);
      return { key, label: catLabel(key), angle: a, x: CX + CAT_RX * Math.cos(rad(a)), y: CY + CAT_RY * Math.sin(rad(a)), count: 0 };
    });
    const catByKey = new Map(cats.map(c => [c.key, c]));

    // Punten: per categorie ringen van hoogstens 9, waaier naar buiten gericht.
    const points = [];
    for (const c of cats) {
      const mine = items.filter(m => m.category === c.key);
      c.count = mine.length;
      mine.forEach((m, j) => {
        const ring = Math.floor(j / 9);
        const inRing = Math.min(9, mine.length - ring * 9);
        const k = j - ring * 9;
        const span = inRing === 1 ? 0 : Math.min(300, (inRing - 1) * 36);
        const a = c.angle + (inRing === 1 ? 0 : -span / 2 + k * span / (inRing - 1)) + ring * 18;
        const r = 54 + ring * 22;
        points.push({ id: m.id, cat: c.key, expired: !!m.expired,
          x: clamp(c.x + r * Math.cos(rad(a)), 10, W - 10), y: clamp(c.y + r * 0.82 * Math.sin(rad(a)), 10, H - 10) });
      });
    }
    const ptById = new Map(points.map(p => [p.id, p]));

    // Koppeldoelen verzamelen; de bron van een punt telt als gesprek.
    const tmap = new Map();
    const edges = [];
    const addTarget = (kind, target, label, pid, type) => {
      const key = kind + '|' + target;
      if (!tmap.has(key)) tmap.set(key, { key, kind, target: String(target), label: label || String(target), ids: [] });
      const t = tmap.get(key);
      if (!t.ids.includes(pid)) { t.ids.push(pid); edges.push({ type, from: 'pt:' + pid, to: 'tg:' + key }); }
    };
    for (const m of items) {
      if (!ptById.has(m.id)) continue;
      for (const l of m.links || []) {
        if (l.kind === 'punt') {
          const other = Number(l.target);
          if (ptById.has(other) && other !== m.id) edges.push({ type: 'punt', from: 'pt:' + m.id, to: 'pt:' + other });
          continue;
        }
        addTarget(l.kind, l.target, l.label, m.id, 'link');
      }
      if (m.source_conversation_id != null) {
        const already = (m.links || []).some(l => l.kind === 'gesprek' && String(l.target) === String(m.source_conversation_id));
        if (!already) addTarget('gesprek', m.source_conversation_id, convLabel(m.source_conversation_id), m.id, 'bron');
      }
    }

    // Meest gekoppelde doelen eerst; bij gelijkstand op sleutel (stabiel).
    let all = [...tmap.values()].sort((a, b) => b.ids.length - a.ids.length || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const shown = all.slice(0, S.maxTargets);
    const shownKeys = new Set(shown.map(t => t.key));
    const hidden = all.length - shown.length;

    // Hoek = richting van het zwaartepunt van de gekoppelde punten.
    for (const t of shown) {
      let sx = 0, sy = 0;
      for (const id of t.ids) { const p = ptById.get(id); sx += p.x; sy += p.y; }
      t.angle = Math.atan2((sy / t.ids.length - CY) / OUT_RY, (sx / t.ids.length - CX) / OUT_RX) * 180 / Math.PI;
    }
    shown.sort((a, b) => a.angle - b.angle || (a.key < b.key ? -1 : 1));
    const gap = Math.min(15, 360 / Math.max(shown.length, 1));
    for (let i = 1; i < shown.length; i++) {
      if (shown[i].angle < shown[i - 1].angle + gap) shown[i].angle = shown[i - 1].angle + gap;
    }
    // Wat na de vorige stap voorbij een volle ronde schuift, gelijk verdelen.
    if (shown.length && shown[shown.length - 1].angle - shown[0].angle > 360 - gap) {
      shown.forEach((t, i) => { t.angle = shown[0].angle + i * (360 / shown.length); });
    }
    const targets = shown.map(t => {
      const w = pillW(t.label);
      return { key: t.key, kind: t.kind, target: t.target, label: t.label, short: short(t.label), w, count: t.ids.length, ids: t.ids,
        x: clamp(CX + OUT_RX * Math.cos(rad(t.angle)), w / 2 + 4, W - w / 2 - 4),
        y: clamp(CY + OUT_RY * Math.sin(rad(t.angle)), 16, H - 16) };
    });

    // Labels die elkaar raken uit elkaar duwen (vaste volgorde, vast aantal rondes),
    // en weg van de categorieknopen, zodat geen tekst over een andere valt.
    const PAD = 6;
    for (let it = 0; it < 40; it++) {
      let moved = false;
      for (let i = 0; i < targets.length; i++) {
        for (let j = i + 1; j < targets.length; j++) {
          const a = targets[i], b = targets[j];
          const ox = (a.w + b.w) / 2 + PAD - Math.abs(a.x - b.x);
          const oy = 26 + PAD - Math.abs(a.y - b.y);
          if (ox <= 0 || oy <= 0) continue;
          moved = true;
          const dir = (b.y > a.y || (b.y === a.y && j > i)) ? 1 : -1;
          a.y -= dir * oy / 2; b.y += dir * oy / 2;
        }
        const t = targets[i];
        for (const c of cats) {
          const ox = t.w / 2 + 34 + PAD - Math.abs(t.x - c.x), oy = 13 + 34 + PAD - Math.abs(t.y - c.y);
          if (ox > 0 && oy > 0) { t.y += (t.y >= c.y ? 1 : -1) * oy; moved = true; }
        }
        t.y = clamp(t.y, 16, H - 16);
      }
      if (!moved) break;
    }

    const keptEdges = edges.filter(e => !e.to.startsWith('tg:') || shownKeys.has(e.to.slice(3)));
    for (const p of points) keptEdges.unshift({ type: 'cat', from: 'pt:' + p.id, to: 'cat:' + p.cat });

    return { W, H, cats, points, targets, edges: keptEdges, hidden };
  }

  const api = { layout, MAX_TARGETS, SIZES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PFMemoryMap = api;
})(typeof window !== 'undefined' ? window : globalThis);
