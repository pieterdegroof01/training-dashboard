// "Reageer op coach" (gedeeld, SPA en activiteitpagina).
// Selecteer tekst op een pagina, dan verschijnt bij de selectie een zwevende
// knop. Een klik geeft de tekst als citaat door aan het Coach-gesprek: de SPA
// zet PFQuote.onQuote en opent het gesprek direct; elders (detailpagina) gaat
// het citaat via sessionStorage mee naar /coach.
// Werkt op iPhone: luistert naar selectionchange (niet alleen mouseup) en
// plaatst de knop onder de selectie, zodat hij niet onder het iOS-menu valt.
(function () {
  if (window.PFQuote) return;
  const KEY = 'pf-coach-quote';
  const MIN = 3, MAX = 1500;
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;

  const PFQuote = {
    onQuote: null,            // (quote) => void, door de SPA gezet
    source: null,             // () => string, standaardbron als data-quote-source ontbreekt
    take() {                  // citaat dat via een paginawissel binnenkwam
      try {
        const raw = sessionStorage.getItem(KEY);
        if (!raw) return null;
        sessionStorage.removeItem(KEY);
        const q = JSON.parse(raw);
        return q && typeof q.text === 'string' && q.text.trim() ? q : null;
      } catch (e) { return null; }
    },
  };
  window.PFQuote = PFQuote;

  let btn = null, current = null, hideTimer = null, pressedAt = 0;

  function ensureBtn() {
    if (btn) return btn;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pf-quote-btn';
    btn.setAttribute('aria-label', 'Reageer op coach met de geselecteerde tekst');
    btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Reageer op coach</span>';
    // Selectie laten staan bij indrukken (desktop) en een tap niet als
    // "selectie weg" laten tellen (iOS).
    const press = ev => { pressedAt = Date.now(); if (ev.type === 'mousedown') ev.preventDefault(); };
    btn.addEventListener('mousedown', press);
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('touchstart', press, { passive: true });
    btn.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); send(); });
    document.body.appendChild(btn);
    return btn;
  }

  function sourceFor(node) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    const tagged = el && el.closest('[data-quote-source]');
    if (tagged) return tagged.getAttribute('data-quote-source');
    if (/^\/activity\//.test(location.pathname)) return 'Activiteit';
    if (/^\/workout\//.test(location.pathname)) return 'Krachtsessie';
    try { if (typeof PFQuote.source === 'function') return PFQuote.source() || 'PeakForm'; } catch (e) {}
    return 'PeakForm';
  }

  function readSelection() {
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const anchor = range.commonAncestorContainer;
    const el = anchor.nodeType === 1 ? anchor : anchor.parentElement;
    if (!el || el.closest('input, textarea, [contenteditable="true"], .pf-quote-btn, [data-quote-off]')) return null;
    const text = sel.toString().replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
    if (text.length < MIN) return null;
    const rects = Array.from(range.getClientRects()).filter(r => r.width || r.height);
    const box = range.getBoundingClientRect();
    return { text: text.slice(0, MAX), source: sourceFor(anchor), first: rects[0] || box, last: rects[rects.length - 1] || box };
  }

  // Onderste rand waar de knop niet onder mag: boven een vaste tabbalk (telefoon).
  function safeBottom(vh) {
    const nav = document.querySelector('.bottom-nav');
    const r = nav && nav.offsetParent !== null ? nav.getBoundingClientRect() : null;
    return (r && r.height && r.top < vh ? r.top : vh) - 8;
  }

  function place(q) {
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    if (q.last.bottom < 0 || q.first.top > vh) { if (btn) btn.classList.remove('is-on'); return; }
    const b = ensureBtn();
    b.classList.add('is-on');
    const bw = b.offsetWidth, bh = b.offsetHeight, gap = 10, maxTop = safeBottom(vh) - bh;
    let top, left;
    if (coarse) {
      // Onder het einde van de selectie: het iOS-menu staat erboven.
      top = q.last.bottom + gap + 14;
      left = q.last.right - bw / 2;
      if (top > maxTop) top = q.first.top - bh - gap - 44;
    } else {
      top = q.first.top - bh - gap;
      left = q.first.left + Math.min(q.first.width, 240) / 2 - bw / 2;
      if (top < 8) top = q.last.bottom + gap;
    }
    b.style.top = Math.max(8, Math.min(top, maxTop)) + 'px';
    b.style.left = Math.max(8, Math.min(left, vw - bw - 8)) + 'px';
  }

  function hide() {
    current = null;
    if (btn) btn.classList.remove('is-on');
  }

  function update() {
    clearTimeout(hideTimer);
    const q = readSelection();
    if (q) { current = q; place(q); return; }
    // Een tap op de knop kan de selectie op iOS al wissen vóór de click.
    if (Date.now() - pressedAt < 600) return;
    hideTimer = setTimeout(hide, coarse ? 120 : 0);
  }

  function send() {
    const q = current;
    hide();
    if (!q) return;
    const quote = { text: q.text, source: q.source };
    try { window.getSelection().removeAllRanges(); } catch (e) {}
    if (typeof PFQuote.onQuote === 'function') { PFQuote.onQuote(quote); return; }
    try { sessionStorage.setItem(KEY, JSON.stringify(quote)); } catch (e) {}
    const m = location.pathname.match(/^\/activity\/(\d+)/);
    location.href = '/coach' + (m ? '?activiteit=' + m[1] : '');
  }

  let t = null;
  document.addEventListener('selectionchange', () => { clearTimeout(t); t = setTimeout(update, coarse ? 250 : 80); });
  document.addEventListener('mouseup', () => setTimeout(update, 0));
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') hide(); });
  window.addEventListener('scroll', () => { if (current) { const q = readSelection(); q ? (current = q, place(q)) : hide(); } }, { passive: true, capture: true });
  window.addEventListener('resize', () => { if (current) update(); });
})();
