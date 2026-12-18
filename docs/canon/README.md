# Regelregister van de trainingscanon

Dit register is de enige normatieve bron voor trainingswetenschappelijke getallen
en beslisregels in engine.js en planner.js (besluit Pieter, 18 december 2026). De
leesbare Trainingstheorie (docs/PeakForm_Trainingstheorie.md) wordt per domein een
uitleglaag die naar regel-ID's verwijst en zelf geen getallen meer vaststelt. Een
domein dat nog op `gepland` staat valt tot zijn omzetting onder de oude canontekst.

## Bestanden

`assen.json` is de woordenlijst van het toepassingsgebied: vier assen (discipline,
niveau, urenbudget, doeltype) die bepalen welke regels gelden, en de modifier-
factoren (leeftijd, geslacht en cyclus, trainingsleeftijd, blessurehistorie,
energiebeschikbaarheid, slaap en stress, omgeving, meetmiddelen) die een parameter
binnen zijn band verschuiven. Waarden volgen de namen in engine.js. Een factor met
`null` heeft nog geen vastgestelde waardenlijst; die komt met de dekkingsmatrix.

`domeinen.json` is de domeinketen in volgorde van omzetting, met per domein prefix,
bestand en status (`gepland`, `in_omzetting`, `omgezet`). `bibliografie.json` bevat
de bronnen per sleutel. `regels/<PREFIX>.json` bevat de regels van één domein, in de
vorm `{ "domein": "TAP", "regels": [ ... ] }`.

## Velden van een regel

| Veld | Verplicht | Inhoud |
|---|---|---|
| `id` | altijd | `PREFIX-NN`, prefix = domein. Nooit hergebruikt: een regel die vervalt blijft staan met `status: "vervallen"`. |
| `status` | altijd | `actief` of `vervallen`. |
| `regel` | altijd | De regel in één zin. |
| `toepassing` | nee | Per as `"alle"` of een lijst waarden uit assen.json. Een ontbrekende as betekent alle waarden. |
| `parameters` | nee | Per naam `{ waarde, eenheid, band: [onder, boven], constante }`. De waarde ligt binnen de band; de band is wat de leerlaag bij sterkte standaard mag verschuiven. `constante` is de naam waaronder de generator de waarde exporteert. |
| `type` | altijd | `definitie` (modelconventie, geen bewijsclaim), `bewijs` (literatuur), `afleiding` (door ons berekend uit bewijs) of `keuze` (productbesluit). |
| `zekerheid` | bij bewijs en afleiding | GRADE: `hoog`, `matig`, `laag`, `zeer_laag`. |
| `directheid` | bij bewijs | `{ oordeel: hoog/matig/laag, toelichting }`: hoe goed het bewijs past op de hybride atleet (populatie, discipline, concurrent training). |
| `sterkte` | altijd | `hard` (engine dwingt af, leerlaag komt er niet onder), `standaard` (populatieprior binnen de band) of `advies` (geen engine-gedrag, wel een melding aan de atleet). |
| `atleetmelding` | bij advies | `{ niveau: info/waarschuwing, tekst }`. Mag ook bij standaard en hard; zo wordt een veiligheidsgrens met zwak bewijs een duidelijke waarschuwing zonder harde regel te zijn. |
| `bronnen` | bij bewijs, afleiding, definitie | Sleutels uit bibliografie.json. |
| `engine` | bij hard en standaard | `module.identifier`, bijvoorbeeld `engine.TAPER_LOAD_FACTOR`. Moet als declaratie bestaan in `<module>.js`, of gedestructureerd uit de gegenereerde module. |
| `tests` | bij hard en standaard | Pad vanaf de repo-root. De test moet het regel-ID noemen. |
| `voorrang` | nee | `[{ boven: "ID", reden }]`, nodig als twee regels met overlappend toepassingsgebied dezelfde parameter zetten. |
| `modifier` | nee | `{ factor, waarden, doel: "ID.parameter" }`. De regel zet dan die parameter voor die factorwaarden, binnen de band van het doel. Een modifier levert geen eigen constante. |
| `toelichting` | nee | Waarom, en wat er onzeker is. |
| `laatste_beoordeling` | altijd | `YYYY-MM-DD`. Ouder dan twaalf maanden geeft een waarschuwing. |
| `herbeoordeling` | nee | Wat een herbeoordeling uitlokt (nieuwe meta-analyse, afwijkende uitkomsten). |

Bronnen in bibliografie.json hebben `soort`, `titel`, `jaar` en een DOI, ISBN of URL.
De soorten `meta_analyse`, `systematische_review`, `position_stand`, `rct` en
`observationeel` vereisen een DOI. `praktijkbeschrijving` en `coachingpraktijk`
hebben dat niet nodig.

## Wanneer is een regel hard

Alleen bij voldoende bewijs: type `bewijs` met zekerheid hoog of matig en minstens
één meta-analyse, systematische review of position stand, of minstens twee losse
studies; of type `definitie`. Een regel die alleen op coachingpraktijk of een eigen
afleiding rust is nooit hard (besluit Pieter, optie b). Veiligheidsgrenzen krijgen
geen uitzondering: met zwak bewijs worden ze `standaard` of `advies`, met een
`atleetmelding` op niveau `waarschuwing` (besluit Pieter, 18 december 2026).

## Generator en controles

`npm run canon:gen` toetst het register en schrijft `canonConstants.generated.js`
in de repo-root. Dat bestand wordt meegecommit en nooit met de hand gewijzigd.
engine.js laadt het als `CANON`; een constante die verhuist wordt in engine.js
`const { TAPER_LOAD_FACTOR } = CANON;` in plaats van een getypt getal.
`npm run canon:check` toetst zonder te schrijven.

`npm test` draait test/canonregister.unit.test.js en faalt als:
een parameter voor een overlappend toepassingsgebied op twee plekken staat (zelfde
waarde: dubbel; andere waarde: conflict), tenzij voorrang is vastgelegd; een
constantenaam twee keer voorkomt; een waarde buiten de band ligt; een regel van type
bewijs, afleiding of definitie geen bron heeft of een bron niet bestaat; een harde
regel niet aan de bewijseis voldoet; een harde of standaardregel geen bestaande
engine-verwijzing of geen test heeft die het ID noemt; een adviesregel geen
atleetmelding heeft; een modifier buiten de band van zijn doel valt; of
`canonConstants.generated.js` afwijkt van wat de generator nu maakt.

Code verwijst naar een regel met de markering `canon:TAP-02` in commentaar. De test
zoekt die markering in alle .js-bestanden in de root, public/js en
activity-detail/src en faalt als het ID niet bestaat of vervallen is. Een kaal
`TAP-02` telt niet, omdat PROGRESS-ID's als HC-1 hetzelfde patroon hebben.

## Een domein omzetten

Zet het domein in domeinen.json op `in_omzetting`, maak `regels/<PREFIX>.json`,
voeg bronnen toe aan de bibliografie, verplaats de constanten uit engine.js naar
parameters met `constante`, draai `npm run canon:gen` en vervang de getypte
waarden in engine.js door de destructurering uit `CANON`. Elk verschil tussen
register en huidig engine-gedrag wordt een besluitlogregel in PROGRESS.md, geen
stille aanpassing. Daarna de uitlegsecties van de Trainingstheorie herschrijven met
verwijzingen naar de regel-ID's en het domein op `omgezet` zetten.
