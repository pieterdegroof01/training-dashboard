// Landingspagina: readiness-voorbeeld met beendagkeuze.
// Zonder JavaScript toont de pagina de statische stand "Gisteren" (78, goed).
// KRACHT_PUNTEN en de grenzen in oordeel() volgen readinessScore in engine.js;
// test/landing.test.js vergelijkt ze, zodat ze niet stil uiteenlopen.
(function () {
  var KRACHT_PUNTEN = { 1: 2, 2: 4, 3: 6, 4: 8 };   // dagen sinds laatste beensessie -> punten
  var KRACHT_MAX = 8;
  var OVERIG = 76;                                  // som van de zes vaste voorbeeldonderdelen

  function oordeel(totaal) {
    return totaal >= 80 ? 'uitgerust' : 'goed';
  }

  var knoppen = document.querySelectorAll('.segment button');
  var totaalEl = document.getElementById('score-totaal');
  var oordeelEl = document.getElementById('score-oordeel');
  var rij = document.querySelector('.part--kracht');
  if (!knoppen.length || !totaalEl || !oordeelEl || !rij) return;

  function kies(knop) {
    var punten = KRACHT_PUNTEN[knop.dataset.dagen];
    knoppen.forEach(function (k) { k.setAttribute('aria-pressed', String(k === knop)); });
    totaalEl.textContent = OVERIG + punten;
    oordeelEl.textContent = oordeel(OVERIG + punten);
    rij.style.setProperty('--deel', punten / KRACHT_MAX);
    rij.querySelector('.part-value').textContent = punten + '/' + KRACHT_MAX;
  }

  knoppen.forEach(function (knop) {
    knop.addEventListener('click', function () { kies(knop); });
  });
})();

(function () {
  // Logo-intro (BR1): headerlockup klimt eenmalig. pf-intro wordt in de head gezet en
  // pas na het aanmaken van de animaties verwijderd, zodat het statische logo niet eerst flitst.
  var root = document.documentElement;
  var mark = document.querySelector('.site-header .wordmark .pf-mark');
  var text = document.querySelector('.site-header .wordmark-text');
  if (mark && window.PFMark) window.PFMark.play(mark, { wordmark: text });
  root.classList.remove('pf-intro');
})();
