/* ═══ PeakForm woordenlijst ═══
   Eén bron voor de uitleg achter elke metric, gebruikt door de tooltip-helper
   (pf-tooltip.js) in de hoofd-app én de activity-detail-subapp.

   Regels:
   - Geen eigen drempels of banden in de tekst. Wat "jouw waarde" betekent komt
     van de aanroeper, uit engine.js (data-term-value / data-term-note).
   - Getallen in de tekst zijn alleen definities (7 en 42 dagen, ×0.95, IF²×uur×100).
   - canon = exacte sectiekop in docs/PeakForm_Trainingstheorie.md, of null als
     de canon het onderwerp (nog) niet behandelt; dan is engine.js de bron.
   Velden: term (kort label), name (voluit), body (platte tekst), canon. */
(function (root) {
  const G = {
    tss: {
      term: 'TSS', name: 'Training Stress Score',
      body: 'De belasting van een training in één getal: IF in het kwadraat maal de duur in uren maal 100. Een uur precies op je drempel geeft 100.',
      canon: 'Training Stress Score en FTP',
    },
    activity_tss: {
      term: 'TSS', name: 'Training Stress Score',
      body: 'IF in het kwadraat maal de duur in uren maal 100, met IF als NP gedeeld door FTP. Een uur op FTP geeft 100. Met vermogensmeter is dit nauwkeurig; zonder vermogen wordt hrTSS geschat uit je hartslag ten opzichte van je LTHR, wat ruwer is.',
      canon: 'Training Stress Score en FTP',
    },
    if: {
      term: 'IF', name: 'Intensity Factor',
      body: 'NP gedeeld door FTP: hoe zwaar een rit was ten opzichte van je drempel. 1,00 betekent gemiddeld precies op FTP. Bij hardlopen is het genormaliseerde snelheid gedeeld door drempelsnelheid.',
      canon: 'Training Stress Score en FTP',
    },
    ftp: {
      term: 'FTP', name: 'Functioneel drempelvermogen',
      body: 'Het vermogen dat je theoretisch een uur vol kunt houden. Het anker van alle fietszones en elke TSS-berekening: klopt je FTP niet, dan klopt alles wat ervan afhangt ook niet.',
      canon: 'Training Stress Score en FTP',
    },
    rolling_ftp: {
      term: 'Rolling FTP', name: 'Doorlopende FTP-schatting',
      body: 'Je beste gemeten 20 minuten van de afgelopen 60 dagen maal 0,95, alleen uit ritten met een echte vermogensmeter. Volgt je vorm zonder test, maar stijgt pas als je ook echt hard rijdt; voor een harde ijkwaarde doe je een 20-minutentest.',
      canon: 'Training Stress Score en FTP',
    },
    normalized_power: {
      term: 'NP', name: 'Genormaliseerd vermogen',
      body: 'Een gewogen gemiddelde dat de hogere kost van wisselende intensiteit meeneemt. Bij een grillige rit ligt NP boven je gemiddeld vermogen, bij een constante rit vlak erbij. TSS en IF rekenen met NP.',
      canon: 'Training Stress Score en FTP',
    },
    vi: {
      term: 'VI', name: 'Variability Index',
      body: 'NP gedeeld door gemiddeld vermogen. 1,00 is perfect constant; hoe hoger, hoe grilliger de rit. Bij gelijk gemiddeld vermogen kost een hogere VI meer, omdat de pieken zwaarder doorwegen.',
      canon: null,
    },
    ctl: {
      term: 'CTL', name: 'Chronic Training Load, fitness',
      body: 'Het exponentieel gewogen gemiddelde van je dagelijkse TSS met een tijdconstante van 42 dagen. Staat voor je opgebouwde fitheid: een CTL van 70 betekent gemiddeld zo\'n 70 TSS per dag. Stijgt en daalt langzaam.',
      canon: 'Het Fitness-Vermoeidheidsmodel',
    },
    atl: {
      term: 'ATL', name: 'Acute Training Load, vermoeidheid',
      body: 'Het exponentieel gewogen gemiddelde van je dagelijkse TSS met een tijdconstante van 7 dagen. Reageert binnen dagen op wat je doet en staat voor recente vermoeidheid.',
      canon: 'Het Fitness-Vermoeidheidsmodel',
    },
    tsb: {
      term: 'TSB', name: 'Training Stress Balance, vorm',
      body: 'CTL min ATL. Negatief is normaal in een trainingsblok, positief betekent dat je frisser bent dan je fitheid; dat zoek je op een wedstrijddag. Het model is een benadering met nominale tijdconstanten, geen voorspeller.',
      canon: 'Het Fitness-Vermoeidheidsmodel',
    },
    acwr: {
      term: 'ACWR', name: 'Acute:Chronic Workload Ratio',
      body: 'ATL gedeeld door CTL: hoe snel je belasting nu stijgt ten opzichte van wat je gewend bent. 1,0 is evenveel als normaal. PeakForm gebruikt het als trendsignaal, niet als harde blessuregrens, omdat het model statistisch omstreden is (Impellizzeri 2020).',
      canon: 'Readiness Score',
    },
    mono: {
      term: 'Monotony', name: 'Trainingsmonotonie (Foster)',
      body: 'Je gemiddelde dagbelasting gedeeld door de standaardafwijking over 7 dagen. Hoog betekent weinig afwisseling tussen zware en lichte dagen, wat samenhangt met een hoger overtrainingsrisico (Foster 1998).',
      canon: 'Readiness Score',
    },
    readiness: {
      term: 'Readiness', name: 'Dagscore 0 tot 100',
      body: 'Weegt zeven signalen: TSB (28), slaap (20), ACWR (16), monotony (12), load slope (8), voeding (8) en krachtherstel (8). Een relatieve dagscore die richting geeft aan je trainingskeuze, geen gezondheidsmaat.',
      canon: 'Readiness Score',
    },
    load_slope: {
      term: 'Load slope', name: 'Rem op snelle opbouw',
      body: 'Een extra rem op je readiness als je acute belasting hard oploopt ten opzichte van je basis. Werkt samen met de ACWR-component als dubbele waarschuwing.',
      canon: 'Readiness Score',
    },
    sleep_debt: {
      term: 'Slaapschuld', name: 'Tekort over 14 nachten',
      body: 'Het opgetelde tekort ten opzichte van je slaapbehoefte over de laatste 14 nachten. Je behoefte is het gemiddelde van je drie langste nachten (8 uur zolang er te weinig data is); een nacht boven je behoefte lost de schuld maar half af.',
      canon: null,
    },
    training_model: {
      term: 'Trainingsmodel', name: 'Je werkelijke intensiteitsverdeling',
      body: 'Het patroon dat je de afgelopen weken echt gereden hebt, uit de tijd in zone van je sessies: polarized, pyramidaal, threshold-heavy of alleen volume. Gemengd betekent geen duidelijk profiel of te weinig data.',
      canon: 'Trainingsintensiteitsverdeling',
    },
    week_model: {
      term: 'Weekmodel', name: 'Geplande intensiteitsverdeling',
      body: 'De verdeling die de planner deze week voorschrijft, geclassificeerd op de geplande zonemix. Sweetspot telt als Z3. Pas gevuld zodra er een actief fietsplan staat.',
      canon: 'Trainingsintensiteitsverdeling',
    },
    weekly_tss_target: {
      term: 'TSS-doel', name: 'Wekelijks belastingsdoel',
      body: 'Verankerd op je huidige CTL maal zeven, plus een opbouwstap die afhangt van je doel en de fase. Herstel- en taperweken liggen lager, daarom verschilt het doel per week.',
      canon: 'Periodisering: fasen, mesocycli en de 3:1 structuur',
    },
    etl: {
      term: 'Krachtvolume', name: 'Tonnage, gemiddeld over 4 weken',
      body: 'Gewicht maal herhalingen over al je sets, per week gemiddeld over vier weken. Dit is niet de kracht-ETL die je vermoeidheid voedt; die is op session-RPE gebaseerd. Tonnage en TSS zijn onvergelijkbaar en lopen als aparte kanalen.',
      canon: null,
    },
    strength_trend: {
      term: 'Krachttrend', name: 'Deze week tegen je 4-weeks gemiddelde',
      body: 'Vergelijkt het krachtvolume van deze week met je gemiddelde van vier weken. Minder kracht vermindert de interferentie met je fietsadaptatie, maar structureel dalen betekent verlies van krachtprikkel.',
      canon: 'Concurrent training: fietsen en krachttraining combineren',
    },
    interference: {
      term: 'Interferentie', name: 'Kracht en duur tegelijk',
      body: 'Kracht- en duurtraining dicht op elkaar remmen de aerobe aanpassing (Wilson 2012). Hoe lang en hoe streng de planner je fietsintensiteit daarna capt, hangt af van je beenbelasting in Hevy: werksets op beenspieren, gewogen naar oefening en RPE; warming-ups tellen niet. Een lichte sessie of een push- of pulldag legt geen cap op. Een risicosignaal, geen harde blokkade.',
      canon: 'Concurrent training: fietsen en krachttraining combineren',
    },
    lthr: {
      term: 'LTHR', name: 'Lactaatdrempel-hartslag',
      body: 'Je gemiddelde hartslag over de laatste 20 minuten van een solo tijdrit van 30 minuten. Anker van je hartslagzones in plaats van HRmax. Zonder ingestelde LTHR toont PeakForm geen fietshartslagzones.',
      canon: 'Hartslagzones op LTHR voor het fietsen',
    },
    ef: {
      term: 'EF', name: 'Efficiency factor',
      body: 'NP gedeeld door gemiddelde hartslag. Eén waarde zegt weinig; als trend bij vergelijkbare ritten wijst een stijgende EF op een betere aerobe basis. Alleen met gemeten vermogen, want snelheid meet op de fiets vooral wind en groep.',
      canon: 'Efficiency factor als trend',
    },
    aerobic_efficiency: {
      term: 'Aerobe efficiëntie', name: 'EF als trend',
      body: 'Vermogen per hartslag (NP gedeeld door gemiddelde hartslag) als 28-daags gemiddelde; hoger is beter. Beweegt traag en wordt verstoord door hitte, vermoeidheid en cafeïne, dus lees de trend, niet losse punten.',
      canon: 'Efficiency factor als trend',
    },
    run_ef: {
      term: 'Loop-EF', name: 'Efficiency factor hardlopen',
      body: 'Gemiddelde snelheid in meter per minuut gedeeld door je gemiddelde hartslag; hoger is beter. Telt alleen rustige duurlopen op de weg (minstens 20 minuten, hartslag in Z1 of Z2, weinig klim), zodat lopen onderling vergelijkbaar zijn. Lees de trend, niet losse punten: hitte, vermoeidheid en heuvels verschuiven één loop.',
      canon: 'Efficiency factor als trend',
    },
    rtss: {
      term: 'rTSS', name: 'Hardloop-TSS',
      body: 'Dezelfde formule als op de fiets, maar met de hellinggecorrigeerde snelheid (NGP) gedeeld door je drempelsnelheid als intensiteit. Een uur op drempeltempo geeft 100.',
      canon: 'Hardloopbelasting: rTSS, NGP en decoupling',
    },
    ngp: {
      term: 'NGP', name: 'Genormaliseerd hellingtempo',
      body: 'Je tempo omgerekend naar vlak terrein, op basis van de energiekost van lopen op hellingen (Minetti 2002). Zo is een heuvelloop vergelijkbaar met een vlakke.',
      canon: 'Hardloopbelasting: rTSS, NGP en decoupling',
    },
    decoupling: {
      term: 'Decoupling', name: 'Aerobe ontkoppeling',
      body: 'Hoeveel je efficiëntie (tempo of vermogen per hartslag) daalt van de eerste naar de tweede helft van een gelijkmatige duurtraining. Weinig ontkoppeling betekent een goede aerobe basis voor die duur en intensiteit.',
      canon: 'Hardloopbelasting: rTSS, NGP en decoupling',
    },
    wbal: {
      term: "W'bal", name: 'Resterende anaerobe capaciteit',
      body: "Hoeveel van je W' (werk boven CP) er op elk moment van de rit nog over is (Skiba 2015). Daalt boven CP en vult zich onder CP weer aan. Een indicator van anaerobe inspanning, geen absolute grens.",
      canon: "W'bal en Critical Power",
    },
    cp: {
      term: 'CP', name: 'Critical Power',
      body: "Het hoogste vermogen dat je theoretisch heel lang kunt volhouden; iets lager dan FTP. Alles daarboven put je W' uit.",
      canon: "W'bal en Critical Power",
    },
    e1rm: {
      term: 'e1RM', name: 'Geschat 1-herhalingsmaximum',
      body: 'Je maximale gewicht voor één herhaling, geschat uit submaximale sets met Epley (en voor meer dan 10 herhalingen het gemiddelde van Epley en Brzycki). De trend over 4 tot 8 weken is je directste maat voor krachtprogressie.',
      canon: 'e1RM en krachtprogressie',
    },
    mmp: {
      term: 'MMP', name: 'Mean Maximal Power',
      body: 'Je hoogste gemiddelde vermogen per duur, van seconden tot een uur. De stippellijn is je beste curve van de afgelopen 90 dagen; ligt deze rit erboven, dan is dat een beste prestatie van die periode.',
      canon: null,
    },
    power_quadrants: {
      term: 'Vermogenskwadranten', name: 'Vermogen tegen cadans',
      body: 'Elk punt is een moment uit de rit. De stippellijnen zijn je FTP en je optimale cadans. Rechtsboven is neuromusculair, rechtsonder krachtuithouding, linksboven aerobe souplesse, linksonder herstel.',
      canon: null,
    },
    monthly_avg_power: {
      term: 'Vermogen per maand', name: 'Gemiddeld vermogen per maand',
      body: 'Periodes die als onbetrouwbaar zijn gemarkeerd tellen niet mee. Blijft een grove indicator: terrein, parcours en het doel van je ritten wegen zwaarder dan je vorm.',
      canon: null,
    },
    training_mode: {
      term: 'Trainingsdoel', name: 'Stuurt het schema',
      body: 'Bepaalt welk schema de planner maakt. Automatisch kiest op basis van CTL, TSB en een eventueel evenement; de andere modi sturen elk de weekdoelen, de intensiteitsverdeling en de keuze van sessietypes anders.',
      canon: 'Intensiteitsverdeling en periodisering per atleetsituatie',
    },
    weekly_patterns: {
      term: 'Vaste sessies', name: 'Elke week terugkerend',
      body: 'Afspraken die elke week terugkomen, zoals een clubrit of vaste krachtdag. Bij kracht kies je een workout uit Hevy; hoe zwaar die voor je benen telt, volgt uit je laatste keren. De planner plant de rest eromheen; ze tellen mee voor het weekdoel, het aantal krachtsessies en het fietsplafond na een beendag. "Botst" betekent dat een vaste rit harder is dan dat plafond toelaat.',
      canon: 'Concurrent training: fietsen en krachttraining combineren',
    },
    working_sets: {
      term: 'Werksets', name: 'Sets die meetellen',
      body: 'Alle sets van het type normaal, tot falen of dropset in Hevy. Warming-ups zie je wel, maar ze tellen nergens mee: niet in volume, RPE, spiergroepen of beenbelasting.',
      canon: null,
    },
    workout_volume: {
      term: 'Volume', name: 'Tonnage van deze sessie',
      body: 'Gewicht maal herhalingen, opgeteld over de werksets. Handig om dezelfde routine over tijd te vergelijken; tussen oefeningen zegt het weinig, omdat kilo\'s op een leg press en een curl niet vergelijkbaar zijn.',
      canon: null,
    },
    avg_rpe: {
      term: 'Gem. RPE', name: 'Gemiddelde ervaren inspanning',
      body: 'Gemiddelde RPE over de werksets waarop je een RPE logde. RPE 10 is falen, RPE 8 betekent twee herhalingen in reserve. Hoe dichter bij falen, hoe langer het herstel.',
      canon: 'Beenbelasting uit krachttraining en het fietsplafond',
    },
    leg_load: {
      term: 'Beenbelasting', name: 'Beenbelastingsklasse van de sessie',
      body: 'Score uit de werksets op beenspieren, gewogen naar spier, oefening (meergewrichts en excentrisch zwaarder dan eengewrichts) en RPE. De klasse bepaalt hoe lang de planner daarna alleen Z2 en daarna maximaal Z3 toelaat op de fiets.',
      canon: 'Beenbelasting uit krachttraining en het fietsplafond',
    },
    muscle_sets: {
      term: 'Spiergroepen', name: 'Werksets per spiergroep',
      body: 'Elke werkset telt op de spier die Hevy bij de oefening vastlegt: 1 voor de primaire spier, 0,5 voor elke secundaire. Ingedeeld in borst, rug, schouders, armen, benen en core; de naam van de oefening speelt geen rol.',
      canon: null,
    },
    e1rm: {
      term: 'e1RM', name: 'Geschatte one-rep max',
      body: 'Het gewicht dat je naar schatting één keer kunt heffen, berekend uit je beste set van de sessie met de Epley-formule: gewicht maal (1 + herhalingen/30). Een stijgende lijn over vier tot acht weken laat zien dat de training werkt.',
      canon: 'e1RM en krachtprogressie',
    },
    fuel_day: {
      term: 'Dagklasse', name: 'Dagklasse en koolhydraatband',
      body: 'De geplande minuten fietsen en lopen bepalen of een dag licht, matig of zwaar is, en daarmee de band koolhydraten in gram per kg lichaamsgewicht. Koolhydraten volgen zo de training van die dag in plaats van een vast gemiddelde; kracht telt niet mee voor de klasse.',
      canon: 'Fueling rond sessies',
    },
    fuel_daytarget: {
      term: 'Dagdoel', name: 'Kcal-doel van een trainingsdag',
      body: 'Je eigen kcal-doel plus een deel van het geschatte verbruik van de geplande sessies, en dat extra volledig als koolhydraten; eiwit en vet blijven gelijk. Dit is een overbrugging tot het dagdoel uit je inname en trendgewicht wordt afgeleid.',
      canon: 'Fueling rond sessies',
    },
    fuel_energy: {
      term: 'Verbruik', name: 'Geschat verbruik van een sessie',
      body: 'Fietsen: de mechanische arbeid uit doel-TSS, duur en FTP, waarbij een kJ arbeid ongeveer een kcal verbruik is. Lopen: afstand uit duur en drempeltempo maal je gewicht. Kracht krijgt geen getal, omdat elke schatting daar te onzeker is.',
      canon: 'Fueling rond sessies',
    },
    fuel_pre: {
      term: 'Voor', name: 'Koolhydraten voor de sessie',
      body: 'Koolhydraten op het maaltijdmoment enkele uren voor de start, meer naarmate dat moment verder voor de start ligt. Valt er geen moment in dat venster, dan een losse snack kort ervoor. Alleen bij duursessies die niet licht zijn.',
      canon: 'Fueling rond sessies',
    },
    fuel_during: {
      term: 'Tijdens', name: 'Koolhydraten en vocht tijdens de sessie',
      body: 'Glijdende schaal op de duur van de sessie (Jeukendrup, bijgewerkt door Podlogar en Wallis): kort alleen water, middellang kleine hoeveelheden of mondspoelen bij hoge intensiteit, langer een vaste hoeveelheid per uur, en bij de langste sessies glucose plus fructose. Vocht als algemene band per uur, zonder natriumgetal zolang er geen zweettest is.',
      canon: 'Fueling rond sessies',
    },
    fuel_post: {
      term: 'Na', name: 'Herstel na de sessie',
      body: 'Eiwit op het eerste maaltijdmoment na de sessie, na kracht iets meer. Snel koolhydraten bijvullen alleen als de volgende kwaliteitssessie binnen enkele uren volgt; anders vullen gewone maaltijden je glycogeen binnen een dag aan. Op kracht- en zware dagen caseïne voor het slapen.',
      canon: 'Fueling rond sessies',
    },
  };
  root.PF_GLOSSARY = G;
})(typeof window !== 'undefined' ? window : globalThis);
