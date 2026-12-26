# PeakForm — Trainingstheorie

*De wetenschappelijke basis achter de berekeningen en wat ze betekenen voor je training*

---

## Het Fitness-Vermoeidheidsmodel

Alles in PeakForm is gebouwd op één centraal idee: training heeft twee gelijktijdige effecten op je lichaam. Het maakt je fitter, en het maakt je moe. Fitness bouwt langzaam op en verdwijnt langzaam. Vermoeidheid accumuleert snel en verdwijnt ook snel. Je prestatiepotentiaal op een gegeven dag is het verschil tussen die twee.

Dit idee is formeel beschreven door Eric Banister in 1975 in zijn "systems model of training for athletic performance". Banister gebruikte twee exponentiële vervalcurves met tegengestelde tekens: een positief fitheidseffect met een lange tijdconstante, en een negatief vermoeidheidseffect met een korte tijdconstante. Prestatie was gelijk aan fitness minus een gewogen vermoeidheid. Dit model is sindsdien meerdere keren empirisch gevalideerd, onder andere door Thierry Busso in de jaren negentig die het model verder verfijnde met variabele parameters.

De versie die in PeakForm wordt gebruikt is de vereenvoudiging van Andy Coggan, bekend als de Performance Management Chart. Coggan verwijderde de weegfactoren van het Banister-model en verving de integraalberekeningen door exponentieel gewogen voortschrijdende gemiddelden. Dit maakt het model minder exact maar veel praktischer te berekenen en te interpreteren. De drie resulterende metrics zijn ATL, CTL en TSB.

**ATL (Acute Training Load)** is het gewogen gemiddelde van je trainingsbelasting over de afgelopen 7 dagen. Het reageert snel op wat je recent hebt gedaan en representeert vermoeidheid. Een hoge ATL betekent dat je veel hebt getraind in de afgelopen week.

**CTL (Chronic Training Load)** is het gewogen gemiddelde over de afgelopen 42 dagen. Het verandert langzaam en representeert fitness. Een CTL van 70 betekent dat je gemiddeld 70 TSS per dag hebt getraind over de afgelopen zes weken. Hoe hoger je CTL, hoe meer trainingsbelasting je structureel aankan.

**TSB (Training Stress Balance)** is het verschil: CTL minus ATL. Een positieve TSB betekent dat je uitgeruster bent dan je fitheid rechtvaardigt, wat gunstig is op een racedag. Een negatieve TSB betekent dat vermoeidheid je fitheidsniveau overschrijdt, wat gebruikelijk is tijdens een zware trainingsperiode.

Een belangrijk voorbehoud: TSB overschrijdt in dit model nooit zijn startwaarde, wat een bekende wiskundige beperking is ten opzichte van het volledige Banister-model. De PMC is een proxy, geen perfecte voorspeller. Coggan erkent zelf dat de tijdconstanten van 7 en 42 dagen "nominale waarden gebaseerd op wetenschappelijke literatuur" zijn, niet individueel gevalideerde parameters. Gebruik ATL/CTL/TSB als trendvariabelen, niet als absolute drempelwaarden.

---

## Training Stress Score en FTP

TSS is de valuta van het systeem. Andrew Coggan en Hunter Allen definieerden Training Stress Score als de genormaliseerde macht gedeeld door FTP, in het kwadraat, vermenigvuldigd met de duur in uren en 100. Een uur rijden precies op je FTP geeft een TSS van 100. Een lichtere rit van twee uur geeft minder; een korte harde intervaltraining kan meer dan 100 geven.

FTP, het Functioneel Drempelvermogen, is het gemiddeld vermogen dat je theoretisch 60 minuten vol kunt houden. In de praktijk wordt het meestal bepaald als 95% van je gemiddeld vermogen over een 20-minutentest, of via andere protocollen. FTP is het ankerpunt van het systeem: alle zonegrenzen, alle TSS-berekeningen en alle trainingsintensiteiten zijn ervan afgeleid. Als je FTP verkeerd is, is alles wat ervan afhangt ook verkeerd.

PeakForm leidt de FTP af uit het beste gemeten vermogen over 20 minuten van de laatste 60 dagen, maal 0,95 (FIE-04). Dat werkt goed als je regelmatig voluit rijdt; na een periode met alleen rustige ritten valt de waarde te laag uit, en na een pauze te hoog tot de oude ritten uit het venster lopen (zie FIE-11). Vermogen dat Strava uit snelheid schat telt nooit mee. Zonder FTP plant de app op gevoel en in minuten (FIE-03), zie "Beginnen met fietsen".

---

## Trainingszones

De vijf zones in PeakForm zijn gebaseerd op Coggan's vermogenszones, vereenvoudigd van zijn originele zeven naar vijf voor praktisch gebruik.

Zone 1 (Actief herstel, 0-55% FTP) is zo licht dat het nauwelijks trainingseffect geeft. Gebruikt na zware trainingen of op hersteldays. Verhoogt doorbloeding zonder extra vermoeidheid te veroorzaken.

Zone 2 (Uithoudingsvermogen, 56-75% FTP) is het fundament van duursporten. Training in zone 2 verbetert de mitochondriale dichtheid, het vermogen van je spieren om vetten te oxideren, en de capillarisatie van spierweefsel. De aanpassingen gaan langzaam maar zijn duurzaam. Zone 2 is de reden waarom professionele wielrenners 70-80% van hun totale trainingstijd op lage intensiteit rijden.

Zone 3 (Tempo/Sweetspot, 76-90% FTP) is het gebied dat in de volksmond "sweetspot" wordt genoemd. Training hier geeft per tijdseenheid meer trainingseffect dan zone 2, maar kost ook meer hersteltijd. Sweetspot is bijzonder effectief voor tijdcrunched atleten: je kunt er significante fitnesswinst mee boeken in beperkte trainingstijd. Het nadeel is dat langdurig sweetspot-werk zonder voldoende recovery leidt tot chronische vermoeidheid die moeilijk te detecteren is.

Zone 4 (Drempel, 91-105% FTP) is de zone waar je FTP mee verbetert. Drempelintervals van 10-30 minuten verhogen de lactaatdrempel en vergroten je vermogen om aanhoudend hoog vermogen te produceren. Dit is de meest relevante zone voor een 40km tijdrit, waarbij je feitelijk een uur lang zo dicht mogelijk bij zone 4 rijdt.

Zone 5 (VO2max, 106-120% FTP) traint je maximale zuurstofopname. Kortere intervallen van 3-8 minuten op deze intensiteit verhogen je aerobe capaciteitslimiet. Het effect hiervan lekt naar beneden door in de gehele vermogenscurve: een hogere VO2max geeft ook meer ruimte voor verbetering van FTP en sweetspot-vermogen.

## Hartslagzones op LTHR voor het fietsen

Zonder gemeten vermogen is hartslag het enige interne intensiteitssignaal van een rit. PeakForm verankert de fietshartslagzones dan op de lactaatdrempel-hartslag (LTHR) en niet op HRmax, omdat HRmax per persoon sterk varieert en geen vaste relatie heeft met de drempel; twee renners met dezelfde HRmax kunnen hun drempel tien slagen uit elkaar hebben. LTHR meet je op de fiets met een solo tijdrit van 30 minuten, waarbij het gemiddelde over de laatste 20 minuten je LTHR is. Fiets-LTHR ligt doorgaans enkele slagen lager dan hardloop-LTHR, dus de twee zijn niet uitwisselbaar.

De zonegrenzen volgen Friel voor het fietsen: zone 1 onder 81% LTHR, zone 2 van 81 tot 89%, zone 3 van 90 tot 93%, zone 4 van 94 tot 99% en zone 5 vanaf 100% LTHR (Friel splitst zone 5 verder in 5a, 5b en 5c, die PeakForm samenvoegt omdat hartslag boven de drempel te traag reageert om die banden betrouwbaar te scheiden). Voor hardlopen gebruikt PeakForm Friels loopgrenzen (85, 90, 95 en 100% LTHR), zie "Hardlopen: het intensiteitsanker".

Twee beperkingen bepalen hoe de app hartslagzones gebruikt. Hartslag loopt één tot twee minuten achter op de belasting, dus bij intervallen korter dan een paar minuten valt het werk gedeeltelijk in een lagere zone en de herstelperiode gedeeltelijk in een hogere; de verdeling is dan een onderschatting van de werkelijke polarisatie. En zonder ingestelde LTHR toont PeakForm geen fietshartslagzones: een geschatte LTHR uit gemiddelde ritthartslagen is te onnauwkeurig om zonegrenzen op te baseren.

Op de fiets toont PeakForm geen splits per vaste afstand: een stuk van 5 km zegt vooral iets over wind, helling en groep, niet over de inspanning. Alleen herkende werkblokken komen in de tabel; bij hardlopen blijven kilometersplits zinvol. Intervaldetectie volgt dezelfde logica. Met gemeten vermogen hangt de ondergrens af van de blokduur, omdat een korte inspanning pas werk is als hij ver boven de drempel ligt: 90% FTP is over tien minuten sweetspot, maar over twintig seconden een viaduct of een kopbeurt. Een blok van drie minuten of langer telt vanaf gemiddeld 88% FTP (de onderkant van sweetspot), een blok van 30 seconden vanaf 121% FTP (de ondergrens en de kortste duur van Coggans anaerobe zone) en een sprint vanaf 150% FTP bij 10 seconden en 200% FTP bij 5 seconden; daartussen loopt de grens vloeiend, dus ongeveer 108% bij een minuut. Korter dan vijf seconden telt niet. De twee sprintgrenzen en het vloeiende verloop zijn een keuze van PeakForm: Coggan geeft voor neuromusculaire inspanningen geen percentage. De sessieclassificatie houdt haar eigen vaste grens van 88% FTP. Staat er een geplande sessie met lagere wattgrenzen (tempo of sweetspot), dan zakt de grens voor lange blokken naar 95% van de laagste geplande werkondergrens, zodat de blokken die je moest rijden ook in de tabel staan. Zonder vermogen telt een blok als werk boven 90% LTHR, de ondergrens van fietszone 3, en alleen als het minstens twee minuten duurt, omdat kortere blokken door de hartslagvertraging niet te onderscheiden zijn van ruis.

## Drempelsuggesties uit trainingsdata

PeakForm stelt een hogere drempel voor wanneer je trainingsdata laten zien dat je huidige drempel achterloopt, naar de methode van TrainingPeaks. Voor de lactaatdrempel-hartslag is dat de hoogste van twee waarden: de beste aaneengesloten 60 minuten hartslag, of 95 procent van de beste aaneengesloten 20 minuten. Voor het drempeltempo is het de beste aaneengesloten 45 minuten hellinggecorrigeerde snelheid (Minetti, zie "Hardloopbelasting: rTSS, NGP en decoupling"). De suggestie werkt alleen omhoog en vervangt nooit zelf een waarde: je neemt hem over of je negeert hem, en een genegeerde suggestie komt pas terug bij een betere waarde.

De referentie blijft de veldtest van Friel: een solo tijdrit van 30 minuten, waarbij het gemiddelde over de laatste 20 minuten je LTHR is en het gemiddelde tempo over de volle 30 minuten je drempeltempo. De factor 0,95 op de 20-minutenhartslag is van de vermogensregel overgenomen en niet afzonderlijk gevalideerd; hartslag schaalt niet zoals vermogen, waardoor die route de drempel eerder onder- dan overschat. Een piektempo over 45 minuten ligt iets boven het echte uurtempo maar onder het tempo van een tijdrit van 30 minuten, en valt daarmee binnen de bandbreedte van de test.

Trainingsdata zijn geen test, en daarom telt een inspanning alleen onder voorwaarden. Hitte, cafeïne en een optische sensor die op de cadans vastklikt kunnen de hartslag optillen zonder dat de drempel veranderd is. Een fietsvenster telt daarom alleen als het met gemeten vermogen op minstens 90 procent van FTP gereden is; een loopvenster alleen als het minstens 95 procent van de drempelsnelheid haalt of uit een wedstrijd komt. Zonder bestaand drempeltempo telt voor het tempo alleen een wedstrijd of een venster met een gemiddelde hartslag van minstens 95 procent van de loop-LTHR. Hartslagreeksen worden opgeschoond van onmogelijke waarden en van sprongen van meer dan 20 slagen binnen twee seconden, en een venster moet voor minstens 95 procent gedekt zijn zonder gat van meer dan 30 seconden. Voor het drempeltempo tellen alleen lopen met GPS op weg of baan, met hooguit een minuut pauze en hooguit 15 meter stijging per kilometer, omdat de hellingcorrectie op technisch of steil terrein onbetrouwbaar wordt. Het venster is 60 dagen, gelijk aan de rolling FTP.

Fiets- en loop-LTHR worden apart voorgesteld en apart opgeslagen, omdat ze niet uitwisselbaar zijn (zie "Hartslagzones op LTHR voor het fietsen"). Een gemiddelde ritthartslag is nooit een bron voor de LTHR.

## Efficiency factor als trend

De efficiency factor (EF) is genormaliseerd vermogen gedeeld door gemiddelde hartslag. Eén EF-waarde zegt weinig, omdat hij afhangt van intensiteit, temperatuur, hydratatie en vermoeidheid. Als trend binnen dezelfde atleet is hij wel bruikbaar: een stijgende EF bij vergelijkbare ritten wijst op een betere aerobe basis (Friel 2012). PeakForm vergelijkt de EF van een rit daarom met de mediaan van de eigen ritten van minstens 30 minuten met gemeten vermogen in de 30 dagen ervoor, en toont geen vergelijking bij minder dan drie zulke ritten.

Zonder vermogensmeter berekent PeakForm geen EF en geen aerobe koppeling voor het fietsen. Snelheid is op de fiets geen maat voor de geleverde arbeid: wind, stuk rijden in een groep, hellingen en wegdek veranderen de snelheid bij gelijk vermogen met tientallen procenten. Een snelheid-tot-hartslagverhouding zou daardoor vooral het weer en de groep meten. Bij hardlopen ligt dat anders, omdat de luchtweerstand klein is en de helling met NGP gecorrigeerd wordt; daar is de tempo-tot-hartslagkoppeling wel een geldige maat (zie "Hardloopbelasting: rTSS, NGP en decoupling").

Voor hardlopen toont Voortgang de EF als trend: gemiddelde snelheid in meter per minuut gedeeld door de gemiddelde hartslag, uit de samenvatting van de loop en dus zonder hellingcorrectie, dezelfde formule waarmee de activiteitpagina een loop met de eigen 30 dagen vergelijkt. Een trend zegt alleen iets bij vergelijkbare lopen, en dat zijn aerobe duurlopen (Friel 2012): weglopen van minstens twintig minuten, zonder trail en loopband, met een gemiddelde hartslag onder de bovenkant van Z2 in Friels loopzones, 90 procent van de loop-LTHR, of zonder loop-LTHR onder 83 procent van de maximale hartslag. Omdat de samenvatting geen NGP heeft, vallen lopen met meer dan 15 meter klim per kilometer af; die drempel is een keuze van PeakForm, geen waarde uit de literatuur. Selectie op hartslag in plaats van op tempo is bewust: wie fitter wordt, loopt op dezelfde hartslag sneller, en een tempogrens zou juist die lopen uit de reeks halen. PeakForm toont de lopen van de laatste 180 dagen met een rollend gemiddelde over 28 dagen, geeft een richting bij minstens vijf lopen in de laatste 56 dagen en toont niets bij minder dan drie lopen, net als bij de fiets.

De coachkaart op Voortgang vergelijkt het laatste kwartaal met het kwartaal ervoor: de laatste 90 dagen tegenover de 90 dagen daarvoor. Per periode telt de gemiddelde EF van ritten van minstens 45 minuten met gemeten vermogen, met dezelfde ondergrens van drie ritten; daaronder vergelijkt de kaart niet. Daarnaast vergelijkt hij het beste gemeten vermogen over 5 en 20 minuten, het tempo van de FTP-ontwikkeling, de beste e1RM per hoofdlift met de ruisgrens uit "e1RM en krachtprogressie" en het gemiddelde gewicht. Hij geeft verschillen, geen absolute waarden, omdat die al in de kerncijfers en grafieken staan. Het venster van 90 dagen is een keuze van PeakForm, gelijk aan de kop van Voortgang, geen waarde uit de literatuur.

---

## Trainingsintensiteitsverdeling

Hoeveel tijd besteed je aan elke zone? Dit is een van de meest besproken en minst besliste vragen in de trainingswetenschappen.

Stephen Seiler beschreef in 2010 wat hij de "polarized" benadering noemde, waarbij elite duursporters circa 75% van hun trainingstijd in zone 1-2 en circa 15-20% in zone 4-5 doorbrachten, met minimale tijd in zone 3. Dit patroon werd geobserveerd bij elite langlaufers, roeiers en wielrenners. Het mechanisme is intuïtief: zone 3 is te intensief voor echte regeneratieve waarde, maar niet intensief genoeg voor de sterke adaptatieprikkel van zone 4-5. De term "no man's land" wordt in dit verband gebruikt.

De werkelijkheid is genuanceerder. Een systematische review op PubMed uit 2023 concludeert dat er geen bewijs beschikbaar is dat een specifiek periodiseringsmodel superieur is bij getrainde wielrenners. Zowel polarized als pyramidal (oplopend van laag naar hoog volume per intensiteitszone, dus meeste tijd in zone 1, daarna zone 2, dan zone 3, en minste in zone 4-5) zijn effectief. Bovendien: het patroon dat er "polarized" uitziet wanneer je sessiefrequentie telt, ziet er pyramidaal uit wanneer je trainingstijd telt. Veel van het debat is methodologisch van aard.

PeakForm hanteert niet één vaste verdeling voor iedereen. Welke verdeling van toepassing is hangt af van tijdsbudget, niveau, doeltype en discipline; de sectie Intensiteitsverdeling en periodisering per atleetsituatie verderop in dit document is de normatieve plek waar die assen en de bijbehorende banden staan. Wanneer die sectie voor een atleetsituatie een pyramidale verdeling aanwijst — bij een gematigd tijdsbudget is dat het gangbare profiel — hanteert PeakForm daarbinnen de volgende streefverdeling per fase, voor het pyramidale profiel:

Basisperiode: 80% Z1-Z2, 15% Z3, 5% Z4-Z5. Hier bouw je het fundament.
Buildperiode: 75% Z1-Z2, 20% Z3, 5% Z4-Z5. Meer sweetspot en drempelwerk.
Piekperiode: 65% Z1-Z2, 20% Z3, 15% Z4-Z5. Race-specifieke intensiteit.
Taperweken: zie het taperhoofdstuk hieronder.
Herstelweek: Z1-Z2, met hoogstens één korte harde sessie als het blok die had (PER-05).

De normatieve waarden staan in het regelregister: PER-16 voor de basisverdeling per model en PER-17 voor het faseverloop van het pyramidale profiel. De literatuur telt deze percentages in sessies of in tijd, en dat scheelt veel: dezelfde training gaf bij Sylta et al. (2014) 87/11/2 op sessiedoel en 96/3/1 op tijd in zone. De engine past de percentages toe op de belasting (TSS) van de week, een derde methode; dat verschil staat als open punt in PROGRESS.md. De percentages gelden specifiek voor het pyramidale profiel. Polarized- en sweetspot-profielen volgen hun eigen basisverdeling, verschoven door dezelfde doeltype- en faselogica; die banden zijn hier bewust niet uitgeschreven om geen tweede matrix naast de sectie Intensiteitsverdeling en periodisering per atleetsituatie te laten ontstaan.

De coachkaart op Activiteiten toetst het gerealiseerde patroon aan deze streefverdeling. Hij vergelijkt de laatste vier volle weken met de vier weken daarvoor, zodat een lopende week nooit tegen volle weken staat, en drukt de afwijking van de streefverdeling van de huidige fase uit in procentpunten per band. Elke rit of loop telt daarbij met zijn hele duur in de zone die de activiteit als geheel krijgt; dat is grover dan tijd per seconde, maar consistent met de weekverdeling elders in PeakForm. Krachttraining telt in die verdeling niet mee, omdat ze op het Foster-kanaal blijft. Het venster van vier weken en de keuze voor volle weken zijn een keuze van PeakForm, geen waarde uit de literatuur.

---

## Periodisering: fasen, mesocycli en de 3:1 structuur

Deze sectie legt uit; ze stelt zelf geen getallen vast. De normatieve regels staan in het regelregister (docs/canon/regels/PER.json) en worden hier bij hun ID genoemd. Elk getal in deze tekst is een weergave van de registerwaarde op het moment van schrijven; bij verschil geldt het register.

Periodisering is het systematisch variëren van trainingsbelasting over tijd om op het juiste moment piek-fitness te bereiken. Het concept gaat terug op de Sovjet-sportwetenschap van de jaren zestig (Matveyev), is verfijnd door Tudor Bompa, en is voor wielrennen gepopulariseerd door Joe Friel. Het principe erachter, progressieve overbelasting gevolgd door aanpassing, staat niet ter discussie. De concrete invulling wel: Kiely (2012) liet zien dat de gangbare modellen op gedeelde maar onbewezen aannames rusten, en er is geen meta-analyse die een bepaalde faseduur of blokstructuur voor duursporters onderbouwt. Blokperiodisering geeft in korte studies van lage kwaliteit een klein voordeel op VO2max en maximaal vermogen (Mølmen et al., 2019); omgekeerde periodisering is niet beter dan de klassieke vorm (González-Ravé et al., 2022). PeakForm behandelt de structuur hieronder daarom als een redelijke standaard die per atleet mag verschuiven, niet als een wet. Geen enkele regel in dit domein heeft de sterkte hard.

De blokweek (PER-02) is drie belastingsweken gevolgd door één herstelweek. Dat is coachingconventie: er is geen vergelijkende studie bij duursporters tussen 3 om 1, 2 om 1 of een andere verhouding. De overtrainingsconsensus van ECSS en ACSM (Meeusen et al., 2013) vraagt om afwisseling van belasting en herstel zonder een verhouding te noemen, en in krachtsport ligt de praktijk op een rustiger week om de vier tot zes weken (Bell et al., 2023). Vanaf vijftig jaar wordt het twee om één (PER-03); dat tragere herstel bij masters is plausibel maar zwak onderbouwd (Borges et al., 2016). PeakForm telt de blokweek terug vanaf de start van de taper, zodat er geen herstelweek direct aan de taper voorafgaat. Tussen twee herstelweken liggen minstens twee belastingsweken; na een A-doel kan de terugtelling anders vrijwel meteen een tweede herstelweek zetten.

De herstelweek zelf (PER-04) ligt op zestig procent van de normale weekbelasting. Dat getal is afgeleid uit de taperliteratuur, waar een volumereductie van 41 tot 60 procent het grootste effect geeft (Bosquet et al., 2007), niet uit studies naar herstelweken. Ook in minuten is hij korter, hoogstens tweederde van een belastingsweek; anders kan een week met alleen rustig werk langer duren dan een week met intervallen. Er blijft hoogstens één harde sessie over (PER-05): een korte versie van de harde sessie uit dat blok, even intensief en met hoogstens de helft van de tijd in de doelzone. De taperstudies en de onderhoudsstudies van Hickson wijzen die kant op, want bij minder volume draagt de intensiteit het behoud. Is iemand slecht hersteld, dan vervalt ook die sessie.

De fase volgt uit het aantal weken tot het A-doel (PER-01): basisperiode bij meer dan acht weken, buildperiode in week vijf tot en met acht, piekperiode in week drie en vier, en daarna de taper. In de basisperiode ligt de nadruk op aerobe omvang, in de build verschuift het werk naar wat het event vraagt, en in de piek daalt het volume terwijl de intensiteit blijft. De grenzen zijn conventie en verschillen nu niet per niveau of eventtype. Zonder A-doel loopt een doorlopend blok van twaalf weken dat altijd build heet (PER-10); voor periodiseren zonder event bestaat geen onderzoek.

Het opbouwtempo (PER-06) is zes CTL-punten per week in de basis, zeven in de build en vier in de piek, met een plafond van zes; voor beginners (PER-07) en vanaf vijftig jaar (PER-08) is het plafond vier. Geen van die getallen is gevalideerd. Coggan noemt een stijging boven vijf tot zeven punten per week gedurende vier weken of langer als vaak gevolgd door ziekte of overreaching, Friel noemt vijf tot acht uit eigen ervaring, en de IOC-consensus over belasting (Soligard et al., 2016) beveelt kleine, individuele stappen aan zonder getal. Zonder event schaalt het tempo met het doeltype (PER-09); alleen de lagere opbouw bij vetverlies heeft indirecte steun, omdat lage energiebeschikbaarheid de trainingsrespons verslechtert (Mountjoy et al., 2023). Het urenbudget begrenst het weekdoel rekenkundig (PER-11): uren maal de gewogen IF in het kwadraat maal honderd.

Elk blok heeft één accent (PER-22). In de basis naar een fietswedstrijd is dat eerst werk net onder de drempel en dan de drempel zelf, daarna bepaalt het eventtype wat er komt. Dat een blok één lijn heeft maakt de opbouw herkenbaar; de volgorde zelf is een keuze. Bij 63 goed getrainde fietsers maakte het niet uit of de intervalblokken zwaarder werden, lichter werden of door elkaar liepen (Sylta et al., 2016).

De lange sessie valt op de dag met de meeste beschikbare tijd (PER-26). Ze begint bij wat iemand al doet, groeit van daaruit en duurt nooit langer dan die dag toelaat. Verschilt de beschikbaarheid per week, dan schuift ze mee. Dat ze bij een lang doel hoort is specificiteit. Dat juist lange ritten je langer sterk houden is niet aangetoond: in een studie met 35 ongetrainde en recreatieve volwassenen gaven veel rustige uren en weinig zware uren ongeveer evenveel verbetering (Matomäki et al., 2023).

De overige regels van het domein: het niveau volgt uit de CTL per discipline (PER-12) en is novice bij minder dan 84 dagen historie (PER-13); de urenklassen liggen op zes en twaalf uur (PER-14); de keuze van het verdelingsmodel en de streefverdelingen staan in PER-15 tot en met PER-18 en worden uitgelegd in de secties "Trainingsintensiteitsverdeling" en "Intensiteitsverdeling en periodisering per atleetsituatie"; het doel zonder keuze (PER-19), onderhoud (PER-20, PER-21), het accent per blok (PER-22), het aantal harde sessies en de tijd ertussen (PER-23), de sessieverdeling over fietsen, lopen en kracht (PER-24), de voorrang tussen doelen (PER-25), de dag en lengte van de lange sessie (PER-26) en hoe een vaste wekelijkse rit of looptraining meetelt en per weektype wordt bijgestuurd (PER-27). De dekkingsmatrix (docs/canon/DEKKING.md) laat per atleetsituatie zien welke regel geldt.

In de **piekperiode** (2 tot 4 weken voor het event) bereik je de hoogste trainingsspecificiteit. Het volume begint af te nemen maar de intensiteit blijft hoog. CTL-opbouw is hier niet meer het doel; de focus verschuift naar kwaliteit per sessie. Welke harde sessies de kern vormen, hangt af van het event (zie de sectie "Specificiteit per eventtype"). Voor de vlakke tijdrit is de eerste harde sessie van de week racetempo op tijdritvermogen, en de tweede, als urenbudget en dagplafond twee harde dagen toelaten, een VO2max-sessie, bij voorkeur 30/15-intervallen. Racetempo komt eerst omdat het de specifieke eis van het event traint: Stepto et al. (1999) vonden bij goed getrainde fietsers de grootste winst op de 40 km-tijdrit met blokken van vier minuten rond tijdritintensiteit (8x4 min op 85% van het piekvermogen), terwijl langere blokken op 80% en kortere op 90 en 100% niets opleverden. VO2max-werk heeft daarnaast aantoonbaar effect op de tijdrit: Laursen et al. (2002) zagen bij hooggetrainde fietsers een verbetering van de 40 km-tijd na acht intervallen op het vermogen bij VO2max, en Rønnestad et al. (2015) lieten zien dat series van 30 seconden hard en 15 seconden rustig bij gelijke inspanning meer opleveren dan 4x5 minuten. Bij een klein urenbudget wint dus het racetempo; VO2max komt pas als tweede sessie in beeld.

De **taperperiode** beslaat de laatste twee weken en wordt in het volgende hoofdstuk apart behandeld.

---

## Tapering: de kunst van het aftapereren

Tapering is het systematisch reduceren van trainingsbelasting in de aanloop naar een event, zodat je op de startdag zowel fit als fris bent. Het is het moment waarop weken of maanden van opgebouwde vermoeidheid worden weggewerkt terwijl fitness nagenoeg intact blijft.

Een systematische review en meta-analyse (Bosquet et al., meerdere keren gerepliceerd) concludeert dat een taper van maximaal 21 dagen met 41-60% volumereductie, waarbij trainingsintensiteit en -frequentie worden gehandhaafd, een effectieve strategie is voor duursporters. Het cruciale inzicht is dat je volume reduceert, niet intensiteit. Als je je drempelintervals inkort maar de wattages gelijk houdt, behoud je de trainingsaanpassing terwijl je minder vermoeidheid genereert.

Een vaak gemaakte fout is de progressieve taper waarbij je langzaam minder gaat doen. Onderzoek wijst uit dat de betere resultaten worden bereikt door het volume aan het begin van de taper snel te halveren en dat niveau vervolgens aan te houden. Dit klinkt contra-intuïtief maar de fysiologische logica is helder: acute vermoeidheid verdwijnt snel, fitness verdwijnt langzaam. Door vroeg te reduceren geef je vermoeidheid maximaal de tijd om te zakken, terwijl fitness amper afneemt in 2 weken.

Voor een 40km tijdrit is een taper van 2 weken wetenschappelijk adequaat. In PeakForm werkt de taper als volgt:

**Week T-2 (twee weken voor het event)**: totale trainingstijd met 50% reduceren. Werkblokken behouden dezelfde wattages maar worden in duur gehalveerd. Een sessie van 2x20 minuten drempel wordt 2x10 minuten op exact dezelfde wattages. TSS-doelstelling voor de week: 50% van normaal.

**Week T-1 (raceweek)**: totale trainingstijd met 70% reduceren ten opzichte van normale week. Één of twee korte activatiesessies van maximaal 60 minuten totaal. Elke sessie bevat een lange warming-up in Z2, twee tot drie korte scherpe werkblokken van 3-5 minuten in Z4, en een cooling-down. Het doel is neuromusculaire activatie, niet fitness. TSS-doelstelling: 30% van normaal.

Op racedag wil je een TSB tussen +5 en +25. Dit is de zone waar je voldoende hersteld bent voor een piekprestatie zonder dat je fitness heeft afgenomen door te lang niets te doen.

---

## Meerdere doelen: A-, B- en C-prioriteit

Een seizoen heeft zelden één wedstrijd. De gangbare praktijk, beschreven door Joe Friel en overgenomen door TrainerRoad en TrainingPeaks, is elk doel een prioriteit te geven. Die indeling is coachingpraktijk en geen gerandomiseerd onderzoek; het fysiologische fundament eronder is wel stevig, namelijk de taper-meta-analyse van Bosquet et al. (2007) uit het vorige hoofdstuk en de waarneming dat een echte piek maar twee tot drie keer per jaar haalbaar is, met minstens twaalf weken ertussen.

Een **A-doel** is een piek. Alleen een A-doel krijgt de volle taper van twee weken (T-2 op 50%, raceweek op 30%) en alleen een A-doel is het anker van de periodisering: fase en blokweek worden teruggeteld vanaf het eerstvolgende A-doel. De week na een A-doel is in PeakForm altijd een herstelweek; daarna werkt de planning naar het volgende A-doel toe, of loopt een doorlopend blok. Liggen twee A-doelen minder dan twaalf weken uit elkaar, dan plant PeakForm het tweede gewoon vanaf die herstelweek, met een verkorte opbouw, en waarschuwt dat de tweede piek beperkt is. Nooit volgen twee herstelweken direct op elkaar.

Een **B-doel** is een serieuze wedstrijd of test die het blok niet onderbreekt. Fase en blokweek blijven ongemoeid. PeakForm geeft een mini-taper: de twee dagen ervoor maximaal Z2, de dag zelf alleen de wedstrijd, en daarna het herstelvenster uit de alinea Herstel na een wedstrijd hieronder. Het weekdoel gaat met 20% omlaag. Dat getal is afgeleid, niet gepubliceerd: twee rustige dagen op ongeveer de helft plus een wedstrijddag in plaats van een geplande sessie komen samen op ongeveer een vijfde minder volume. De verlaging volgt de vier dagen van de mini-taper (twee dagen ervoor, de wedstrijddag, de dag erna), elk een kwart: een B-doel op woensdag verlaagt zijn eigen week met 20%, een B-doel op maandag verlaagt de week ervoor en zijn eigen week elk met 10%, omdat de twee rustige dagen dan in de week ervoor vallen. Valt een B-doel in een herstelweek, taper of raceweek, dan wint de lagere van de twee; reducties stapelen niet, ook niet bij twee B-doelen in één week.

Een **C-doel** wordt doorgetraind. Het weekdoel verandert niet; de wedstrijd vervangt de harde sessie van die week en de dag ervoor is maximaal Z2, conform het TrainerRoad-advies een C-wedstrijd na een makkelijke dag te rijden. Na de wedstrijd krijgt een C-doel hetzelfde herstelvenster als een B-doel: de spierschade van een halve marathon hangt niet af van hoe belangrijk de atleet hem vond.

**Opener.** De dag vóór een A- of B-doel plant PeakForm een opener in de sport van het doel en verder niets: op de fiets 30 tot 45 minuten Z2 met drie keer één minuut op wedstrijdintensiteit en drie minuten rustig ertussen, lopend 25 tot 30 minuten rustig met vier versnellingen van 20 tot 30 seconden. Ook dit is coachingpraktijk (TrainerRoad, Friel), geen gerandomiseerd onderzoek; het sluit wel aan bij de taperbevinding van Bosquet et al. (2007) dat de intensiteit behouden moet blijven terwijl het volume daalt. Een C-doel krijgt geen opener: dat wordt doorgetraind. Is het slot die dag te kort, dan meldt de Planning-tab dat er geen opener in past.

**Wedstrijdbelasting.** Een B- of C-wedstrijd telt mee in het weekdoel, dus houdt de planner er ruimte voor vrij. Die ruimte volgt uit de verwachte duur per dag van het doel en een intensiteitsfactor per duurband, het midden van de richtwaarden van Coggan (TrainingPeaks): korter dan 8 minuten (proloog) IF 1,20, tot 30 minuten (korte tijdrit) 1,10, tot 2,5 uur (40 km-tijdrit, criterium, kortere wegwedstrijd) 1,00, langer dan 2,5 uur 0,90. Een granfondo van vijf uur reserveert zo ongeveer 405 TSS, een proloog van zes minuten 14. Voor hardlopen gebruikt PeakForm dezelfde banden, omdat de drempel ook daar ongeveer het tempo van een uur racen is; dat is een aanname, er is geen gepubliceerde looptabel. Zonder duur reserveert de planner 70 TSS. Een A-doel reserveert niets: de taper- en raceweekfactoren gaan over het trainingsvolume rond de wedstrijd, de wedstrijd zelf valt daarbuiten.

**Meerdaagse doelen.** Bij een doel van meerdere dagen zijn alle wedstrijddagen geblokkeerd, elk met hun eigen wedstrijdbelasting. De dagen ervoor tellen vanaf de eerste wedstrijddag, het herstelvenster erna vanaf de laatste.

**Herstel na een wedstrijd.** Na elke wedstrijd, A, B of C, volgt een herstelvenster waarvan de lengte afhangt van sport en verwachte duur per dag, niet van de prioriteit; de prioriteit bepaalt alleen de voorbereiding. Het venster heeft dagen met plafond Z2 en daarbinnen eerst dagen zonder lopen. Lopen tot 30 minuten (5 km) geeft twee Z2-dagen; 30 tot 75 minuten (10 en 15 km) één dag zonder lopen en drie Z2-dagen; 75 tot 150 minuten (halve marathon, 20 tot 30 km) twee en vier; langer dan 150 minuten (marathon) drie en zeven. Een trail of loopdoel met veel afdaling krijgt op beide een dag extra, om de redenen uit de sectie "Excentrische belasting en spierschade". Fietsen tot 150 minuten geeft één Z2-dag, langer twee; een meerdaags doel krijgt een Z2-dag extra. Zonder duur gebruikt PeakForm de typische duur van de loopsnelkeuze (5 km 25, 10 km 50, halve marathon 110, marathon 240, trail 180 minuten) en anders één Z2-dag. Op een dag zonder lopen mag fietsen tot Z2 en bovenlichaamkracht; een vaste looptraining vervalt die dag. Binnen de Z2-dagen plant PeakForm hooguit een herstelloop, geen lange of kwaliteitsloop. Het venster geldt ook binnen de herstelweek na een A-doel.

De grond verschilt per sport. Na een marathon herstelden kracht en arbeidsvermogen van de beenstrekkers bij volledige rust beter dan bij dagelijks 40 tot 45 minuten rustig lopen; in de rustgroep was het arbeidsvermogen na drie dagen terug, in de loopgroep na zeven dagen nog niet (Sherman et al., 1984). Rustig lopen is na een lange loopwedstrijd dus geen actief herstel. Het sprongvermogen was na vijf dagen nog 12% lager (Petersen et al., 2007), en VO2max, drempelsnelheid en loopeconomie waren bij recreanten na zeven dagen terug (Takayama et al., 2017). Na een heuvelachtige wegwedstrijd van 20 km was de kracht van de beenstrekkers na vier dagen nog ongeveer 11% lager, ook toen de spierpijn al weg was (Macchi et al., 2021), en na een halve marathon duurde de vermoeidheid minstens 24 uur (Wiewelhove et al., 2018). Voor 5 en 10 km is er geen studie met een hersteltijdlijn; die banden zijn afgeleid. Fietsen is vrijwel concentrisch en geeft veel minder spierschade, dus daar is het herstel vooral glycogeen: 24 uur bij voldoende koolhydraten, 24 tot 36 uur na zeer lange of intensieve inspanning (Murray en Rosenbloom, 2018). De zekerheid is laag, kleine observationele studies, dus dit is een standaardregel en geen harde.

Het weekdoel gaat door het langere venster niet extra omlaag: het zoneplafond beperkt al wat haalbaar is en de planner vult met Z2. Een marathon als B- of C-doel geeft zo zeven rustige dagen, wat in de praktijk een herstelweek is; de Planning-tab waarschuwt daarom dat zo'n doel het blok onderbreekt.

Een gewichtsdoel heeft een eigen datum, los van de prestatiedoelen. PeakForm rekent uit hoeveel kilo per week daarvoor nodig is en waarschuwt boven 0,7% van het lichaamsgewicht per week: Garthe et al. (2011) vonden bij topsporters dat 0,7% per week vetvrije massa liet toenemen, terwijl 1,4% per week dat niet deed.

---

## Eén plan tot het doel

Deze sectie legt uit; de regels staan in het regelregister (docs/canon/regels/PLA.json). Het plan staat vanaf dag één ingevuld tot en met het laatste doel. De meeste grenzen hieronder zijn keuzes: er is weinig onderzoek naar hoe je een lopend plan het best bijstuurt. Stand 26 december 2026: de planner rekent het hele plan door volgens PLA-01, PLA-02 en PLA-03. Vanzelf bijsturen (PLA-04 tot en met PLA-09) volgt nog.

Alles volgt uit de atleet (PLA-01): doel, fase, beschikbaarheid, niveau, hoe trainingen gingen en herstel. Vaste dagen, minuten of aantallen kent het plan niet; een getal in de canon is een grens of een startwaarde. Dat geldt ook voor de beensessies, waarvan het aantal uit doel en fase komt (sectie "Kracht in de week: frequentie, indeling en zwaarte").

Meerdere doelen vormen samen één opbouw (PLA-02). Na een A-doel volgt herstel en begint het volgende blok één stap lager. Binnen een blok gaat de harde sessie hoogstens één stap per belastingsweek omhoog (PLA-03), zodat er geen sprongen zijn en ook geen stilstand. Is het hoogste format bereikt, of past een zwaarder format niet in het tijdvak, dan blijft de sessie gelijk. Samen vormen de harde ritten hoogstens de helft van de fietsweek; dat getal is een eigen keuze.

Een gemiste rustige training vervalt. Een gemiste harde training mag in dezelfde week ruilen met een rustige als er genoeg rust omheen blijft, en anders herhaalt de stap (PLA-04). Inhalen en stapelen doet het plan nooit. Na een week zonder training gaat het verder op een lagere stap en met een kortere lange sessie (PLA-05). Marathonlopers met een onderbreking van 7 tot 13 dagen liepen ongeveer vier procent langzamer dan zonder (Feely et al., 2023); dat is een verband, en hoeveel je daarna moet terugnemen is niet onderzocht.

Eén slechte nacht verandert alleen vandaag. Pas drie dagen met slecht herstel binnen een week halen de herstelweek naar voren (PLA-06). Trainen op dagelijkse herstelsignalen gaf in een meta-analyse van zes kleine studies iets meer winst dan een vast plan, met zwak bewijs (Granero-Gallegos et al., 2020).

Verder blijft het plan staan (PLA-07). Deze en de volgende week liggen vast, gedane trainingen en eigen keuzes veranderen nooit, en een nieuwe drempel wijzigt alleen de wattages of tempo's (PLA-08). Kleine wijzigingen gaan vanzelf en zijn terug te zetten; een ander doel, een andere vaste week of een doel in gevaar is een voorstel (PLA-09). Mensen vertrouwen een algoritme eerder als ze de uitkomst mogen aanpassen (Dietvorst et al., 2018).

---

## Specificiteit per eventtype

Een doel is meer dan een datum. Een criterium van zestig minuten en een tijdrit van zestig minuten duren even lang, maar vragen een ander energiesysteem: de tijdrit is een constante inspanning net onder of rond de drempel, het criterium is stochastisch, met herhaalde korte versnellingen boven critical power en een sprint aan het eind na zwaar werk. Etxebarria et al. (2019) lieten zien dat voorafgaande stochastische inspanning het sprintvermogen aan het eind van een koers aantoonbaar verlaagt; wie voor een criterium traint, moet dus herhaald boven de drempel werken én daarna nog kunnen sprinten. Het specificiteitsprincipe uit de sectie "Periodisering: fasen, mesocycli en de 3:1 structuur" (de build- en piekperiode gaan steeds meer op het event lijken) vraagt daarom om een beschrijving van het event, niet alleen van de datum.

Andere trainingsplatforms lossen dit verschillend op. TrainerRoad laat een discipline kiezen (tijdrit, criterium, wegwedstrijd, klimkoers, granfondo, gravel, mountainbike), omdat een discipline ook het inspanningspatroon vastlegt. JOIN vraagt afstand en hoogtemeters, Runna afstand en een hoogteprofiel. Geen van hen stuurt op duur alleen. PeakForm beschrijft een doel daarom op vijf assen, allemaal optioneel, met een snelkeuze die ze invult en die de atleet daarna kan aanpassen.

**Verwachte duur** in minuten is de hoofdas. Bij hardlopen volgt hij uit afstand en doeltijd. **Hoogtemeters** (fiets) of het hoogteprofiel en de afdaling (lopen) voegen klimwerk toe; bij lopen weegt vooral de afdaling, om de redenen uit de sectie "Excentrische belasting en spierschade". Het **inspanningspatroon** is constant (tijdrit, klimtocht, solo) of wisselend (criterium, wegwedstrijd, cross). Het **aantal dagen** onderscheidt een eendaagse van een meerdaagse of etappekoers, die in de opbouw back-to-back-dagen vraagt. De **ondergrond** is weg, gravel of MTB bij fietsen en weg of trail bij lopen; gravel, MTB en trail voegen wisselend werk en techniek toe. Snelkeuzes zijn bij fietsen proloog, tijdrit, klimtijdrit, criterium, wegwedstrijd en granfondo of klimtocht, bij lopen 5 km, 10 km, halve marathon, marathon en trail. Een doel zonder deze velden houdt het bestaande gedrag: het plan voor een vlakke tijdrit rond de drempel.

Voor fietsen volgen daaruit vier profielen. **Kort en constant** (korter dan acht minuten, de proloog) legt in de build drempel en VO2max neer en in de piek korte maximale inspanningen van dertig seconden tot twee minuten en starts. **Drempel en constant** (acht tot negentig minuten: tijdrit en klimtijdrit, en ook een doel zonder profielvelden) legt in de build sweetspot en drempel neer; in de piek is de eerste harde sessie racetempo op tijdritvermogen en de tweede, als urenbudget en dagplafond dat toelaten, VO2max in 30/15-intervallen (Stepto et al., 1999; Laursen et al., 2002; Rønnestad et al., 2015; uitgewerkt in de sectie "Periodisering: fasen, mesocycli en de 3:1 structuur"); een klimtijdrit krijgt daarbij klimblokken op lage cadans. **Wisselend** (criterium, wegwedstrijd) legt in de build over-unders en VO2max neer en in de piek herhaalde korte versnellingen zoals 30/30 en 40/20 met een sprint aan het eind van de sessie; groepsritten tellen als racesimulatie en de lange rit blijft een Z2-basisrit zonder groei naar de eventduur. **Lang** (meer dan drie uur of veel hoogtemeters, zoals een granfondo of klimtocht) legt in de build tempo en sweetspot in lange blokken neer (3x20, 2x30 minuten), laat de lange rit groeien richting de eventduur met tempoblokken laat in de rit, en sluit de piek af met racesimulaties met klimblokken op doelvermogen en geoefende fueling; VO2max krijgt minder ruimte.

Voor hardlopen bepaalt de duur het profiel en voegt het hoogteprofiel heuvelwerk toe, in lijn met de afstands-as uit de sectie "Intensiteitsverdeling en periodisering per atleetsituatie". Bij 5 en 10 km ligt het accent in de piek op VO2max- en critical-speed-intervallen, bij de halve marathon op drempel en tempo, bij de marathon en trail op de lange duurloop met fueling. Trail en afdaling krijgen gericht heuvel- en afdaalwerk: het repeated bout effect maakt geleidelijke gewenning aan afdalen zelf de bescherming, dus afdalen wordt opgebouwd en niet vermeden.

De taper blijft voor elk A-doel twee weken, zoals in de sectie "Tapering: de kunst van het aftapereren": de meta-analyse van Bosquet et al. (2007) geldt voor duursportevents in het algemeen, niet alleen voor de tijdrit.

### Lange rit, lange loop en het urenbudget

Durability, het vermogen om prestatie vast te houden na lange inspanning, is een eigen prestatiebepaler die een standaard FTP- of VO2max-test niet meet (Maunder et al., 2021). Voor een lang event is lange specifieke duur in de opbouw dus terecht. De vaak genoemde lengte van de langste rit, zestig tot vijfenzeventig procent van de eventduur, is coachingpraktijk en geen uitkomst van gerandomiseerd onderzoek; PeakForm hanteert die als zachte richtlijn, niet als harde eis. Dag, begin en maximum van de lange rit volgen uit de atleet zelf (PER-26).

Het urenbudget blijft hard, want dat is de echte beschikbaarheid van een time-crunched atleet. Bij een lang doel krijgt de lange rit een groter deel van dat budget, van 35 naar hoogstens ongeveer 50 procent van de weektijd; de doordeweekse sessies worden korter en intensiever. Is de langste beschikbare dag te kort voor de benodigde lange rit, dan meldt PeakForm dat in plaats van de rit stil in te korten.

Bij hardlopen begrenst de sprongregel (LOP-04, sectie "Hardloopvolume en blessurepreventie") de lange duurloop ten opzichte van de langste loop van de afgelopen maand, ook als het doel een langere loop rechtvaardigt. Past de benodigde lange loop daardoor niet voor de wedstrijddatum, dan zegt PeakForm dat (LOP-20).

### Kracht en spierbehoud bij een lang doel

Kracht hoeft in de aanloop naar een event niet weg. Rønnestad et al. (2010) lieten bij goed getrainde fietsers zien dat één krachtsessie per week in het wedstrijdseizoen de krachtwinst behield en het vermogen over veertig minuten en het maximale aerobe vermogen nog verbeterde. Voor spiermassa vonden Spiering et al. (2021) dat kracht en spiermassa bij jongere volwassenen tot ongeveer 32 weken behouden blijven met één sessie per week en één set per oefening, mits de relatieve belasting gelijk blijft, en Bickel et al. (2011) dat een derde van het oorspronkelijke trainingsvolume bij jongeren de hypertrofie behield en zelfs nog groei gaf. De kanttekening is dat die studies geen hoog duurvolume en geen energietekort hadden. Tijdens de opbouw naar een lang doel horen daarom een eiwitinname van 1,6 tot 2,2 g per kg (zie de sectie "Macrodoelen bij concurrent training") en geen groot energietekort.

PeakForm vertaalt dat naar een minimum: bij een lang doel krijgt de atleet vanaf de buildperiode minstens één zware full-body sessie per week, met alle grote spiergroepen, één tot drie werksets per oefening en een zware relatieve belasting (RPE 7 tot 9), en twee sessies als het urenbudget dat toelaat. Het beenvolume is in die periode het laagst, en een niet-lichte beensessie valt nooit binnen 48 uur vóór de lange rit, om de redenen uit de sectie "Beenbelasting uit krachttraining en het fietsplafond". Intensiteit is de variabele die blijft; volume en frequentie geven mee. Buiten de laatste acht tot twaalf weken voor een lang doel, en bij korte, drempel- of wisselende doelen, geldt de gewone indeling uit de sectie "Kracht in de week: frequentie, indeling en zwaarte".

---

## Intervalformats in de workoutbibliotheek

De engine bepaalt wat voor sessie een week nodig heeft; de workoutbibliotheek (docs/canon/workouts/fiets.json) bepaalt hoe die sessie eruitziet. Per sessietype staan er meerdere formats op een niveau van 1 tot 10, met per format een bewijslabel. Slechts een handvol formats heeft een vergelijkende studie achter het format zelf; de rest volgt uit een principe of is coachingpraktijk, en dat label staat er eerlijk bij.

Formats met eigen bewijs bij fietsers. Seiler et al. (2013) vergeleken bij getrainde recreatieve fietsers vier keer 4, 8 en 16 minuten op de hoogst vol te houden intensiteit, zeven weken lang: 4 x 8 minuten gaf de grootste winst in VO2peak en vermogen, meer dan de kortere en de langere blokken. Stepto et al. (1999) vonden bij goed getrainde fietsers de grootste winst op de 40 km-tijdrit na 8 x 4 minuten rond 85% van het piekvermogen, ongeveer tijdritvermogen, en na korte maximale sprints; Laursen et al. (2002) zagen bij hooggetrainde fietsers dat verschillende intervalprogramma's de tijdrit allemaal verbeterden. Rønnestad et al. (2015) en Rønnestad et al. (2020) lieten bij goed getrainde en elitefietsers zien dat series van 30 seconden hard en 15 seconden rustig meer winst in vermogen geven dan even zware blokken van 5 minuten.

Formats die volgen uit een principe. Helgerud et al. (2007) vonden dat 4 x 4 minuten met 3 minuten actief herstel meer VO2max-winst gaf dan duur- en drempeltraining; dat was bij lopers, dus voor fietsen is het een afleiding, net als de meta-analyse van Wen et al. (2019) die intervallen van twee minuten of langer met voldoende volume de grootste VO2max-winst toeschrijft. 40/20 als buitenvariant van 30/15 volgt uit hetzelfde principe als Rønnestad, maar is zelf niet vergeleken. Drempel-, sweetspot-, tempo-, over-under- en anaerobe formats zijn coachingpraktijk.

Het niveau binnen een familie stijgt met de tijd in de doelzone en de herhaalduur (keuze, naar het model van TrainerRoad). Formats met een vast aantal herhalingen staan in de opbouw en de piek; in de taper blijft de intensiteit en volgt het aantal herhalingen de lagere doel-TSS, in lijn met de sectie "Tapering: de kunst van het aftapereren".

Voor lopen (docs/canon/workouts/lopen.json) geldt hetzelfde schema. Eén format heeft eigen bewijs bij lopers: 4 x 4 minuten met 3 minuten actief herstel (Helgerud et al., 2007). De overige VO2max-herhalingen van 3 tot 5 minuten volgen uit Billat et al. (1999), die lopers trainde met herhalingen op de snelheid bij VO2max, en uit Wen et al. (2019). Drempelwerk staat als cruise-intervallen naar Daniels (2013): blokken van 6 tot 20 minuten op drempeltempo met ongeveer één minuut rust per vijf minuten werk. Tempoblokken, racesimulatie voor marathon en trail en critical-speed-blokken voor 5 en 10 km zijn coachingpraktijk. De lange loop krijgt geen niveaufamilie: zijn duur volgt uit het loopbudget en de grens op de sprong ten opzichte van de langste loop in dertig dagen (Frandsen et al., 2025; zie de sectie "Hardloopvolume en blessurepreventie"). Omdat lopen een minutenbudget heeft en geen dag-TSS, begrenst de planner een vast loopformat op de belasting die het slot zonder bibliotheek kreeg, plus dezelfde tien procent. Het niveau per energiesysteem wordt voor lopen apart bijgehouden van de fiets (keuze): een gehaalde drempelrit zegt weinig over de mechanische belastbaarheid bij lopen.

## Concurrent training: fietsen en krachttraining combineren

Deze sectie legt uit; de getallen staan in het regelregister (docs/canon/regels/INT.json). Hickson beschreef in 1980 dat kracht en duur elkaar kunnen hinderen. Sindsdien is duidelijk dat het effect klein is. Schumann et al. (2022) vonden over 43 studies geen verschil in maximale kracht en spiergroei, en een kleine rem op explosieve kracht (INT-01). De bekende verklaring, AMPK dat mTOR remt, verklaart een effect dat over programma's van weken nauwelijks te meten is.

Er blijven twee nuances. Bij Petré et al. (2021) hadden getrainde sporters wel minder beenkracht, vooral als kracht en duur in dezelfde sessie vielen, al leunt dat laatste grotendeels op één studie. Huiberts et al. (2024) vonden het verschil bij mannen en niet bij vrouwen, en juist geen verschil naar trainingsstatus. Die onzekerheid is de reden dat PeakForm sessies uit elkaar houdt en niemand kracht afraadt.

Lopen weegt zwaarder dan fietsen (INT-02). De richting komt uit Wilson et al. (2012) en uit Lundberg et al. (2022), op spiervezelniveau en met maar drie loopstudies. Schumann et al. (2022) zagen geen verschil tussen fietsen en lopen. Het gewicht zelf is een schatting, en de planner neemt er geen beslissing mee.

De tijd ertussen doet er wel toe. Robineau et al. (2016) lieten rugbyers kracht en duur combineren met nul, zes of 24 uur ertussen. Direct na elkaar gaf de minste krachtwinst; hun advies is minstens zes uur. Daar komen de ondergrens en de voorkeur van 24 uur tussen lopen en benen vandaan (INT-03), en ook de zes uur waarin een rit vóór de benen rustig blijft (INT-04). Het is één studie, dus geen harde grens.

Op één dag gaat het hoofddoel voor, met zes uur ertussen (INT-05). Moet het in één sessie, dan geeft kracht eerst meer beenkracht (Eddens et al., 2018) en verandert er voor de conditie niets. Past niet alles in de week, dan wijkt het onderdeel dat ondersteunt: bij een duurdoel gaat kracht terug naar één training, bij een krachtdoel vervalt eerst duur (INT-13). Eén training per week op het gewone gewicht houdt de winst vast (Rønnestad et al., 2010).

Voor een duursporter is kracht de moeite waard. Fietsers en lopers presteerden er iets beter door (Llanos-Lagos et al., 2024 en 2025), met meestal twee zware sessies per week in de opbouw. Daarom twee beensessies in basis en opbouw en één vanaf de piek (INT-11), elk licht genoeg om de harde duursessies niet te raken (INT-12). Dat kracht loopblessures voorkomt is niet aangetoond (Wu et al., 2024); dat belooft PeakForm dus niet (INT-14).

Is kracht het hoofddoel, dan blijft duur op behoudsniveau: twee sessies per week, hoogstens één hard (INT-15). Wie wil dat de duur wel groeit, kiest een duurdoel met kracht ernaast.

---

## Beenbelasting uit krachttraining en het fietsplafond

Niet elke beendag is even zwaar. Hoe lang een krachtsessie doorwerkt hangt af van de oefeningen, het aantal harde sets en hoe dicht die bij falen eindigen. Doma en Deakin (2014) vonden zes uur na een zware sessie een kortere tijd tot uitputting boven de drempel, terwijl een lichte sessie niets deed en rustig lopen even zuinig bleef. Hard werk lijdt dus, Z2 nauwelijks. Tot falen trainen verlengt het herstel met 24 tot 48 uur (Morán-Navarro et al., 2017).

PeakForm berekent daarom per krachtsessie een beenbelastingsscore uit de echte Hevy-oefeningen: werksets op beenspieren maal spiergewicht, oefening en RPE (INT-06). Vrije meergewrichtsoefeningen op lange spierlengte, zoals squat, deadlift, lunge en Nordic, tellen het zwaarst; daarna geleide oefeningen, eengewrichtsoefeningen en kuiten. Warming-ups tellen niet mee en tonnage evenmin, omdat kilo's tussen oefeningen niet vergelijkbaar zijn. Voor een geplande sessie zonder oefeningen schat PeakForm de score uit de eigen recente sessies met dezelfde routine, workoutnaam of split. Kiest de atleet zelf een workout uit Hevy, dan telt die op zijn laatste keren, ook als die langer dan zes weken geleden zijn, en bepaalt de score of het een beensessie is; de naam van de workout doet dat nooit.

De score bepaalt hoe lang op de fiets alleen Z2 en daarna hoogstens Z3 mag, vanaf de start van de krachtsessie (INT-07). Een lichte sessie beperkt niets. De factoren en de uren zijn schattingen, waarschijnlijk aan de voorzichtige kant: bij tien fietsers was de tijdrit 24 en 48 uur na twaalf zware beensets niet aantoonbaar langzamer, hoewel hun benen duidelijk pijn deden (Devantier-Thomas et al., 2024). Het plafond beschermt de kwaliteit van de harde rit, niet de gezondheid.

Lopers hebben er meer last van. Na een zware beensessie hielden lopers zonder krachtervaring het 24 en 48 uur later duidelijk korter vol, ook bij de derde keer nog (Doma et al., 2017). Voor lopen gelden daarom dezelfde uren, met minstens zes uur rust ertussen (INT-08). Een niet-lichte beensessie valt nooit binnen 48 uur vóór de lange rit of loop (INT-09).

---

## Hardlopen: het intensiteitsanker

Alles wat op de fiets aan FTP hangt, hangt bij hardlopen aan een anker dat je apart moet bepalen. Zonder dat anker is er geen zone, geen IF en geen rTSS, en valt de belastingsberekening terug op hartslag. Er zijn drie kandidaten en ze zijn niet gelijkwaardig.

Drempeltempo, ook wel threshold pace of rFTPa, is het tempo dat je ongeveer een uur kunt volhouden. Je bepaalt het met een solo tijdrit van 30 minuten op vlak parcours of baan, na een inloop van een kwartier met enkele versnellingen, waarbij het gemiddelde tempo over de volle 30 minuten je drempeltempo benadert. De variant uit het 80/20-raamwerk gebruikt 20 minuten en neemt daar 95 procent van, precies zoals de fiets-FTP-test. Prestaties over 30 tot 60 minuten correleren het sterkst met de lactaatdrempel uit het lab, en voor niet-elite lopers ligt het drempeltempo dicht bij het tempo van een halve marathon of vijftien kilometer. Wie geen test wil doen kan het afleiden uit een recente wedstrijd van 5 km tot en met de halve marathon (LOP-08). De formule van Riegel is daarvoor goed geijkt bij recreatieve lopers, maar voorspelt de marathon bij de helft van hen minstens tien minuten te snel (Vickers en Vertosick, 2016), dus een marathontijd telt niet mee. Het is direct meetbaar, onafhankelijk van hitte en hydratatie, en werkt op elk niveau. Dit is het primaire anker van PeakForm.

Critical speed is fysiologisch beter gedefinieerd dan drempeltempo, want het markeert de grens tussen het zware en het extreem zware domein in plaats van een prestatieproxy. Je bepaalt het met drie tot vijf maximale tijdritten over verschillende afstanden en een lineaire regressie van afstand tegen tijd, of met een drie minuten all-out test waarbij de gemiddelde snelheid over de laatste 30 seconden de critical speed is. De prijs is dat je meerdere maximale inspanningen moet leveren, wat het ongeschikt maakt als standaard voor beginners. Het is een optionele geavanceerde laag, geen vervanging van het drempeltempo.

Lactaatdrempel-hartslag is de terugval. Je meet het in dezelfde 30 minuten tijdrit, waarbij het gemiddelde over de laatste 20 minuten je LTHR is. Het voordeel is dat LTHR over een seizoen nauwelijks verschuift terwijl het tempo op die hartslag wel verbetert, wat het bruikbaar maakt als validatie. Het nadeel is dat hartslag traag reageert bij korte intervallen en gevoelig is voor hitte, hydratatie, slaap en cafeïne, en dat hij binnen enkele slagen per minuut afwijkt van buiten. Voor sturing op lage intensiteit en voor decoupling is LTHR uitstekend; voor korte harde blokken is hij ongeschikt.

Zonder drempeltempo hoort er toch een plan te zijn (LOP-07). Alle lopen zijn dan rustig en op gevoel: je kunt in hele zinnen praten. Dat is een bruikbare grens, want comfortabel praten ligt onder de eerste drempel, en tien weken trainen op praattempo gaf in een gerandomiseerde studie evenveel VO2max-winst als trainen op hartslagreserve (Porcari et al., 2018; op een ergometer, bij jonge volwassenen). Tempo-, drempel- en VO2max-sessies wachten tot het anker er is.

PeakForm slaat het drempeltempo op in seconden per kilometer. De drempelsnelheid volgt daaruit als duizend gedeeld door het drempeltempo, en die snelheid is voor hardlopen wat FTP voor de fiets is: als hij verkeerd staat, is alles wat eruit volgt verkeerd. Herhaal de test elke vier tot zes weken, en houd baan en weg gescheiden van trail, want ondergrond en hoogte verschuiven de waarde.

---

## Hardloopzones en de koppeling met de fietsanalyse

De zones voor hardlopen zijn uitgedrukt als percentage van de drempelsnelheid, in dezelfde vijf-zone-structuur als de fiets, plus een zesde zone voor herhalingswerk boven het aerobe domein. De grenzen zijn afgeleid van Daniels' banden in procenten van de snelheid bij VO2max, omgerekend met de drempel op ongeveer 88 procent van die snelheid als honderd-procent-anker, en gekruist met de gepubliceerde bandbreedtes van Friel en TrainingPeaks.

| Zone | Naam | Percentage drempelsnelheid | Daniels | Seiler-band |
|---|---|---|---|---|
| Z1 | Herstel | onder 72% | E traag | laag |
| Z2 | Duur | 72 tot 83% | E tot M | laag |
| Z3 | Tempo/marathon | 83 tot 95% | M tot lage T | matig |
| Z4 | Drempel | 95 tot 102% | T | matig tot hoog |
| Z5 | VO2max | 102 tot 114% | I | hoog |
| Z6 | Herhaling | boven 114% | R | hoog |

De koppeling met het Seiler-drie-zone-model is wat hardlopen en fietsen in één trainingsintensiteitsverdeling laat vallen. Zonder die koppeling zou je twee onvergelijkbare zonestelsels naast elkaar hebben en zou de vraag of een week polarized of pyramidaal is niet te beantwoorden zijn zodra er gelopen wordt. De veldankers komen uit een studie onder 1411 duurlopers: de eerste drempel ligt op ongeveer 74 procent van de snelheid bij VO2peak met een spreiding van ruim vijf procent, de tweede op ongeveer 88 procent met een spreiding van vier procent. Vertaald naar drempelsnelheid vallen Z1 en Z2 in de lage Seiler-band, valt Z3 met de onderkant van Z4 in de matige band, en vallen de bovenkant van Z4, Z5 en Z6 in de hoge band. Dat is dezelfde logica als bij de fiets, waar Z1 en Z2 laag zijn, Z3 en sweetspot matig, en de bovenkant van Z4 met Z5 hoog. Loop-TSS en fiets-TSS blijven daarmee optelbaar binnen de intensiteitsverdeling, in tegenstelling tot krachtbelasting, die op het Foster-kanaal blijft en nooit bij Coggan-TSS wordt opgeteld.

---

## Hardloopbelasting: rTSS, NGP en decoupling

De belastingsformule (LOP-01) is identiek aan die van de fiets. Ze is bruikbaar maar niet bewezen beter dan hartslag of ervaren zwaarte: bij zeven getrainde lopers pasten rTSS, TRIMP en sessie-RPE ongeveer even goed op de prestatie (Wallace et al., 2014). rTSS is de duur in uren maal de intensiteitsfactor in het kwadraat maal honderd, waarbij de intensiteitsfactor de genormaliseerde hellinggecorrigeerde snelheid gedeeld door de drempelsnelheid is. Een uur precies op drempeltempo geeft honderd, net als een uur op FTP.

De coëfficiënten zijn echter niet die van de fiets, en dat is de belangrijkste val in dit hoofdstuk. Bij de fiets is IF een fractie van drempelvermogen, bij hardlopen een fractie van drempelsnelheid. Vermogensratio's comprimeren veel sterker dan snelheidsratio's: fiets-Z1 zit op de helft van FTP, terwijl rustig hardlopen op 72 tot 84 procent van de drempelsnelheid zit. Wie de fietstabel kopieert onderschat loop-rTSS structureel. Dat is niet alleen rekenkundig fout maar ook fysiologisch, want rustig hardlopen kost metabool en mechanisch meer dan rustig fietsen en hoort dus terecht meer belasting per uur op te bouwen.

| Zone | IF voor planning | rTSS per uur |
|---|---|---|
| Z1 Herstel | 0.70 | 49 |
| Z2 Duur | 0.78 | 61 |
| Z3 Tempo | 0.90 | 81 |
| Z4 Drempel | 1.00 | 100 |
| Z5 VO2max | 1.10 | 121 |
| Z6 Herhaling | 1.20 | 144 |

Deze coëfficiënten zijn een afgeleide synthese, geen gepubliceerde tabel. Daniels publiceert banden in procenten van de snelheid bij VO2max, TrainingPeaks en Friel publiceren IF-bandbreedtes per sessietype, en de 80/20-pace-percentages zijn deels niet openbaar. De middens hierboven zijn conservatief gekozen zodat geplande belasting reproduceerbaar is, en ze zijn gevoelig voor het gekozen drempelanker: verschuif de drempel van 88 naar 86 procent van de snelheid bij VO2max en Z5 en Z6 schuiven enkele procenten mee. Behandel ze als kalibreerbare parameters, niet als natuurconstanten, en toets ze tegen echte data zodra er genoeg loopsessies zijn.

De hellingcorrectie rust op Minetti et al. (2002), die de energiekost van hardlopen maten op hellingen van min 45 tot plus 45 procent. Op vlak terrein kost hardlopen ongeveer 3,40 joule per kilogram per meter, onafhankelijk van de snelheid. Bergop loopt dat op tot bijna 19 joule bij 45 procent stijging. Bergaf daalt het naar een minimum van ongeveer 1,73 joule rond min 20 procent, om daarna weer te stijgen tot 3,92 joule bij min 45 procent, omdat het excentrisch remmen dan zelf energie kost. Dat niet-lineaire verband met een minimum rond min tien tot min twintig procent is de juiste basis voor grade adjustment, en het is precies de reden waarom een vlakke correctiefactor per hoogtemeter niet werkt. Op technisch of zeer steil terrein wordt de genormaliseerde snelheid onbetrouwbaar en is terugvallen op hartslagbelasting verstandiger.

Aerobic decoupling voor hardlopen is de tegenhanger van Pw:HR op de fiets en heet Pa:HR. Je vergelijkt de efficiëntiefactor, genormaliseerde snelheid gedeeld door hartslag, tussen de eerste en de tweede helft van een gelijkmatige aerobe duurloop. De grenzen en de minimale duur staan in LOP-10. Ze komen uit de coachingpraktijk (Friel, 2008), niet uit onderzoek. Wel onderzocht is dat marathonlopers met weinig ontkoppeling dichter bij hun critical speed lopen (Smyth et al., 2022). Een hoge waarde kan een te harde start, te weinig basis, hitte of vochttekort betekenen. PeakForm toont ontkoppeling als trend en laat er geen fase of sessie van afhangen; de fase volgt uit PER-01.

---

## Critical speed en D'

Critical speed en D' zijn voor hardlopen wat critical power en W' voor de fiets zijn. Critical speed is de asymptoot van het verband tussen snelheid en volhoudtijd, D' is de eindige afstandscapaciteit boven die snelheid, uitgedrukt in meters. Je fit ze met een lineaire regressie van afstand tegen tijd over drie tot vijf maximale inspanningen tussen ongeveer twee en vijftien minuten: de helling is critical speed, het snijpunt is D'. Voor getrainde lopers ligt D' typisch tussen 150 en 450 meter, waarbij snelheidstypes hoger zitten en marathonspecialisten lager maar met een hogere critical speed. Duurtraining verhoogt critical speed en verlaagt D'.

Twee waarschuwingen. De drie minuten all-out test is valide voor critical speed maar niet voor D': de meetfout op D' uit die test is groter dan tien procent, dus wie D' serieus wil gebruiken moet meerdere tijdritten doen. En de interpretatie van D' als zuivere anaerobe energievoorraad is empirisch weerlegd, want extra zuurstof verhoogt zowel critical speed als D'. Behandel D' als een capaciteitsparameter van het model, niet als een fysiologisch potje.

Voor wedstrijdvoorspelling, intervalvoorschriften en balansbewaking tijdens de sessie is het model uitstekend, maar het is een laag voor gevorderden. Voor beginners is het te belastend en levert het te weinig op om de testkosten te rechtvaardigen.

---

## Excentrische belasting en spierschade

Bergaf lopen is anders dan fietsen of vlak lopen: de spier verlengt terwijl hij remt. Dat geeft spierpijn en krachtverlies. Bontemps et al. (2020) vatten samen dat de kniestrekkers direct na een afdaling 14 tot 55 procent zwakker zijn, dat getrainde lopers na ongeveer 72 uur hersteld zijn en ongetrainde na 96 uur nog niet. Die proeven duurden meestal 40 minuten op een steile helling, veel zwaarder dan een gewone heuvelloop.

Eén eerdere afdaling beschermt tegen de volgende. Geleidelijk wennen is dus de beste bescherming, en afdalingen helemaal mijden is niet nodig. PeakForm telt die gewenning niet mee.

PeakForm zet een vlag bij veel dalingsmeters of veel tijd in Z4 en Z5, en laat een beensessie dan 48 uur wachten (INT-10). De grenzen zijn eigen keuzes; de literatuur geeft geen drempel in meters. Na een echt zware afdaling is 48 uur te kort, en daarom zegt de melding dat zware benen een reden zijn om een dag te schuiven.

---

## Hardloopvolume en blessurepreventie

De regels staan in het register, LOP-02 tot en met LOP-06, LOP-15 tot en met LOP-17, LOP-21 en LOP-22. Geen ervan is hard: over blessures bij hardlopen is veel onderzocht en weinig vastgesteld. Een systematische review van 36 prospectieve studies noemt het bewijs over frequentie, volume, duur en intensiteit tegenstrijdig (Fredette et al., 2022).

Het sterkste signaal is de sprong in één loop (LOP-04). In een cohort van 5205 lopers gaf een loop die meer dan tien procent langer was dan de langste van de laatste dertig dagen duidelijk meer overbelastingsblessures, met het hoogste risico bij een verdubbeling (Frandsen et al., 2025). Het blijft één observationele studie, bij lopers met mediaan ruim negen jaar ervaring. PeakForm begrenst daar de lange loop op en waarschuwt bij een grotere sprong.

De tienprocentregel voor het weektotaal (LOP-02) is een vuistregel. Beginners die met ongeveer tien procent per week opbouwden hadden evenveel blessures als beginners die met ongeveer 24 procent opbouwden (Buist et al., 2008), en bij Nielsen et al. (2014) begon een niet-significant signaal pas boven dertig procent. We houden de regel aan omdat een beter getal ontbreekt en rustig opbouwen weinig kost, niet omdat hij beschermt. Het ijkpunt is de zwaarste van de laatste weken en niet de vorige week, zodat een herstelweek de opbouw niet terugzet (LOP-03).

Een vaste bovengrens voor het weektotaal is er niet (LOP-22). Is lopen de hoofdsport, dan bouwt het plan op tot vier loopdagen en drie uur per week, maar wie structureel meer loopt houdt zijn eigen dagen en minuten. Met een doel langer dan ongeveer tien kilometer groeit de week door tot 64 kilometer. In twee cohorten uit 1989 hadden lopers boven die afstand vaker een blessure, terwijl meer kilometers juist samengingen met minder knieblessures (van Gent et al., 2007); nieuwere studies spreken elkaar tegen. Daarom stopt PeakForm daar met laten groeien en brengt het niemand terug. Dat snellere marathonlopers veel meer en vooral rustig lopen (Muniz-Pumares et al., 2024) is een verband en geen bewijs dat meer lopen iedereen sneller maakt.

De acute-chronische belastingsratio van Gabbett is bij lopers geen goede stuurknop (LOP-05). In dezelfde studie van Frandsen et al. voorspelde hij geen hoger risico, het verband liep zelfs andersom, en Impellizzeri et al. (2020) laten zien dat de verhouding statistisch gebrekkig is. PeakForm gebruikt hem hooguit voor een melding.

Volume en intensiteit gaan niet in dezelfde week omhoog (LOP-17). Dat is voorzichtigheid: opbouwen via intensiteit of via volume gaf evenveel blessures (Ramskov et al., 2018), en beide tegelijk is niet getest.

Een extra loopdag telt anders dan een langere loop (LOP-15). Bij weinig loopminuten is een tweede of derde dag in procenten altijd een grote stap, terwijl de afzonderlijke lopen kort blijven. Daarom komt er een korte rustige loop bij en blijft het weektotaal daarna even staan. Wie een maand of langer niet liep begint korter dan voorheen (LOP-16), en wie het afgelopen jaar een loopblessure had krijgt het advies trager op te bouwen (LOP-21), omdat een eerdere blessure de sterkste voorspeller van een nieuwe is (van Poppel et al., 2021).

---

## Beginnen met hardlopen

Een beginnende loper is iemand die het afgelopen jaar nauwelijks liep, hoe fit hij verder ook is (LOP-11). Een sterke fietser heeft de conditie om een uur te lopen, maar niet de pezen en botten. Het niveau uit PER-12, dat op CTL rust, zegt hier dus niets over.

Beginners lopen volgens een vast schema van lopen en wandelen (LOP-12), afgeleid van Couch to 5K. Dat programma springt halverwege binnen een week van vijf naar twintig minuten aaneengesloten, en juist daar haken mensen af: in een Britse studie rondde 27 procent van de 110 deelnemers het af (Relph et al., 2023). Ons schema neemt een extra stap, houdt de training binnen een week gelijk en laat een stap herhalen als hij niet lukt. Het totaal aan loopminuten ligt tussen de twee schema's die Buist et al. (2008) vergeleken. Reken ook dan op een blessurekans van ongeveer een op vijf; geen onderzocht schema bracht die omlaag.

Wandelpauzes zijn er alleen voor wie net begint, en niet in een week waarin al lang aaneen gelopen wordt (LOP-13, besluit van Pieter). Wie al loopt krijgt korte rustige lopen in plaats van wandelpauzes.

Drie loopdagen is het advies, één mag (LOP-14). Bij weinig conditie helpt twee keer per week al (Wenger en Bell, 1986); één keer per week gaf in een kleine studie vrijwel geen vooruitgang (Lenk et al., 2025).

Intensiteit komt later. Eerst een paar weken aaneengesloten lopen, dan enkele korte versnellingen op gevoel (LOP-18), en pas met een drempeltempo en genoeg loopminuten echt tempo- en drempelwerk (LOP-19). Bij beginners ging een week met een hogere ervaren zwaarte samen met meer blessures (Kluitenberg et al., 2016). Hoe lang het tot een doel duurt volgt uit de langste loop van nu en de sprongregel, niet uit een vaste toeslag per niveau (LOP-20).

De week zelf is eenvoudig: hoogstens één kwaliteitsloop, op afstand van de lange loop, en de rest rustig (LOP-09). Eén loop is duidelijk de langste. Zijn alle loopjes even lang, dan groeit er geen enkele naar het doel. Binnen het beginnersschema geldt dat niet, en daar is ook geen herstelweek (LOP-12): de stappen zijn klein en een week herhalen doet hetzelfde. Is een wedstrijddatum te krap, dan laat PeakForm kiezen tussen een latere datum, een kortere afstand die wel past, of toch doorgaan (LOP-20).

---

## Beginnen met fietsen

Deze sectie legt uit; de getallen staan in het regelregister (docs/canon/regels/FIE.json). Fietsen geeft geen schokbelasting. De loopregels over sprongen en tien procent per week gelden hier dus niet, en iemand met een goede conditie kan sneller instappen. Wat wel tijd kost is wennen aan duur en houding: nek, knieën en zitvlak zijn de plekken waar recreatieve fietsers het vaakst last van krijgen (Wilber et al., 1995).

Een beginnende fietser reed het afgelopen jaar minder dan twaalf keer (FIE-01). Hij volgt acht weken lang een vast schema van drie rustige ritten, van drie keer een half uur naar drie uur per week met een lange rit van anderhalf uur (FIE-02). De basis is het HERITAGE-onderzoek, waarin ongetrainde volwassenen drie keer per week fietsten, 742 van de 855 het afmaakten en de VO2max gemiddeld 17 procent steeg (Sarzynski et al., 2022). Wie al genoeg aan een andere duursport doet, stapt halverwege in.

Drie ritten per week is het advies, één mag (FIE-09). In een studie met ongetrainde mannen gaf één uur per week vrijwel geen winst en vier of vijf uur bij iedereen (Montero en Lundby, 2017). Meer dagen betekende daar ook meer minuten, dus hoeveel aan de frequentie ligt is niet te zeggen. Extra dagen beginnen kort en rustig (FIE-10).

Voor de groei per week en van de langste rit bestaat bij fietsers geen goed onderzoek. De grenzen zijn daarom keuzes naar gangbare schema's: hoogstens vijftien procent of een half uur per week erbij (FIE-05) en de langste rit hoogstens een half uur langer (FIE-06). Ze gelden op niveau novice, omdat het CTL-plafond (PER-07) daar te veel toelaat: bij een CTL van nul vraagt het al ruim vier uur in de eerste week.

De eerste intervallen komen na vier weken, op gevoel (FIE-07). Voor de conditie zou eerder kunnen: ongetrainde mannen deden sprints vanaf week één (Gillen et al., 2016). We wachten omdat een eerste zware spinningles in zeldzame gevallen ernstige spierafbraak geeft (Masuda et al., 2022). Sessies met wattdoel vragen een bekende FTP en genoeg fietsminuten (FIE-08).

Zonder FTP stuurt de app op praattempo en minuten, nooit op een aangenomen waarde (FIE-03). Als FTP telt een 20-minutentest, een ramptest of gemeten vermogen uit ritten (FIE-04). De 20-minutentest is bij minder getrainde fietsers eerder te laag dan te hoog (Valenzuela et al., 2018); de 75 procent van de ramptest is praktijk zonder gevonden studie. Binnen valt hetzelfde vermogen vaak zwaarder (FIE-13).

Na een maand of langer zonder fietsen begint de atleet korter en met een lagere FTP (FIE-11). Hoe lang het tot een doel duurt volgt uit de langste rit van nu, met een minimum per afstand (FIE-12). Bij klachten groeit de week niet en is de afstelling het eerste om na te kijken (FIE-14).

---

## Intensiteitsverdeling en periodisering per atleetsituatie

Er is geen verdeling die voor iedereen optimaal is, en dat is geen zwakte van de theorie maar de kern ervan. Wat PeakForm moet garanderen is dat er voor elke atleetsituatie een passende, onderbouwde aanpak beschikbaar is, en dat de verdeling meebeweegt met tijdsbudget, niveau, doeltype en de vraag welke discipline prioriteit heeft.

De harde bewijzen liggen als volgt. Stöggl en Sperlich lieten in 2014 in een gerandomiseerde studie onder 48 goedgetrainde atleten over negen weken zien dat een gepolariseerde verdeling de grootste winst gaf, met bijna twaalf procent hogere VO2peak en ruim zeventien procent langere tijd tot uitputting, terwijl drempeltraining en puur hoog volume geen verdere winst opleverden bij deze groep. Kenneally en collega's vonden in hun reviews dat goedgetrainde en elite midden- en langeafstandslopers overwegend pyramidaal trainen, met veel werk in de lage band, minder in de matige en weinig in de hoge, en dat de verdeling richting het wedstrijdseizoen polariseert. Bij marathonlopers is pyramidaal dominant, en de prevalentie stijgt met het niveau. Muñoz en Seiler vonden bij recreatieve lopers over tien weken vijf procent verbetering op tien kilometer bij een gepolariseerde verdeling tegen 3,5 procent bij drempeltraining, en in de subgroep die de verdeling ook echt uitvoerde liep dat verschil op naar zeven tegen 1,6 procent.

De stand van het bewijs is sindsdien verschoven, en het register (PER-15) volgt die stand. De meta-analyse op individuele deelnemers van Rosenblat et al. (2025) vindt geen verschil tussen polarized en pyramidaal op VO2max of tijdrit, maar wel een niveau-effect: wedstrijdatleten winnen meer met polarized, recreanten met pyramidaal. Oliveira et al. (2024) vinden het voordeel van polarized alleen bij hoog getrainden en bij interventies korter dan twaalf weken. Het verschil bij Muñoz en Seiler was niet significant, en Festa et al. (2020) vonden bij recreatieve lopers op drie tot vier uur per week gelijke winst met een drempelgerichte verdeling in minder tijd. Voor fietsers onder zes uur per week bestaat geen gecontroleerde studie; Neal et al. (2013) vonden bij zes tot zevenenhalf uur juist meer winst met polarized dan met drempelwerk. De takken van PER-15 die daarmee op gespannen voet staan, zijn als open punt vastgelegd in PROGRESS.md.

Daaruit volgen de profielen die PeakForm hanteert (PER-15), met de onderhoudsdosis in PER-20 en PER-21. De uren-as is disciplinespecifiek: voor fietsen levert een laag tijdsbudget te weinig absolute uren in de lage band op om te polariseren, voor hardlopen wijst Muñoz en Seiler juist het omgekeerde uit, omdat recreatieve lopers op laag volume net de grootste relatieve winst boeken met een gepolariseerde in plaats van een drempelgerichte verdeling. Wie weinig tijd heeft, ongeveer vier tot zes uur per week, kan zich op de fiets strikt polariseren niet veroorloven omdat de lage band dan te weinig absolute uren oplevert; een pyramidale of licht drempelgerichte verdeling is dan efficiënter. Wie twaalf uur of meer traint, bouwt pyramidaal in de basisfase en polariseert in de buildfase, met ongeveer tachtig procent in de lage band. Voor een beginner is de verdeling ondergeschikt aan consistentie en geleidelijke volumeopbouw, en is interferentie verwaarloosbaar of zelfs versterkend. Voor vijf en tien kilometer verschuift het accent naar Z4 en Z5, voor de halve en hele marathon naar de matige band met marathon- en drempelwerk. Wie hardloopt als tweede sport naast de fiets houdt het loopvolume laag met een hoog aandeel in de lage band en enkele gerichte kwaliteitssessies, precies om de excentrische belasting en de interferentie met kracht te beperken.

De onderhoudsdosis verdient aparte aandacht, want die maakt combineren mogelijk. Spiering en collega's lieten in 2021 zien dat duurprestatie tot ongeveer vijftien weken te behouden is met twee sessies per week of een volumereductie van een derde tot twee derde, en kracht tot ongeveer 32 weken met één sessie per week, mits in beide gevallen de intensiteit of de relatieve belasting behouden blijft. Intensiteit is de variabele die je nooit weggooit; volume en frequentie zijn onderhandelbaar. Dat is de sleutel voor iedere atleet die drie disciplines in een beperkte week moet passen, en het is de reden waarom een onderhoudsblok geen verkapte rustperiode is.

---

## Macrodoelen bij concurrent training

PeakForm stelt per dag vier voedingsdoelen: energie, eiwit, vet en koolhydraten. Het kcal-doel stelt de atleet voorlopig zelf in; PeakForm berekent nog geen verbruik of energiebalans. De drie macrodoelen volgen deterministisch uit dat kcal-doel en de meest recente weging, met 4 kcal per gram eiwit en koolhydraat en 9 kcal per gram vet, zodat ze samen op het kcal-doel uitkomen (op hele grammen afgerond, dus hooguit enkele kcal ernaast).

Eiwit staat op 2,0 g per kg lichaamsgewicht per dag. Voor krachtbehoud en -opbouw is 1,6 g/kg het punt waarboven Morton et al. (2018) geen meetbare extra winst in vetvrije massa meer vonden, met 2,2 g/kg als bovengrens van hun betrouwbaarheidsinterval. Het ISSN-standpunt (Jäger et al., 2017) noemt 1,4 tot 2,0 g/kg voor de meeste sporters. Bij een energietekort, en een afvaltempo is in PeakForm een expliciet doel, ligt de behoefte hoger: Hector en Phillips (2018) adviseren 1,6 tot 2,4 g/kg om vetvrije massa te behouden tijdens gewichtsverlies, en Helms et al. (2014) komen voor krachtsporters in een tekort op 2,3 tot 3,1 g per kg vetvrije massa uit, wat bij een gangbaar vetpercentage in dezelfde orde valt. 2,0 g/kg ligt binnen al deze banden en valt samen met de volle score van het eiwitdeel in de Readiness Score. Zonder weging rekent PeakForm geen eiwitdoel en dus ook geen koolhydraatdoel uit; er wordt geen gewicht aangenomen.

Vet staat op 25% van het kcal-doel. Het gezamenlijke standpunt van de Academy of Nutrition and Dietetics, Dietitians of Canada en het ACSM (Thomas et al., 2016) noemt 20 tot 35% van de energie als passende vetinname voor sporters en raadt af structureel onder 20% te gaan, vanwege vetoplosbare vitamines, essentiële vetzuren en hormonale gevolgen. 25% laat marge boven die ondergrens en houdt zoveel mogelijk energie over voor koolhydraten.

Koolhydraten krijgen de rest. Dat is een bewuste keuze voor duur- en intervaltraining: koolhydraten zijn de brandstof voor intensiteit boven de eerste drempel, en hetzelfde standpunt (Thomas et al., 2016) koppelt de koolhydraatbehoefte aan trainingsvolume, van 3 tot 5 g/kg bij lage belasting tot 6 tot 10 g/kg bij een tot drie uur per dag matig tot intensief. PeakForm toont daarom ook het koolhydraatdoel in g/kg, zodat zichtbaar wordt wanneer een laag kcal-doel de brandstof voor zware dagen onder die banden duwt. Het rekent die banden nog niet als eis door; de band van de dag en de fueling per sessie staan onder Fueling rond sessies. Zijn eiwit en vet samen al groter dan het kcal-doel, dan wordt het koolhydraatdoel 0 en markeert PeakForm het doel als niet haalbaar in plaats van een negatieve waarde te verzinnen.

Deze doelen zijn de doelen van PeakForm. Een kookboek of voedingsapp kan eigen dagdoelen hebben; welke bron leidend is, wordt bij de koppeling besloten.

---

## Fueling rond sessies

Dit deel valt onder het regelregister, domein VOE (docs/canon/regels/VOE.json); de getallen staan daar, hier staat de uitleg. Het principe is fuel for the work required: koolhydraten volgen de sessie die op de dag staat in plaats van een vast gemiddelde. Voor een time-crunched atleet met concurrent training zijn de kwaliteitssessies schaars, dus die moeten gevoed zijn, terwijl het tekort voor een gewichtsdoel het makkelijkst valt op rust- en lichte dagen.

De dag krijgt een klasse op de geplande minuten fietsen en lopen (VOE-02) en daarmee een koolhydraatband in g per kg uit het gezamenlijke standpunt van ACSM, de Academy of Nutrition and Dietetics en Dietitians of Canada (VOE-01). Het kcal-doel van een trainingsdag is voorlopig het zelf ingestelde doel plus een deel van het geschatte sessieverbruik, volledig als koolhydraten (VOE-04); dat is een overbrugging tot het dagdoel uit inname en trendgewicht wordt afgeleid. Het verbruik zelf is een afleiding: fietsen via de mechanische arbeid uit doel-TSS, duur en FTP, lopen via afstand en lichaamsgewicht (VOE-03). Kracht krijgt geen verbruiksgetal, omdat elke schatting daar te onzeker is en het advies niet verandert.

Per sessie volgen vier adviezen. De klasse (licht, matig, kwaliteit, lang) volgt uit duur en zwaarste werkzone (VOE-05). Voor de sessie gaan koolhydraten naar het maaltijdmoment enkele uren ervoor, of naar een snack als geen moment in dat venster valt (VOE-06). Tijdens de sessie geldt de glijdende schaal van Jeukendrup, bijgewerkt door Podlogar en Wallis, met vocht als algemene band zonder natriumgetal zolang er geen zweettest is (VOE-07, VOE-08). Na de sessie is eiwit de kern, na kracht iets meer (VOE-09); snel koolhydraten bijvullen is alleen nodig als de volgende kwaliteitssessie dezelfde dag of nacht volgt, anders vullen gewone maaltijden de glycogeen binnen een dag aan (VOE-10). Op kracht- en zware dagen helpt caseïne voor het slapen de nachtelijke spiereiwitsynthese (VOE-11).

Wat tijdens een rit gegeten wordt telt mee in het dagtotaal. Daarvoor is er een maaltijdmoment tijdens training dat opengaat op dagen met een lange duursessie (VOE-12). Train-low (nuchter of sleep low) is een bestaande strategie voor lichte duursessies, maar PeakForm stelt het niet voor zolang de atleet het niet zelf aanzet, en nooit voor een kwaliteitssessie.

---

## Readiness Score

De readiness score in PeakForm is een samengestelde waarde van 0 tot 100 die probeert te beantwoorden: hoe klaar ben je om vandaag te trainen? Ze combineert zes componenten, elk met een eigen gewicht.

TSB (Training Stress Balance) vormt de kern. Een TSB van 0 is neutraal, positieve waarden zijn gunstig, sterk negatieve waarden duiden op accumulerende vermoeidheid. De component wordt genormaliseerd op een range van typische waarden voor de atleet.

ACWR (Acute:Chronic Workload Ratio) is de verhouding van ATL tot CTL. Een ACWR van 1.0 betekent dat je recent evenveel traint als je chronisch gewend bent. Waarden boven 1.3-1.5 zijn in de blessure-literatuur geassocieerd met verhoogd risico (Gabbett 2016), al zijn er statistische bezwaren tegen dit model aangedragen door Impellizzeri (2020). PeakForm gebruikt het als trendindicator, niet als absolute drempel.

Een ratio heeft een chronische basis nodig. Gabbett (2016) neemt daarvoor 3 tot 6 weken training; PeakForm geeft daarom pas na 28 dagen historie een ACWR en laat tot dan ook de TSB-vlag en de aftrek voor TSB, ACWR en loadSlope in de readiness weg. Ook daarna start de CTL nog te laag, omdat hij op nul begint en een tijdconstante van 42 dagen heeft: bij een volkomen gelijke belasting zou de ratio op dag 28 nog 2,0 zijn en op dag 42 nog 1,6. Tot 210 dagen historie (vijf tijdconstanten) deelt PeakForm ATL en CTL voor het oordeel daarom door het deel van het gemiddelde dat al data heeft gezien, 1 - e^(-n/tau). Dat is een rekenkundige correctie, geen onderzoeksbevinding. De getoonde CTL, ATL en TSB blijven de gewone waarden.

Monotony en loadSlope meten de variabiliteit van je trainingsbelasting over de afgelopen week respectievelijk de richting van je CTL-curve. Hoge monotony (weinig variatie in dagelijkse belasting) is geassocieerd met verhoogd overtrainingrisico (Foster 1998). Een stijgende CTL-curve zonder dalende periodes is een vroeg signaal van accumulerende vermoeidheid.

De nutrition-component (maximaal 8 punten) kijkt naar de laatste 7 kalenderdagen tot en met vandaag, niet naar de laatste 7 invoeren: een oude log mag een week zonder data niet maskeren. Een dag met minder dan 1500 gelogde kcal geldt als niet volledig gelogd en telt nergens als inname: niet in de gemiddelden, niet in de score en niet in het oordeel van de coach. Gemiddelden worden per volledig gelogde dag genomen en per macro alleen over de dagen waarop die macro is ingevuld. Zijn er minder dan 3 volledig gelogde dagen in het venster, dan is de score neutraal, geen lage; het systeem kan niet concluderen dat je slecht eet als er geen data is. Met voldoende data bestaat de score uit twee gelijke delen. Het eiwitdeel geeft het volle deel vanaf 2,0 g/kg lichaamsgewicht per dag en een gedeeltelijk deel vanaf 1,6 g/kg; 1,6 g/kg is het punt waarboven extra eiwit in de meta-analyse van Morton et al. (2018) geen meetbare extra vetvrije-massawinst meer gaf, en 2,0 g/kg is de bovenkant van de band van 1,4 tot 2,0 g/kg uit het ISSN-standpunt (Jäger et al., 2017). Het gewicht is de meest recente weging; zonder weging rekent het systeem geen g/kg uit en is het eiwitdeel neutraal. Het energiedeel gebruikt absolute ondergrenzen van 1500 en 1800 kcal per dag. De ondergrens van 1500 is dezelfde als de grens voor een volledige dag. Uit een lage dagsom is niet af te leiden of iemand weinig at of weinig logde; PeakForm kiest daarom voor neutraal en mist zo echte dagen onder 1500 kcal. De drempels zijn een plausibiliteitsvloer, geen oordeel over energiebalans of doelinname: ze schalen niet met gewicht of trainingsbelasting en hebben geen directe literatuurbasis.

SleepScore beoordeelt de slaap van de afgelopen nacht op basis van uren en subjectieve kwaliteit. Slaap is de sterkste enkelvoudige predictor van dagelijkse prestatie-bereidheid en verantwoordelijk voor 20% van de totale readiness.

StrengthFatigue is de meest experimentele component. Hij beoordeelt de belasting van je krachtsessies de afgelopen 48-72 uur op spiergroepniveau. De onderliggende ETL-formule (Estimated Training Load voor kracht) is een eigen construct zonder directe literatuurbasis, bedoeld als relatieve indicator. Interpreteer deze component als "zijn er spiergroepen die nog niet hersteld zijn", niet als absolute vermoeidheidswaarde.

---

## e1RM en krachtprogressie

Deze sectie legt uit; de getallen staan in het regelregister (docs/canon/regels/KRA.json). De 1RM is het gewicht dat je één keer kunt heffen. Steeds testen kost tijd en herstel, dus PeakForm schat hem uit gewone werksets met de formule van Epley (KRA-01).

Die schatting is goed tot en met tien herhalingen en daarna steeds minder. Reynolds et al. (2006) raden meer dan tien herhalingen af; vijf herhalingen voorspelden het best. Een eerdere versie van deze tekst nam boven de tien het gemiddelde met de formule van Brzycki, die dat zou goedmaken. Dat klopte niet: de twee zijn gelijk bij tien herhalingen en daarboven komt Brzycki juist hoger uit. Sets boven de tien tellen daarom niet voor de e1RM. De oefening telt ook: op 80 procent haalt men gemiddeld negen herhalingen bij bankdrukken en dertien op de leg press (Nuzzo et al., 2024). Vergelijk een e1RM alleen met dezelfde oefening.

Een gemeten 1RM schommelt vanzelf een paar procent (Grgic et al., 2020). Een kleiner verschil geldt als gelijk (KRA-02). Een verschil er net boven is nog geen bewijs van vooruitgang; daarvoor telt de trend over weken. Blijft een oefening drie maanden binnen die ruis, dan staat hij stil (KRA-03). Voor een beginner is dat een reden om iets te veranderen. Wie jaren traint mag het verwachten, want de winst vlakt na een tot twee jaar af (Steele et al., 2023).

---

## Weekvolume per spiergroep en progressie per sessie

Het aantal werksets per spiergroep per week is de bruikbaarste maat voor krachtvolume. Een set telt voor de hoofdspier heel en voor een meewerkende spier half (KRA-04), de telwijze die in de analyse van Pelland et al. het best paste.

Hoeveel sets genoeg is, hangt van het doel af. Voor spiermassa is de richtwaarde tien of meer per week (KRA-07). Het verband loopt geleidelijk op (Schoenfeld et al., 2017), dus tien is geen drempel. Een beginner start lager en groeit ernaartoe (KRA-26). Dat is een keuze voor wennen en haalbaarheid: ook beginners groeien meer van meer sets, maar vier per week is al genoeg voor meetbare groei (Pelland et al.). Past het doel niet in de gekozen tijd, dan volgt het plan die tijd, met een ondergrens en een eerlijke melding (KRA-27). Voor kracht als hoofddoel volstaan er minder (KRA-06), en als ondersteuning van een duursport nog minder (KRA-05). De app toont nu voor iedereen tien; dat verandert met CAN08a.

Progressie per sessie meet PeakForm op de zwaarste werkset per oefening. Het advies volgt dubbele progressie: eerst een herhaling erbij, en aan de bovenkant van het bereik de kleinste gewichtsstap (KRA-10). Meer herhalingen of meer gewicht gaf in een studie van acht weken vergelijkbare winst (Plotkin et al., 2022). Een beginner mag sneller omhoog dan iemand met ervaring (KRA-11). Drie keer dezelfde zwaarste set is stilstand, en die oefening krijgt dan voorrang.

Logt de atleet geen RPE, dan neemt PeakForm een vaste waarde aan, voor de benen iets hoger (KRA-22). Te laag schatten is daar de duurdere fout, want dan volgt een harde rit op vermoeide benen.

---

## Beginnen met kracht en hervatten

Deze sectie legt uit; de getallen staan in het regelregister (docs/canon/regels/KRA.json). Het krachtniveau volgt uit de maanden regelmatige krachttraining en staat los van het niveau in de duursport (KRA-12). Een sterke fietser kan een beginner in kracht zijn. Er bestaat geen gevalideerde grens; PeakForm kiest de voorzichtige kant.

Een beginner start twee weken bewust licht, met twee trainingen per week voor het hele lichaam, en bouwt daarna in twee weken op naar de gewone zwaarte (KRA-18). Dat kost weinig, want beginners worden al sterker met één training per week en lichte gewichten (Behm et al., 2024). Het voorkomt wel dagen spierpijn, en juist die zitten het lopen en fietsen in de weg. Een lichte eerste prikkel beschermt ongeveer twee weken tegen spierschade van een zwaardere (Chen et al., 2012).

Na drie weken of langer zonder kracht begint de atleet lichter (KRA-19). Oude kracht komt snel terug: na tien weken pauze waren kracht en spiermaat na ongeveer vijf weken weer terug, en aan het eind was er geen verschil met doortrainen (Halonen et al., 2024). De percentages van de herstart zijn eigen waarden.

---

## Kracht in de week: frequentie, indeling en zwaarte

Naast een duursport doet PeakForm twee krachttrainingen per week in de basis en de opbouw en één vanaf de piek (KRA-15). Dat is het patroon dat Rønnestad et al. (2010) bij getrainde fietsers gebruikten. Past er maar één, dan is dat genoeg om kracht vast te houden, en de app zegt dat een tweede meer oplevert (KRA-28). Is kracht of spiermassa het hoofddoel, dan hangt het aantal van het niveau af, van twee tot vier (KRA-17). Vaker trainen helpt vooral omdat er dan meer sets in de week passen; bij gelijk volume maakt het aantal dagen voor kracht niets aantoonbaars uit (Ralston et al., 2018).

Bij weinig trainingen is elke training voor het hele lichaam (KRA-13, KRA-14). Een split is niet beter of slechter bij gelijk volume (Ramos-Campo et al., 2024), maar bij twee trainingen valt er een spiergroep weg. Een training bevat altijd een kniebuiging, een heupbuiging, duwen en trekken, en minder sets als er minder tijd is (KRA-24).

Voor kracht zijn de sets zwaar en kort, met twee herhalingen over (KRA-08). Voor spiermassa maakt het gewicht weinig uit en telt hoe dicht de set bij falen eindigt (KRA-09). Zonder zware gewichten kan spiermassa dus even goed, maximale kracht minder (KRA-23). De schema's van PeakForm volgen deze regels; de oefeningen staan in docs/canon/workouts/kracht.json.

In een herstelweek van het duurplan halveren de krachtsets en blijft het gewicht gelijk (KRA-20). Zonder wedstrijd volgt na ongeveer vijf zware weken een lichtere (KRA-21). Dat laatste is wat krachtsporters doen, geen bewezen voordeel: een week helemaal stoppen gaf in een studie iets minder krachtwinst (Coleman et al., 2024). Vasthouden kost weinig: één training per week op hetzelfde gewicht met een derde van de sets, en vanaf 60 jaar twee (KRA-16).

Wie alleen kracht traint krijgt het advies om daarnaast te bewegen voor hart en bloedvaten (KRA-25). PeakForm plant dat niet ongevraagd in.

---

## W'bal en Critical Power

W'bal (uitgesproken als "W prime balance") is een real-time meting van je anaerobe capaciteitsstatus tijdens een fietsrit. Het model is ontwikkeld door Philip Skiba (2015) en is gebaseerd op het Critical Power model.

Critical Power (CP) is het hoogste vermogen dat je theoretisch onbeperkt lang kunt produceren zonder te falen. In de praktijk is het vergelijkbaar met maar iets lager dan FTP. W' (W prime) is je anaerobe werkcapaciteit: een beperkte hoeveelheid energie die beschikbaar is voor inspanning boven CP, gemeten in kilojoules.

Wanneer je boven CP rijdt, wordt W' aangesproken. Wanneer je onder CP rijdt, vult W' zich exponentieel aan met een tijdconstante die afhankelijk is van hoe ver je onder CP zit. Als W'bal nul bereikt, kun je geen vermogen meer produceren boven CP.

Voor een 40km tijdrit is W'bal relevant bij kortere klimmetjes, windstoten of startversnellingen. De wetenschap achter het model is solide voor inspanningen die CP/W' zuiver testen; bij echte ritten met variabel terrein en pace zijn er praktische beperkingen. Gebruik W'bal als indicator van anaerobe inspanning per rit, niet als absolute grens.

---

## Wat dit betekent voor je dagelijkse training

De theorie hierboven vertaalt zich naar een handvol praktische vuistregels die PeakForm in zijn aanbevelingen volgt.

CTL is je trainingsgewicht. Zoals je niet van 100 kilo naar 200 kilo bankdrukken gaat in een week, ga je niet van CTL 30 naar CTL 60 in een maand. Een stijging van 5-8 punten per week is de grens waarbinnen je structureel kunt opbouwen. Daarboven loop je risico op blessures, ziekte of burnout die je weken terugzetten.

Na ongeveer drie belastingsweken volgt een herstelweek, eerder als je herstel achterblijft. Niet omdat het gezellig is, maar omdat dat het moment is waarop je lichaam de trainingsadaptaties consolideert. Herstelweken weggooien om "door te trainen" levert minder adaptatie op, niet meer.

Intensiteit is een eindig goed. Elke harde sessie kost herstelcapaciteit. Sweetspot en drempelwerk zijn duurder dan zone 2, VO2max-intervallen zijn het duurst. Als je ook serieus aan kracht werkt, is er minder herstelcapaciteit beschikbaar voor hoge fietsintensiteit. Dit is geen reden om minder hard te trainen, maar wel een reden om de planning serieus te nemen.

Slaap is geen bonus. Het is de primaire herstelmodule. Een nacht van 6 uur in plaats van 8 uur verlaagt je readiness significant en compomitteert de trainingsrespons van de sessie die erop volgt. Geen supplement, strategie of extra trainingsvolume compenseert structureel slaaptekort.

De feedbacklus is het slimste onderdeel van het systeem. PeakForm weet niet hoe je je voelt, maar weet wel wat je hebt gedaan versus wat gepland stond, en past de rest van de week daarop aan. Dit maakt het plan adaptief: het reageert op realiteit in plaats van blind een schema te volgen dat vier weken geleden werd gegenereerd.

Het weekrapport op Coach maakt die lus zichtbaar. Het zet de laatste volle week (maandag tot en met zondag) tegen de week daarvoor: belasting als verschil in procent, uren per sport, sessies, naleving van het plan met dezelfde banden als de Week-tab, de intensiteitsverdeling van die week en het gemiddelde gewicht naast het doeltempo. Het leest ook de acties van het rapport van een eerdere week terug, zodat de coach kan zeggen of ze zijn uitgevoerd en wat dat deed. Een lopende week staat nooit tegen een volle week, om dezelfde reden als bij de coachkaart op Activiteiten. Eén week is een kort venster: een verschil van één week is een signaal om te duiden, geen trend. Het vergelijken van precies twee volle weken is een keuze van PeakForm, geen waarde uit de literatuur.

---

## Bronnen en literatuur

Banister, E.W. (1975). A systems model of training for athletic performance. *Australian Journal of Sports Medicine.*

Coggan, A., Allen, H. (2010). *Training and Racing with a Power Meter.* VeloPress.

Busso, T. (2003). Variable dose-response relationship between exercise training and performance. *Medicine & Science in Sports & Exercise.*

Seiler, S. (2010). What is best practice for training intensity and duration distribution in endurance athletes? *International Journal of Sports Physiology and Performance.*

Gabbett, T.J. (2016). The training-injury prevention paradox. *British Journal of Sports Medicine.*

Impellizzeri, F.M. et al. (2020). Internal and external training load: 15 years on. *International Journal of Sports Physiology and Performance.*

Bosquet, L. et al. (2007). Effects of tapering on performance: a meta-analysis. *Medicine & Science in Sports & Exercise.*

Friel, J. (2018). *The Cyclist's Training Bible* (5e druk). VeloPress. Hoofdstukken over seizoensplanning en A-, B- en C-wedstrijden.

Garthe, I. et al. (2011). Effect of two different weight-loss rates on body composition and strength and power-related performance in elite athletes. *International Journal of Sport Nutrition and Exercise Metabolism.*

Skiba, P.F. et al. (2015). Modeling the expenditure and reconstitution of work capacity above critical power. *Medicine & Science in Sports & Exercise.*

Hickson, R.C. (1980). Interference of strength development by simultaneously training for strength and endurance. *European Journal of Applied Physiology.*

Wilson, J.M. et al. (2012). Concurrent training: a meta-analysis examining interference of aerobic and resistance exercises. *Journal of Strength and Conditioning Research.*

Schumann, M. et al. (2022). Compatibility of concurrent aerobic and strength training for skeletal muscle size and function. *European Journal of Sport Science.*

Epley, B. (1985). Poundage chart. In: *Boyd Epley Workout.* Body Enterprises.

Morton, R.W. et al. (2018). A systematic review, meta-analysis and meta-regression of the effect of protein supplementation on resistance training-induced gains in muscle mass and strength in healthy adults. *British Journal of Sports Medicine.*

Jäger, R. et al. (2017). International Society of Sports Nutrition position stand: protein and exercise. *Journal of the International Society of Sports Nutrition.*

Hector, A.J. & Phillips, S.M. (2018). Protein recommendations for weight loss in elite athletes: a focus on body composition and performance. *International Journal of Sport Nutrition and Exercise Metabolism.*

Helms, E.R. et al. (2014). A systematic review of dietary protein during caloric restriction in resistance trained lean athletes: a case for higher intakes. *International Journal of Sport Nutrition and Exercise Metabolism.*

Thomas, D.T., Erdman, K.A., Burke, L.M. (2016). Position of the Academy of Nutrition and Dietetics, Dietitians of Canada, and the American College of Sports Medicine: nutrition and athletic performance. *Medicine & Science in Sports & Exercise.*

Foster, C. et al. (1998). A new approach to monitoring exercise training. *Journal of Strength and Conditioning Research.*

Friel, J. (2012). *The Cyclist's Training Bible.* VeloPress.

Daniels, J. (2013). *Daniels' Running Formula*, 3e editie. Human Kinetics.

Minetti, A.E. et al. (2002). Energy cost of walking and running at extreme uphill and downhill slopes. *Journal of Applied Physiology.*

McGregor, S. / TrainingPeaks. Normalized Graded Pace, running Training Stress Score en Intensity Factor.

Jones, A.M., Vanhatalo, A., Poole, D.C. Critical power en critical speed: het zware en extreem zware domein.

Vanhatalo, A., Doust, J.H., Burnley, M. (2007). Determination of critical power using a 3-min all-out cycling test. *Medicine & Science in Sports & Exercise.*

Doma, K. & Deakin, G.B. (2014). The acute effects intensity and volume of strength training on running performance. *European Journal of Sport Science.*

Morán-Navarro, R. et al. (2017). Time course of recovery following resistance training leading or not to failure. *European Journal of Applied Physiology.*

Devantier-Thomas, B. et al. (2024). The repeated bout effect of traditional resistance training on cycling efficiency and performance. *European Journal of Applied Physiology.*

Robineau, J. et al. (2016). Specific training effects of concurrent aerobic and strength exercises depend on recovery duration. *Journal of Strength and Conditioning Research.*

Regels in de domeinen INT en KRA verwijzen naar docs/canon/bibliografie.json, met DOI en controle. De belangrijkste daarvan:

Currier, B.S. et al. (2026). American College of Sports Medicine position stand. Resistance training prescription for muscle function, hypertrophy, and physical performance in healthy adults: an overview of reviews. *Medicine & Science in Sports & Exercise.*

Petré, H. et al. (2021). Development of maximal dynamic strength during concurrent resistance and endurance training in untrained, moderately trained, and trained individuals. *Sports Medicine.*

Huiberts, R.O. et al. (2024). Concurrent strength and endurance training: the impact of sex and training status. *Sports Medicine.*

Llanos-Lagos, C. et al. (2024, 2025). Strength training and performance in runners; heavy strength training in cyclists. *Sports Medicine; European Journal of Applied Physiology.*

Bontemps, B. et al. (2020). Downhill running: what are the effects and how can we adapt? *Sports Medicine.*

Reynolds, J.M. et al. (2006). Prediction of one repetition maximum strength from multiple repetition maximum testing and anthropometry. *Journal of Strength and Conditioning Research.*

Frandsen, J. et al. (2025). Single-session running distance spikes and injury risk (Garmin RunSafe). *British Journal of Sports Medicine.*

Stoggl, T. & Sperlich, B. (2014). Polarized training has greater impact on key endurance variables than threshold, high intensity, or high volume training. *Frontiers in Physiology.*

Kenneally, M., Casado, A., Santos-Concejero, J. (2018, 2022). Training intensity distribution en periodisering bij midden- en langeafstandslopers. *International Journal of Sports Physiology and Performance.*

Munoz, I., Seiler, S. et al. (2014). Does polarized training improve performance in recreational runners? *International Journal of Sports Physiology and Performance.*

Spiering, B.A., Mujika, I. et al. (2021). Maintaining physical performance: the minimal dose of exercise needed to preserve endurance and strength over time. *Journal of Strength and Conditioning Research.*

Fitzgerald, M. & Warden, D. (2014). *80/20 Running.* NAL / 80/20 Endurance.

Pubmed systematische review periodisering bij wielrenners: Lorenz, D.S. & Morrison, S. (2015); Varamenti, E.I. et al. (2023). *Journal of Strength and Conditioning Research.*

Pelland, J.C. et al. (2024). The resistance training dose response: meta-regressions exploring the effects of weekly volume and frequency on muscle hypertrophy and strength gain. *SportRxiv* (preprint).

Plotkin, D. et al. (2022). Progressive overload without progressing load? The effects of load or repetition progression on muscular adaptations. *PeerJ*, 10, e14142.

Ralston, G.W. et al. (2017). The effect of weekly set volume on strength gain: a meta-analysis. *Sports Medicine*, 47(12), 2585-2601.

Schoenfeld, B.J., Ogborn, D. & Krieger, J.W. (2017). Dose-response relationship between weekly resistance training volume and increases in muscle mass: a systematic review and meta-analysis. *Journal of Sports Sciences*, 35(11), 1073-1082.

Etxebarria, N., Ingham, S.A., Ferguson, R.A., Bentley, D.J., Pyne, D.B. (2019). Sprinting after having sprinted: prior high-intensity stochastic cycling impairs the winning strike for gold. *Frontiers in Physiology*, 10, 100.

Maunder, E., Seiler, S., Mildenhall, M.J., Kilding, A.E., Plews, D.J. (2021). The importance of 'durability' in the physiological profiling of endurance athletes. *Sports Medicine*, 51, 1619-1628.

Rønnestad, B.R., Hansen, E.A., Raastad, T. (2010). In-season strength maintenance training increases well-trained cyclists' performance. *European Journal of Applied Physiology*, 110, 1269-1282.

Helgerud, J., Høydal, K., Wang, E. et al. (2007). Aerobic high-intensity intervals improve VO2max more than moderate training. *Medicine & Science in Sports & Exercise*, 39(4), 665-671.

Seiler, S., Jøranson, K., Olesen, B.V., Hetlelid, K.J. (2013). Adaptations to aerobic interval training: interactive effects of exercise intensity and total work duration. *Scandinavian Journal of Medicine & Science in Sports*, 23(1), 74-83.

Wen, D., Utesch, T., Wu, J. et al. (2019). Effects of different protocols of high intensity interval training for VO2max improvements in adults: a meta-analysis of randomised controlled trials. *Journal of Science and Medicine in Sport*, 22(8), 941-947.

Rønnestad, B.R., Hansen, J., Nygaard, H., Lundby, C. (2020). Superior performance improvements in elite cyclists following short-interval vs effort-matched long-interval training. *Scandinavian Journal of Medicine & Science in Sports*, 30(5), 849-857.

Stepto, N.K., Hawley, J.A., Dennis, S.C., Hopkins, W.G. (1999). Effects of different interval-training programs on cycling time-trial performance. *Medicine & Science in Sports & Exercise*, 31(5), 736-741.

Laursen, P.B., Shing, C.M., Peake, J.M., Coombes, J.S., Jenkins, D.G. (2002). Interval training program optimization in highly trained endurance cyclists. *Medicine & Science in Sports & Exercise*, 34(11), 1801-1807.

Rønnestad, B.R., Hansen, J., Vegge, G., Tønnessen, E., Slettaløkken, G. (2015). Short intervals induce superior training adaptations compared with long intervals in cyclists: an effort-matched approach. *Scandinavian Journal of Medicine & Science in Sports*, 25(2), 143-151.

Bickel, C.S., Cross, J.M., Bamman, M.M. (2011). Exercise dosing to retain resistance training adaptations in young and older adults. *Medicine & Science in Sports & Exercise*, 43(7), 1177-1187.

Bangsbo, J. (2024). 10-20-30 exercise training improves fitness and health. *European Journal of Sport Science.*

Buist, I. et al. (2008). No effect of a graded training program on the number of running-related injuries in novice runners. *American Journal of Sports Medicine.*

Fokkema, T. et al. (2020). Training for a (half-)marathon: training volume and longest endurance run related to performance and running injuries. *Scandinavian Journal of Medicine & Science in Sports.*

Fredette, A. et al. (2022). The association between running injuries and training parameters: a systematic review. *Journal of Athletic Training.*

Impellizzeri, F.M. et al. (2020). Acute:chronic workload ratio: conceptual issues and fundamental pitfalls. *International Journal of Sports Physiology and Performance.*

Kluitenberg, B. et al. (2016). The NLstart2run study: training-related factors associated with running-related injuries in novice runners. *Journal of Science and Medicine in Sport.*

van Gent, R.N. et al. (2007). Incidence and determinants of lower extremity running injuries in long distance runners: a systematic review. *British Journal of Sports Medicine*, 41(8), 469-480.

Muniz-Pumares, D. et al. (2024). The training intensity distribution of marathon runners across performance levels. *Sports Medicine.*

Nielsen, R.O. et al. (2014). Excessive progression in weekly running distance and risk of running-related injuries. *Journal of Orthopaedic & Sports Physical Therapy.*

Porcari, J.P. et al. (2018). Comparison of the talk test and percent heart rate reserve for exercise prescription. *Kinesiology.*

Ramskov, D. et al. (2018). Run Clever: no difference in risk of injury when comparing progression in running volume and running intensity. *BMJ Open Sport & Exercise Medicine.*

Relph, N. et al. (2023). Couch-to-5k or Couch to Ouch to Couch!? *International Journal of Environmental Research and Public Health.*

van Poppel, D. et al. (2021). Risk factors for overuse injuries in short- and long-distance running: a systematic review. *Journal of Sport and Health Science.*

Vickers, A.J., Vertosick, E.A. (2016). An empirical study of race times in recreational endurance runners. *BMC Sports Science, Medicine and Rehabilitation.*

Wallace, L.K. et al. (2014). A comparison of methods for quantifying training load. *European Journal of Applied Physiology.*

Matomäki, P. et al. (2023). Durability is improved by both low and high intensity endurance training. *Frontiers in Physiology.*

Sylta, Ø. et al. (2016). The effect of different high-intensity periodization models on endurance adaptations. *Medicine & Science in Sports & Exercise.*

Feely, C. et al. (2023). Estimating the cost of training disruptions on marathon performance. *Frontiers in Sports and Active Living.*

Granero-Gallegos, A. et al. (2020). HRV-based training for improving VO2max in endurance athletes. A systematic review with meta-analysis. *International Journal of Environmental Research and Public Health.*

Dietvorst, B.J. et al. (2018). Overcoming algorithm aversion: people will use imperfect algorithms if they can (even slightly) modify them. *Management Science.*

De volledige bronnenlijst per regel, met DOI, staat in docs/canon/bibliografie.json.
