// Kaart van het coachgeheugen (M6m, coachprofiel P2): vaste, deterministische
// opmaak, geen krachtensimulatie. De knopen (categorieën) op een ellips rond het
// midden, de punten (geheugen en site-regels) in een waaier rond hun knoop, en de koppeldoelen (oefening,
// sessietype, doel, gesprek, ...) op een buitenring in de richting van de
// punten die ernaar wijzen. Zelfde invoer geeft altijd dezelfde kaart.
// Browser: window.PFMemoryMap. Node (tests): module.exports.
(function (root) {
  // Breed (desktop) en smal (telefoon): smal is hoger dan breed, met minder
  // en kortere labels, zodat tekst op 390 px breed nog minstens 11 px is.
  const SIZES = {
    wide:   { W: 760, H: 520, catRx: 212, catRy: 150, outRx: 318, outRy: 226, maxTargets: 24, labelMax: 18, charW: 6.3 },
    narrow: { W: 400, H: 600, catRx: 106, catRy: 170, outRx: 164, outRy: 272, maxTargets: 12, labelMax: 13, charW: 7.2 },
  };
  const MAX_TARGETS = SIZES.wide.maxTargets;
  const CAT_R = 38; // straal van een knoop; app.js tekent dezelfde maat

  const rad = d => d * Math.PI / 180;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // items: [{ id, category, expired, site, links:[{kind,target,label}], source_conversation_id }]
  // site: true = regel uit de site (alleen-lezen, geen koppelingen).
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

    // Punten: per categorie ringen van hoogstens 7, als halve waaier naar
    // buiten gericht zodat ze niet tussen de buurknopen vallen (P2: acht
    // knopen, met site-regels erbij). Site-regels (m.site) staan vooraan.
    const PER_RING = 5, STEP = 28;
    const points = [];
    for (const c of cats) {
      const mine = items.filter(m => m.category === c.key);
      c.count = mine.length;
      c.siteCount = mine.filter(m => m.site).length;
      mine.forEach((m, j) => {
        const ring = Math.floor(j / PER_RING);
        const inRing = Math.min(PER_RING, mine.length - ring * PER_RING);
        const k = j - ring * PER_RING;
        const span = (inRing - 1) * STEP;
        const a = c.angle + (inRing === 1 ? 0 : -span / 2 + k * STEP) + (ring % 2 ? STEP / 2 : 0);
        const r = CAT_R + 16 + ring * 20;
        points.push({ id: m.id, cat: c.key, expired: !!m.expired, site: !!m.site,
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
          const ox = t.w / 2 + CAT_R + PAD - Math.abs(t.x - c.x), oy = 13 + CAT_R + PAD - Math.abs(t.y - c.y);
          if (ox > 0 && oy > 0) { t.y += (t.y >= c.y ? 1 : -1) * oy; moved = true; }
        }
        // Punten ontwijken alleen in de eerste helft: labels en knopen gaan voor.
        if (it < 20) for (const p of points) {
          const ox = t.w / 2 + 8 - Math.abs(t.x - p.x), oy = 13 + 8 - Math.abs(t.y - p.y);
          if (ox > 0 && oy > 0) { t.y += (t.y >= p.y ? 1 : -1) * oy; moved = true; }
        }
        t.y = clamp(t.y, 16, H - 16);
      }
      if (!moved) break;
    }

    const keptEdges = edges.filter(e => !e.to.startsWith('tg:') || shownKeys.has(e.to.slice(3)));
    for (const p of points) keptEdges.unshift({ type: 'cat', from: 'pt:' + p.id, to: 'cat:' + p.cat });

    return { W, H, cats, points, targets, edges: keptEdges, hidden };
  }

  // Knooplabel in hoogstens twee regels zodat het binnen de cirkel past:
  // splitsen op de spatie die het dichtst bij het midden ligt, anders een
  // lang woord met koppelteken.
  const BREAKS = { Beschikbaarheid: ['Beschik-', 'baarheid'], Achtergrond: ['Achter-', 'grond'] };
  function labelLines(label, max = 10) {
    label = String(label || '');
    if (label.length <= max) return [label];
    if (BREAKS[label]) return BREAKS[label];
    const spaces = [...label.matchAll(/ /g)].map(m => m.index);
    if (spaces.length) {
      const mid = label.length / 2;
      const at = spaces.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
      return [label.slice(0, at), label.slice(at + 1)];
    }
    const cut = Math.ceil(label.length / 2);
    return [label.slice(0, cut) + '-', label.slice(cut)];
  }

  const api = { layout, labelLines, MAX_TARGETS, SIZES, CAT_R };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PFMemoryMap = api;
})(typeof window !== 'undefined' ? window : globalThis);
