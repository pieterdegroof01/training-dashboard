/* ═══ PeakForm tooltip-helper ═══
   Eén gedeelde tooltip voor de hoofd-app en de activity-detail-subapp.
   Opmaak: .pf-tip in components.css. Teksten: PF_GLOSSARY (glossary.js).

   Gebruik in markup:
     data-term="ctl"                 rijke uitleg uit de woordenlijst
       data-term-value="64"          optioneel: jouw waarde, uit engine.js
       data-term-note="productief"   optioneel: oordeel over die waarde, uit engine.js
     data-tip="Wissel thema"         kort label van één regel (iconknoppen, chips)

   Gedrag: hover opent na 500 ms (direct als er net een open was), toetsenbordfocus
   opent meteen, klik of tik zet een rijke uitleg vast (op touch de enige manier),
   Escape en klik buiten sluiten. Plaatst zich boven of onder, binnen het scherm. */
(function (root) {
  if (typeof document === 'undefined' || root.PFTip) return;

  const OPEN_DELAY = 500;
  const SKIP_WINDOW = 300;
  const CLOSE_DELAY = 120;
  const GAP = 8;
  const EDGE = 8;

  let tipEl = null, current = null, pinned = false;
  let openTimer = 0, closeTimer = 0, lastClosed = 0, uid = 0;

  function el() {
    if (tipEl) return tipEl;
    tipEl = document.createElement('div');
    tipEl.className = 'pf-tip';
    tipEl.id = 'pf-tip';
    tipEl.setAttribute('role', 'tooltip');
    tipEl.addEventListener('pointerenter', () => clearTimeout(closeTimer));
    tipEl.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !pinned) scheduleClose(); });
    document.body.appendChild(tipEl);
    return tipEl;
  }

  function triggerOf(node) {
    return node && node.closest ? node.closest('[data-term],[data-tip]') : null;
  }

  function fill(t, trigger) {
    t.textContent = '';
    const key = trigger.dataset.term;
    const entry = key && root.PF_GLOSSARY ? root.PF_GLOSSARY[key] : null;
    if (!entry) {
      const text = trigger.dataset.tip;
      if (!text) return false;
      t.classList.remove('pf-tip--rich');
      t.textContent = text;
      return true;
    }
    t.classList.add('pf-tip--rich');
    const add = (parent, tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      parent.appendChild(n);
      return n;
    };
    const head = add(t, 'div', 'pf-tip__head');
    add(head, 'span', 'pf-tip__term', entry.term);
    if (entry.name) add(head, 'span', 'pf-tip__name', entry.name);
    const v = trigger.dataset.termValue, note = trigger.dataset.termNote;
    if (v || note) {
      const row = add(t, 'div', 'pf-tip__value');
      add(row, 'span', 'pf-tip__value-lbl', 'Jouw waarde');
      if (v) add(row, 'b', '', v);
      if (note) add(row, 'span', '', note);
    }
    add(t, 'p', 'pf-tip__body', entry.body);
    add(t, 'div', 'pf-tip__src', entry.canon ? 'Bron: Trainingstheorie, ' + entry.canon : 'Bron: berekening PeakForm');
    return true;
  }

  function place(t, trigger) {
    const r = trigger.getBoundingClientRect();
    t.style.left = '0px'; t.style.top = '0px';
    const w = t.offsetWidth, h = t.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const above = r.top - GAP - h >= EDGE || r.bottom + GAP + h > vh - EDGE && r.top > vh - r.bottom;
    const top = above ? r.top - GAP - h : r.bottom + GAP;
    const center = r.left + r.width / 2;
    const left = Math.max(EDGE, Math.min(center - w / 2, vw - w - EDGE));
    t.style.left = Math.round(left) + 'px';
    t.style.top = Math.round(Math.max(EDGE, top)) + 'px';
    t.dataset.side = above ? 'top' : 'bottom';
    let arrow = t.querySelector('.pf-tip__arrow');
    if (!arrow) { arrow = document.createElement('span'); arrow.className = 'pf-tip__arrow'; arrow.setAttribute('aria-hidden', 'true'); t.appendChild(arrow); }
    arrow.style.left = Math.round(Math.max(14, Math.min(center - left, w - 14))) + 'px';
  }

  function open(trigger, asPinned) {
    clearTimeout(openTimer); clearTimeout(closeTimer);
    const t = el();
    if (current && current !== trigger) unlink(current);
    if (!fill(t, trigger)) return;
    current = trigger;
    pinned = !!asPinned;
    if (!trigger.id) trigger.id = 'pf-tip-src-' + (++uid);
    const desc = (trigger.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
    if (!desc.includes('pf-tip')) trigger.setAttribute('aria-describedby', desc.concat('pf-tip').join(' '));
    if (trigger.dataset.term) trigger.setAttribute('aria-expanded', 'true');
    t.classList.add('is-open');
    place(t, trigger);
  }

  function unlink(trigger) {
    const desc = (trigger.getAttribute('aria-describedby') || '').split(' ').filter(d => d && d !== 'pf-tip');
    if (desc.length) trigger.setAttribute('aria-describedby', desc.join(' '));
    else trigger.removeAttribute('aria-describedby');
    if (trigger.dataset.term) trigger.setAttribute('aria-expanded', 'false');
  }

  function close() {
    clearTimeout(openTimer); clearTimeout(closeTimer);
    if (!current) return;
    unlink(current);
    if (tipEl) tipEl.classList.remove('is-open');
    current = null; pinned = false;
    lastClosed = Date.now();
  }

  function scheduleClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(close, CLOSE_DELAY);
  }

  // Hover (alleen muis; touch gaat via klik)
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const trg = triggerOf(e.target);
    if (!trg) return;
    if (trg === current) { clearTimeout(closeTimer); return; }
    if (pinned) return;
    clearTimeout(openTimer);
    const instant = current || Date.now() - lastClosed < SKIP_WINDOW;
    if (instant) open(trg, false);
    else openTimer = setTimeout(() => open(trg, false), OPEN_DELAY);
  });
  document.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse') return;
    const trg = triggerOf(e.target);
    if (!trg || trg.contains(e.relatedTarget)) return;
    clearTimeout(openTimer);
    if (trg === current && !pinned) scheduleClose();
  });

  // Toetsenbord
  document.addEventListener('focusin', e => {
    const trg = triggerOf(e.target);
    if (!trg || pinned) return;
    let visible = true;
    try { visible = trg.matches(':focus-visible'); } catch (_) {}
    if (visible) open(trg, false);
  });
  document.addEventListener('focusout', e => {
    const trg = triggerOf(e.target);
    if (trg && trg === current && !pinned) close();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && current) { const c = current; close(); if (c.focus) c.focus({ preventScroll: true }); }
  });

  // Klik / tik: rijke uitleg vastzetten of loslaten; elders klikken sluit
  document.addEventListener('click', e => {
    const trg = triggerOf(e.target);
    if (tipEl && tipEl.contains(e.target)) return;
    if (trg && trg.dataset.term) {
      if (trg.tagName === 'A' || trg.tagName === 'LABEL') e.preventDefault();
      if (current === trg && pinned) close();
      else open(trg, true);
      return;
    }
    if (current) close();
  });

  // Scrollen (ook door focus op een element buiten beeld): meebewegen, sluiten
  // zodra het label uit beeld is.
  let raf = 0;
  const follow = () => {
    raf = 0;
    if (!current) return;
    const r = current.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight || !current.isConnected) close();
    else place(tipEl, current);
  };
  const onMove = () => { if (current && !raf) raf = requestAnimationFrame(follow); };
  window.addEventListener('scroll', onMove, { passive: true, capture: true });
  window.addEventListener('resize', onMove);

  root.PFTip = {
    open, close,
    // Markup-helper voor templates: een label dat zelf de trigger is.
    // value/note komen van de aanroeper, uit engine.js.
    term(key, label, value, note) {
      const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const g = root.PF_GLOSSARY && root.PF_GLOSSARY[key];
      const text = label != null ? label : (g ? g.term : key);
      return '<button type="button" class="pf-term" data-term="' + esc(key) + '" aria-expanded="false"'
        + (value != null && value !== '' ? ' data-term-value="' + esc(value) + '"' : '')
        + (note ? ' data-term-note="' + esc(note) + '"' : '')
        + '>' + esc(text) + '</button>';
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
