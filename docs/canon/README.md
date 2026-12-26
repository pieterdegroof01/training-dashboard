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
binnen zijn band verschuiven. Waarden volgen de namen in engine.js. Een factor zonder
waardenlijst faalt de test. `as_definities` en `modifier_definities`
leggen vast wat een waarde betekent en wat de standaardwaarde van een factor is.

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
| `engine_volgt` | nee | PROGRESS-item (bijvoorbeeld `CAN09a`) dat de regel in de engine of planner uitvoert. Staat het veld er, dan volgt de code de regel nog niet of niet helemaal en mag `engine` ontbreken. Het item haalt het veld weg zodra de code klopt. Niet toegestaan bij `hard`. Let op: op een LOP- of FIE-regel zet dit veld de automatische weekrun stil (autoPlan.js, `runRulesReady`), dus zo'n regel gaat pas naar main als de planner hem volgt. |
| `tests` | bij hard en standaard | Pad vanaf de repo-root. De test moet het regel-ID noemen. |
| `voorrang` | nee | `[{ boven: "ID", reden }]`, nodig als twee regels met overlappend toepassingsgebied dezelfde parameter zetten. |
| `modifier` | nee | `{ factor, waarden, doel: "ID.parameter" }`. De regel zet dan die parameter voor die factorwaarden, binnen de band van het doel. Een modifier levert geen eigen constante. |
| `toelichting` | nee | Waarom, en wat er onzeker is. |
| `laatste_beoordeling` | altijd | `YYYY-MM-DD`. Ouder dan twaalf maanden geeft een waarschuwing. |
| `herbeoordeling` | nee | Wat een herbeoordeling uitlokt (nieuwe meta-analyse, afwijkende uitkomsten). |

Bronnen in bibliografie.json hebben `soort`, `titel`, `jaar` en een DOI, ISBN of URL.
De soorten `meta_analyse`, `systematische_review`, `position_stand`, `rct`,
`observationeel` en `narratieve_review` vereisen een DOI. `praktijkbeschrijving` en
`coachingpraktijk` hebben dat niet nodig. Een narratieve review telt niet als
synthese en niet als losse studie: hij kan een regel onderbouwen maar draagt nooit
een harde regel. Een bron met `doi_gecontroleerd: false` bestaat aantoonbaar
(titel, tijdschrift en jaar zijn nagelopen), maar de DOI zelf is nog niet op een
uitgevers- of PubMed-pagina gezien en moet bij de volgende beoordeling worden
bevestigd.

## Wanneer is een regel hard

Alleen bij voldoende bewijs: type `bewijs` met zekerheid hoog of matig en minstens
één meta-analyse, systematische review of position stand, of minstens twee losse
studies; of type `definitie`. Een regel die alleen op coachingpraktijk of een eigen
afleiding rust is nooit hard (besluit Pieter, optie b). Veiligheidsgrenzen krijgen
geen uitzondering: met zwak bewijs worden ze `standaard` of `advies`, met een
`atleetmelding` op niveau `waarschuwing` (besluit Pieter, 18 december 2026).

## Dekkingsmatrix

`dekkingsmatrix.json` vertaalt het ontwerpprincipe dat elk type hybride atleet een
onderbouwde aanpak krijgt. Een cel is een combinatie van discipline, niveau,
urenbudget en doeltype: 504 cellen. De prioriteit van een discipline (primair,
secundair, ondersteunend) is geen vijfde as maar volgt uit het doeltype en staat
onder `rollen`. `DEKKING.md` is de leesversie; de generator schrijft hem.

Per domein heeft elke cel minstens één vraag, of het domein staat voor die cel
onder `niet_van_toepassing` met een reden. Een vraag heeft de volgende velden.

| Veld | Inhoud |
|---|---|
| `id` | `V-PREFIX-NN`, prefix = domein. |
| `vraag` | De vraag in één zin. |
| `pico` | `{ p, i, c, o }`: populatie, ingreep, vergelijking, uitkomst. De zoekvraag voor het bewijswerk van het domein. |
| `toepassing` | Welke cellen de vraag raakt, in dezelfde vorm als bij een regel. |
| `onderscheid` | De assen waarop het antwoord naar verwachting verschilt. Een regel die de vraag vult hoort daar per waarde iets over te zeggen of uit te leggen waarom niet. |
| `regels` | De regel-ID's die de vraag beantwoorden. Leeg zolang het domein niet is omgezet. |
| `leeg` | Lijst terugvallen `{ toepassing?, soort, gedrag, canon_sectie?, engine? }` voor de cellen die geen regel dekt. `soort` is `canon` (oude canontekst plus engine), `engine` (de engine beslist zonder canonregel: stil standaardgedrag) of `geen` (de engine beslist niets). |

Een cel van een vraag moet door een regel uit `regels` gedekt zijn (het
toepassingsgebied van de regel bevat de cel) of door een terugval in `leeg`.
Daarmee is elke cel gevuld of expliciet leeg, en verdwijnt een terugval pas als
een regel zijn cellen overneemt.

`modifiers.vragen` bevat per factor de modifiervragen (`M-XXX-NN`) met `waarden`,
`domeinen`, `doel_vragen` (de vragen waarvan de factor het antwoord verschuift),
een eigen PICO en `regels` of `leeg`. Elke combinatie van factor en domein heeft
een modifiervraag of staat onder `modifiers.niet_van_toepassing` met een reden. De
modifiervraag is de enige plek waar staat welke vraag een factor raakt.

`ontbrekende_aswaarden` zijn atleetsituaties die geen eigen waarde op een as
hebben en stil op een andere cel terugvallen. `voorgestelde_factoren` zijn
kandidaten voor een negende en volgende modifierfactor. Beide zijn beslispunten.

`beslissingen.json` is de inventaris van wat engine.js en planner.js nu
beslissen (`B-PREFIX-NN`): de beslissing, de waarde nu, de engine-verwijzing, de
onderbouwing (`canon`, `literatuur_in_code`, `coachingpraktijk`, `afleiding`,
`eigen_keuze`, `geen`), de canonsectie, de assen en factoren waarop de code nu
vertakt, en de vragen die de beslissing moeten onderbouwen.

## Workoutbibliotheek

`workouts/<sport>.json` (`fiets.json` en `lopen.json`, sport `loop`) bevat de concrete formats per
sessietype, in de vorm `{ "sport": "fiets", "workouts": [ ... ] }`. Waar een regel
zegt wat voor sessie een week nodig heeft (PER-22: drempel, VO2max), zegt een
workout hoe die sessie eruitziet. Velden: `id` (`F-` fiets, `L-` lopen, uniek,
nooit hergebruikt), `status`, `sport`, `naam`, `familie` (formats die op elkaar
voortbouwen), `sessietype` (een sleutel die de planner uitgeeft; de lijst staat in
`WORKOUT_SPORTS` in canonRegister.js), `energiesysteem`, `niveau` 1 tot en met 10
binnen het energiesysteem, `fasen` en `profielen` (`alle` of een lijst; profielen
uit de as doeltype plus `geen`), `min_plafond` (het laagste dagplafond, als
zonenummer, waarop het format past), `omgeving` (`buiten`, `binnen`), `structuur`,
`schaal` (welke knop de planner mag draaien: `herhalingen` of `duur`, met min en
max of `null`), `uitleg`, `regels` (regel-ID's), `bronnen` (sleutels uit
bibliografie.json), `bewijs` (`bewijs`: vergelijkende studie op dit format;
`afleiding`: volgt uit een principe; `keuze`: coachingpraktijk) en
`laatste_beoordeling`.

`structuur.bouwer` kiest de vorm: `herstel` en `duur` (duur volgt uit de doel-TSS,
`werk.min_duur_min` als ondergrens), `interval` (`warmup`, `werk` met `duur_min`,
`zone`, `tss_zone` en optioneel `watt` (`maximaal` of een zone) en `tekst`,
`herstel`, `cooldown`, optioneel `slotsprint`) en `lange_tempo` (duurrit met een
`staart` van tempoblokken). TSS en duur worden niet opgeslagen maar door de planner
berekend (`planner.buildBlocksFromWorkout`), zodat er één rekenbron blijft.

De toetsing faalt als: een veld onbekend is of ontbreekt, een ID dubbel staat of
de verkeerde prefix heeft, een sessietype, energiesysteem, fase, profiel of
omgeving niet bestaat, het niveau buiten 1 tot en met 10 valt, `min_plafond` lager
is dan de hoogste werkzone, een bron of regel niet bestaat of vervallen is, `bewijs`
of `afleiding` geen bron heeft, of `bewijs` geen wetenschappelijke bron heeft.
test/workoutbibliotheek.unit.test.js bewaakt daarnaast dat de sessietypes gelijk
zijn aan de switchsleutels van de planner en dat elke fietsworkout dezelfde
blokken bouwt als `buildSessionBlocks`. De eerste set is die switch één op één.
test/loopbibliotheek.unit.test.js doet hetzelfde voor de WB1-loopformats tegen
`buildRunSessionBlocks`; loopblokken bouwt `planner.buildRunBlocksFromWorkout`.

Sinds WB2 kiest `planner.selectWorkout` in `solveWeek` per fietssessie het format:
filter op sessietype, fase en profiel, omgeving (standaard `buiten`), dan de familie
van het blok (afgeleid uit wat binnen een blok vastligt), dan `min_plafond` tegen
het dagplafond en de kortste formatduur tegen het slot; daarbinnen het niveau op of
net onder het doelniveau (startniveau uit het engine-niveau van de week,
`START_WORKOUT_LEVEL`) en de kleinste afwijking van de doel-TSS. Past niets, dan
bouwt de switch de sessie en krijgt `diagnostics` een `library_no_fit` met reden.
De gekozen workout staat op de sessie als `workout: {id, naam, familie, niveau}`.

Sinds WB3 heeft elk hard sessietype meerdere formats op oplopend niveau. Een
format met vast aantal herhalingen heeft `schaal.max` gelijk aan het aantal in de
naam; vanaf drie herhalingen is `schaal.min` één lager, bij twee staat het vast.
Die formats staan in base, build en piek. De WB1-formats met vrije schaal
(`max: null`, herhalingen uit de doel-TSS) staan sindsdien alleen in taper en
raceweek, waar het volume omlaag gaat en de intensiteit blijft. Niveauregel
(keuze): binnen een familie stijgt het niveau met de tijd in de doelzone en de
herhaalduur, en twee vaste formats in één familie delen geen niveau. Omdat een
vast format de doel-TSS niet volgt, kiest `selectWorkout` het hoogste niveau op of
onder het doelniveau waarvan de TSS binnen doel-TSS + `WORKOUT_TSS_TOLERANCE`
(10%) blijft; past niets, dan bouwt de switch de sessie met `library_no_fit`
reden `doel-TSS`. Buitenalternatieven voor binnenformats: over-unders lang 2/6
naast de korte wissels, 40/20 naast 30/15.

## Krachtbibliotheek

`workouts/kracht.json` (sport `kracht`) heeft een eigen vorm, want kracht kent geen
zones of duur. `oefeningen` bevat per oefening `id` (`K-`), `status`, `naam`
(Nederlands), `titel` (de Engelse naam, waaraan `engine.computeLegLoad` de
oefeningsklasse herkent), `beweging` (`knie`, `heup`, `duwen`, `trekken`, `romp`),
`spier` (sleutel van Hevy), `materiaal`, `vanaf_niveau` en `uitvoering`.
`trainingen` bevat per `split` (`full`, `upper`, `lower`) de plekken op voorrang, met
`rol` (`hoofd` of `bij`) en per materiaal de oefeningen op voorkeur; de eerste die bij
het krachtniveau past, telt. `wissel` bevat per beweging de keuze voor de zesde
oefening van 60 minuten (KRA-24).

Sets, herhalingen, RPE en aantallen staan er bewust niet in: `strengthLibrary.js`
haalt ze uit de KRA- en INT-regels. De toetsing faalt bij een onbekend veld, een
oefening die niet bij de beweging of het materiaal past, en een plek zonder oefening
voor een beginner. test/krachtbibliotheek.unit.test.js toetst elke combinatie van
doel, materiaal, niveau, aantal en minuten tegen de regels.

## Generator en controles

`npm run canon:gen` toetst het register en de matrix en schrijft
`canonConstants.generated.js` in de repo-root en `docs/canon/DEKKING.md`. Beide
worden meegecommit en nooit met de hand gewijzigd.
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

`test/canondekking.unit.test.js` faalt als: een cel voor een domein geen vraag heeft
en niet op niet van toepassing staat, of allebei; een vraag voor een cel niet
gevuld en niet expliciet leeg is; een vraag geen volledige PICO heeft; een
terugval geen gedrag heeft of naar een canonsectie of engine-naam wijst die niet
bestaat; een beslissing geen vraag heeft of naar verdwenen code wijst; een vraag
geen beslissing heeft terwijl de terugval zegt dat de engine wel beslist; een
modifierfactor geen waardenlijst heeft; een combinatie van factor en domein geen
modifiervraag en geen reden heeft; een actieve regel bij geen enkele vraag staat;
of `DEKKING.md` afwijkt van wat de generator nu maakt.

Code verwijst naar een regel met de markering `canon:TAP-02` in commentaar. De test
zoekt die markering in alle .js-bestanden in de root, public/js en
activity-detail/src en faalt als het ID niet bestaat of vervallen is. Een kaal
`TAP-02` telt niet, omdat PROGRESS-ID's als HC-1 hetzelfde patroon hebben.

## Een domein omzetten

Zet het domein in domeinen.json op `in_omzetting`, maak `regels/<PREFIX>.json`
met de vragen van het domein uit de dekkingsmatrix als zoekvragen,
voeg bronnen toe aan de bibliografie, verplaats de constanten uit engine.js naar
parameters met `constante`, draai `npm run canon:gen` en vervang de getypte
waarden in engine.js door de destructurering uit `CANON`. Elk verschil tussen
register en huidig engine-gedrag wordt een besluitlogregel in PROGRESS.md, geen
stille aanpassing. Zet elk regel-ID bij zijn vraag in dekkingsmatrix.json onder
`regels`, verwijder de terugvallen die daarmee vervallen en werk beslissingen.json
bij. Daarna de uitlegsecties van de Trainingstheorie herschrijven met
verwijzingen naar de regel-ID's en het domein op `omgezet` zetten.
