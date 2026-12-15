/* ═══ PeakForm grafiek-tooltip ═══
   Eén gedeelde hover/tik-tooltip met verticale crosshair voor alle grafieken,
   in de hoofd-app en de activity-detail-subapp. Opmaak: .pf-ctip in
   components.css (zelfde marine ankerkaart als de uitleg-tooltip .pf-tip).

   De helper rekent niets: de aanroeper levert per punt de pixelpositie en de
   tekst zoals de engine of het endpoint die levert.

   Eigen SVG:
     PFChartTip.attach(svg, {
       points: [{ x, w, title, rows: [{ label, value, color, y }], note }],
                      // w: optionele breedte van dit punt (blok van ongelijke breedte)
       y0, y1,        // optioneel: verticale reikwijdte van de crosshair (viewBox)
       slot,          // optioneel: breedte van een staafkolom; dan een kolomband
                      // in plaats van een lijn
       maxDist,       // optioneel: max. afstand tot een punt in viewBox-px
     });
     Of met banen die elk een eigen x-as hebben: { lanes: [{ y0, y1, points, slot }] };
     de baan onder de aanwijzer bepaalt de tooltip.
     Roep attach aan na elke (her)tekening; listeners worden één keer gezet.
     keepTitles: true laat <title>-elementen staan (verplicht onder React).
     `color` is een CSS-kleur of een token ('--chart-hr'); `y` (viewBox) tekent
     een stip op die reeks.

   Chart.js: registreert zich automatisch als window.Chart bestaat. Alle
   grafieken krijgen index-modus, crosshair en deze tooltip in plaats van de
   canvas-tooltip. Per grafiek uit te zetten met options.plugins.pfCrosshair = false.

   Touch: tikken toont het dichtstbijzijnde punt, horizontaal slepen scrubt,
   verticaal scrollen blijft werken (touch-action: pan-y). Tik elders sluit. */
(function (root) {
  if (typeof document === 'undefined' || root.PFChartTip) return;

  const NS = 'http://www.w3.org/2000/svg';
  const EDGE = 8, GAP = 14;
  let tipEl = null, owner = null;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const col = c => !c ? 'currentColor' : (String(c).startsWith('--') ? 'var(' + c + ')' : c);

  function el() {
    if (tipEl) return tipEl;
    tipEl = document.createElement('div');
    tipEl.className = 'pf-ctip';
    tipEl.setAttribute('role', 'status');
    tipEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(tipEl);
    return tipEl;
  }

  function render(p) {
    let h = '';
    if (p.title) h += '<div class="pf-ctip__title">' + esc(p.title) + '</div>';
    (p.rows || []).forEach(r => {
      if (r == null) return;
      h += '<div class="pf-ctip__row">' +
        (r.color ? '<i class="pf-ctip__dot" style="background:' + col(r.color) + '"></i>' : '<i class="pf-ctip__dot is-empty"></i>') +
        '<span class="pf-ctip__lbl">' + esc(r.label) + '</span>' +
        '<b class="pf-ctip__val">' + esc(r.value) + '</b></div>';
    });
    if (p.note) h += '<div class="pf-ctip__note">' + esc(p.note) + '</div>';
    return h;
  }

  // Plaatsing: naast de crosshair (rechts, anders links), verticaal bij de
  // aanwijzer. Bij touch boven de vinger, zodat de duim hem niet bedekt.
  function place(t, cx, cy, touch, box) {
    t.style.left = '0px'; t.style.top = '0px';
    const w = t.offsetWidth, h = t.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    let left, top;
    if (touch) {
      left = cx - w / 2;
      top = box.top - h - 10;
      if (top < EDGE) top = Math.max(EDGE, cy - h - 36);
    } else {
      left = cx + GAP;
      if (left + w > vw - EDGE) left = cx - GAP - w;
      top = cy - h / 2;
    }
    left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
    top = Math.max(EDGE, Math.min(top, vh - h - EDGE));
    t.style.left = Math.round(left) + 'px';
    t.style.top = Math.round(top) + 'px';
  }

  function show(p, cx, cy, touch, box, who) {
    const t = el();
    t.innerHTML = render(p);
    t.classList.add('is-open');
    place(t, cx, cy, touch, box);
    owner = who;
  }

  function hide(who) {
    if (who && owner !== who) return;
    if (tipEl) tipEl.classList.remove('is-open');
    const o = owner;
    owner = null;
    if (o && o._pfctClear) o._pfctClear();
  }

  // ── Eigen SVG ───────────────────────────────────────────────────────────────
  function toVb(svg, clientX, clientY) {
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox && svg.viewBox.baseVal;
    if (!vb || !vb.width || !r.width) return { x: clientX - r.left, y: clientY - r.top, sx: 1, sy: 1, r };
    const sx = vb.width / r.width, sy = vb.height / r.height;
    return { x: vb.x + (clientX - r.left) * sx, y: vb.y + (clientY - r.top) * sy, sx, sy, r, vb };
  }

  function nearest(points, x) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < points.length; i++) {
      const q = points[i];
      const d = q.w ? Math.max(0, Math.abs(q.x - x) - q.w / 2) : Math.abs(q.x - x);
      if (d < bd) { bd = d; best = i; }
    }
    return { i: best, d: bd };
  }

  function layer(svg) {
    let g = svg._pfctLayer;
    if (!g || g.parentNode !== svg) {
      g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'pf-ct-layer');
      g.setAttribute('pointer-events', 'none');
      svg.appendChild(g);
      svg._pfctLayer = g;
    }
    return g;
  }

  function drawCross(svg, cfg, p) {
    const g = layer(svg);
    const vb = svg.viewBox && svg.viewBox.baseVal;
    const H = vb && vb.height ? vb.height : svg.clientHeight;
    const y0 = cfg.y0 != null ? cfg.y0 : 0, y1 = cfg.y1 != null ? cfg.y1 : H;
    let s = '';
    const bw = p.w || cfg.slot;
    if (bw) {
      s += '<rect class="pf-ct-band" x="' + (p.x - bw / 2).toFixed(1) + '" y="' + y0 + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, y1 - y0) + '" rx="6"/>';
    } else {
      s += '<line class="pf-ct-line" x1="' + p.x.toFixed(1) + '" x2="' + p.x.toFixed(1) + '" y1="' + y0 + '" y2="' + y1 + '"/>';
    }
    (p.rows || []).forEach(r => {
      if (r && r.y != null && isFinite(r.y)) s += '<circle class="pf-ct-dot" cx="' + p.x.toFixed(1) + '" cy="' + r.y.toFixed(1) + '" r="4" style="fill:' + col(r.color) + '"/>';
    });
    g.innerHTML = s;
  }

  function attach(svg, cfg) {
    if (!svg) return;
    svg._pfct = cfg || { points: [] };
    // Native <title>-tooltips zouden dubbel verschijnen.
    if (cfg && !cfg.keepTitles && ((cfg.points && cfg.points.length) || cfg.lanes)) svg.querySelectorAll('title').forEach(t => t.remove());
    svg._pfctLayer = null;
    if (svg._pfctBound) return;
    svg._pfctBound = true;
    svg.classList.add('pf-ct-host');
    svg._pfctClear = () => { if (svg._pfctLayer && svg._pfctLayer.parentNode === svg) svg._pfctLayer.innerHTML = ''; };

    let down = false;
    // Meerdere banen met elk een eigen x-as (bijv. staven per week boven een
    // lijn per dag): kies de baan onder de aanwijzer.
    const pick = (c, vy) => {
      if (!c || !c.lanes) return c;
      let best = null, bd = Infinity;
      c.lanes.forEach(l => {
        const d = vy < l.y0 ? l.y0 - vy : vy > l.y1 ? vy - l.y1 : 0;
        if (d < bd) { bd = d; best = l; }
      });
      return best;
    };
    const update = (e, touch) => {
      const v = toVb(svg, e.clientX, e.clientY);
      const c = pick(svg._pfct, v.y);
      if (!c || !c.points || !c.points.length) { if (!touch) hide(svg); return; }
      const n = nearest(c.points, v.x);
      const max = c.maxDist != null ? c.maxDist : (c.slot ? c.slot / 2 + 2 : Infinity);
      if (n.i < 0 || n.d > max) { if (!touch) hide(svg); return; }
      const p = c.points[n.i];
      drawCross(svg, c, p);
      const cx = v.r.left + (p.x - (v.vb ? v.vb.x : 0)) / v.sx;
      show(p, cx, e.clientY, touch, v.r, svg);
    };
    svg.addEventListener('pointermove', e => {
      if (e.pointerType === 'mouse') update(e, false);
      else if (down) update(e, true);
    });
    svg.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      down = true;
      update(e, true);
    });
    const up = () => { down = false; };
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(svg); });
  }

  // Tik buiten de grafiek, scrollen of Escape sluit een vastgezette tooltip.
  document.addEventListener('pointerdown', e => {
    if (!owner) return;
    const host = owner.canvas || owner;
    if (host.contains && host.contains(e.target)) return;
    hide();
  }, true);
  window.addEventListener('scroll', () => { if (owner) hide(); }, { passive: true, capture: true });
  window.addEventListener('resize', () => { if (owner) hide(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && owner) hide(); });

  // ── Chart.js-adapter ───────────────────────────────────────────────────────
  function registerChartJs(Chart) {
    if (!Chart || Chart._pfct) return;
    Chart._pfct = true;
    const d = Chart.defaults;
    d.interaction.mode = 'index';
    d.interaction.intersect = false;
    d.plugins.tooltip.enabled = false;
    d.plugins.tooltip.external = function (ctx) {
      const { chart, tooltip } = ctx;
      if (chart.options.plugins && chart.options.plugins.pfCrosshair === false) return;
      if (!tooltip || tooltip.opacity === 0 || !tooltip.dataPoints || !tooltip.dataPoints.length) { hide(chart); return; }
      const rows = [];
      tooltip.dataPoints.forEach((dp, i) => {
        if (dp.raw == null || dp.formattedValue === '') return;
        const lc = tooltip.labelColors && tooltip.labelColors[i];
        const c = lc && typeof lc.borderColor === 'string' ? lc.borderColor : (lc && typeof lc.backgroundColor === 'string' ? lc.backgroundColor : null);
        rows.push({ label: dp.dataset.label || '', value: dp.formattedValue, color: c });
      });
      const r = chart.canvas.getBoundingClientRect();
      const cx = r.left + tooltip.caretX * (r.width / chart.width);
      const cy = r.top + tooltip.caretY * (r.height / chart.height);
      const touch = chart._pfctTouch;
      chart._pfctClear = () => { try { if (chart.canvas && chart.canvas.isConnected) { chart.setActiveElements([]); chart.tooltip.setActiveElements([], { x: 0, y: 0 }); chart.update('none'); } } catch (_) {} };
      show({ title: (tooltip.title || []).join(' '), rows }, cx, cy, touch, r, chart);
    };
    Chart.register({
      id: 'pfCrosshair',
      beforeEvent(chart, args) {
        const t = args.event && args.event.type;
        if (t === 'touchstart' || t === 'touchmove') chart._pfctTouch = true;
        else if (t === 'mousemove') chart._pfctTouch = false;
        if (t === 'mouseout') hide(chart);
      },
      afterDatasetsDraw(chart, args, opts) {
        if (chart.options.plugins && chart.options.plugins.pfCrosshair === false) return;
        const act = chart.tooltip && chart.tooltip.getActiveElements ? chart.tooltip.getActiveElements() : [];
        if (!act.length) return;
        const x = act[0].element.x, a = chart.chartArea, c = chart.ctx;
        c.save();
        c.strokeStyle = getComputedStyle(chart.canvas).getPropertyValue('--muted').trim() || 'rgba(0,0,0,.35)';
        c.globalAlpha = 0.6;
        c.lineWidth = 1;
        c.setLineDash([3, 3]);
        c.beginPath(); c.moveTo(Math.round(x) + 0.5, a.top); c.lineTo(Math.round(x) + 0.5, a.bottom); c.stroke();
        c.restore();
      },
    });
  }
  if (root.Chart) registerChartJs(root.Chart);
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => registerChartJs(root.Chart));

  // showAt: voor componenten met een eigen hover/crosshair (curves op de
  // detailpagina). vbX is de x van het punt in viewBox-coördinaten.
  function showAt(svg, vbX, clientY, p, touch) {
    if (!svg || !p) return;
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox && svg.viewBox.baseVal;
    const sx = vb && vb.width && r.width ? vb.width / r.width : 1;
    show(p, r.left + (vbX - (vb ? vb.x : 0)) / sx, clientY, !!touch, r, svg);
  }

  // html: dezelfde opmaak voor componenten die hun eigen tooltip-element
  // beheren (selectie-tooltip op de detailpagina).
  root.PFChartTip = { attach, showAt, hide, registerChartJs, html: render };
})(typeof window !== 'undefined' ? window : globalThis);
