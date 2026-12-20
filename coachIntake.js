'use strict';
// Profielvraag (P5, voorstel coachprofiel). Puur, geen I/O.
//
// De coach ziet welke profielknopen nog leeg zijn en vraagt er in een gesprek
// terloops één keer naar, geen vragenlijst. Regels:
//   - hoogstens één profielvraag per gesprek;
//   - per knoop één keer ooit: is de vraag gesteld, dan komt die knoop nooit
//     meer aan bod, ook niet als de atleet hem overslaat;
//   - een knoop telt als leeg zolang er geen geheugenregel (gesprek of zelf
//     toegevoegd) in staat; voor Lichaam ook alleen als lengte ontbreekt,
//     want leeftijd, gewicht en drempels komen al uit de site.
// De server biedt per beurt hoogstens één knoop aan (nextIntake). Stelt het
// model de vraag, dan zet het [profielvraag:<knoop>] aan het eind; de server
// haalt die markering weg (takeMarker) en bewaart de knoop op het
// coachbericht (coach_messages.profile_question). Stelt het model de vraag
// niet, dan wordt niets bewaard en kan het een volgende beurt alsnog.

// Volgorde = prioriteit: wat het advies het meest verandert eerst.
const INTAKE = Object.freeze([
  { node: 'blessure', ask: 'of hij blessures of terugkerende klachten heeft of had (bijvoorbeeld knie, rug, achillespees), en wat hij daarbij beter wel of niet doet' },
  { node: 'achtergrond', ask: 'hoe lang hij al traint en welke sporten hij eerder deed, en eventueel met welk materiaal hij rijdt' },
  { node: 'lichaam', ask: 'hoe lang hij is (lengte in cm)' },
  { node: 'beschikbaarheid', ask: 'wat zijn trainingstijd bepaalt buiten de ingevulde uren: werk, gezin, reizen of vaste verplichtingen' },
  { node: 'voorkeur', ask: 'welke trainingen hij graag doet en welke hij liever vermijdt' },
]);

const NODE_KEYS = Object.freeze(INTAKE.map(i => i.node));
const MARKER_RE = /\[\s*profielvraag\s*:\s*([a-z]+)\s*\]/gi;

// Lege knopen in prioriteitsvolgorde, uit coachProfile.buildProfile.
function emptyNodes(profile) {
  const byKey = Object.fromEntries((profile?.nodes || []).map(n => [n.key, n.lines || []]));
  return NODE_KEYS.filter(key => {
    const lines = byKey[key] || [];
    if (lines.some(l => l.origin === 'geheugen')) return false;
    if (key === 'lichaam' && lines.some(l => l.sourceKey === 'settings.height')) return false;
    return true;
  });
}

// De knoop die de coach deze beurt mag vragen, of null.
// askedNodes: knopen waarnaar ooit gevraagd is (alle gesprekken).
// conversationAsked: in dit gesprek is al een profielvraag gesteld.
function nextIntake(profile, { askedNodes = [], conversationAsked = false } = {}) {
  if (conversationAsked) return null;
  const asked = new Set(askedNodes || []);
  const node = emptyNodes(profile).find(k => !asked.has(k));
  return node ? INTAKE.find(i => i.node === node) : null;
}

// Blok voor de systeemprompt. Leeg zonder aangeboden knoop.
function intakeForPrompt(item) {
  if (!item) return '';
  return `PROFIELVRAAG (hoogstens één, alleen als het uitkomt)
In zijn profiel ontbreekt nog ${item.ask}. Laat het gesprek er ruimte voor, vraag er dan aan het eind van je antwoord terloops naar in één korte zin, liefst aansluitend bij waar het gesprek over gaat, en zeg in een paar woorden waarom het je advies helpt. Vraag naar niets anders dat ontbreekt en maak er geen lijstje van. Past het nu niet, bijvoorbeeld omdat hij een klacht, haast of een concrete vraag heeft die je antwoord al vult, of omdat hij net iets moet beslissen, vraag dan niets: het kan een volgende keer. Stel je de vraag wel, zet dan als allerlaatste regel precies [profielvraag:${item.node}]. Die markering ziet hij niet. Gaat hij er niet op in of wil hij het niet zeggen, laat het dan rusten en kom er niet op terug.`;
}

// Haalt elke markering uit de tekst. node = de aangeboden knoop als het model
// die markeerde, anders null (een andere knoop telt niet).
function takeMarker(text, offeredNode) {
  const raw = String(text || '');
  let node = null;
  for (const m of raw.matchAll(MARKER_RE)) {
    if (offeredNode && m[1].toLowerCase() === offeredNode) node = offeredNode;
  }
  const clean = raw.replace(MARKER_RE, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: clean, node };
}

module.exports = { INTAKE, NODE_KEYS, emptyNodes, nextIntake, intakeForPrompt, takeMarker };
