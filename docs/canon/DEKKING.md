# Dekkingsmatrix van de canon

Gegenereerd door canonRegister.js uit dekkingsmatrix.json, beslissingen.json en assen.json.
Niet met de hand wijzigen: pas de bronbestanden aan en draai `npm run canon:gen`.

## Stand

De vier assen spannen 504 cellen op (3 × discipline, 4 × niveau, 3 × urenbudget, 14 × doeltype).
Per domein is elke cel gevuld, expliciet leeg met een terugval, of niet van toepassing: 1848 gevuld, 3024 leeg, 1176 niet van toepassing.
De inventaris telt 101 beslissingen, de matrix 119 vragen en 31 modifiervragen.

| Domein | Status | Beslissingen | Vragen | Gevuld | Leeg: canon | Leeg: alleen engine | Leeg: engine beslist niets | Cellen gevuld | Cellen leeg | Cellen n.v.t. |
|---|---|---|---|---|---|---|---|---|---|---|
| PER Periodisering: fasen, blokweek, herstel, opbouw | omgezet | 26 | 22 | 22 | 0 | 0 | 0 | 168 | 336 | 0 |
| TAP Taper | gepland | 6 | 6 | 0 | 6 | 0 | 0 | 0 | 252 | 252 |
| EVT Eventspecificiteit en piekfase | gepland | 16 | 10 | 0 | 7 | 4 | 0 | 0 | 420 | 84 |
| BEL Belasting: TSS, CTL/ATL/TSB, ACWR | gepland | 10 | 10 | 0 | 5 | 5 | 0 | 0 | 504 | 0 |
| ZON Zones en drempels: FTP, LTHR, drempeltempo | gepland | 8 | 9 | 0 | 6 | 2 | 1 | 0 | 504 | 0 |
| INT Concurrent training en interferentie | omgezet | 7 | 8 | 8 | 0 | 0 | 0 | 504 | 0 | 0 |
| KRA Krachttraining: niveau, frequentie, volume, zwaarte, progressie, e1RM | omgezet | 7 | 16 | 16 | 0 | 0 | 0 | 168 | 0 | 336 |
| LOP Hardlopen: loopbelasting, opbouw, lange loop | omgezet | 8 | 8 | 8 | 0 | 0 | 0 | 336 | 0 | 168 |
| FIE Fietsen: beginnen, herstarten, opbouw, FTP | omgezet | 0 | 7 | 7 | 0 | 0 | 0 | 168 | 0 | 336 |
| VOE Voeding: energie, macro's, fueling | in_omzetting | 5 | 9 | 5 | 2 | 1 | 1 | 0 | 504 | 0 |
| HER Herstel en readiness: slaap, HRV, overreaching | gepland | 8 | 8 | 0 | 4 | 3 | 1 | 0 | 504 | 0 |
| PLA Plan tot het doel: opbouw, bijsturen, inspraak | omgezet | 0 | 6 | 6 | 0 | 0 | 0 | 504 | 0 | 0 |

Een vraag met meerdere terugvallen telt in elke kolom waar hij een terugval heeft.

## Cellen per doeltype en discipline

Elke regel is een groep van 12 cellen (niveau × urenbudget). Per domein het aantal vragen dat de groep raakt; een streepje betekent niet van toepassing. Alle vragen zijn leeg tot hun domein is omgezet; gevulde vragen staan er dan als gevuld/totaal.

| Doeltype | Discipline | Rol | PER | TAP | EVT | BEL | ZON | INT | KRA | LOP | FIE | VOE | HER | PLA |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base | fiets | primair | 20/20 | - | 1 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/7 | 7 | 6/6 |
| base | loop | secundair | 20/20 | - | 1 | 9 | 5 | 5/5 | - | 8/8 | - | 5/7 | 7 | 6/6 |
| base | kracht | ondersteunend | 8/8 | - | - | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| ftp | fiets | primair | 20/20 | - | 1 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/7 | 7 | 6/6 |
| ftp | loop | secundair | 20/20 | - | 1 | 9 | 5 | 5/5 | - | 8/8 | - | 5/7 | 7 | 6/6 |
| ftp | kracht | ondersteunend | 8/8 | - | - | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| vo2max | fiets | primair | 20/20 | - | 1 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/7 | 7 | 6/6 |
| vo2max | loop | secundair | 20/20 | - | 1 | 9 | 5 | 5/5 | - | 8/8 | - | 5/7 | 7 | 6/6 |
| vo2max | kracht | ondersteunend | 8/8 | - | - | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| fatloss | fiets | primair | 20/20 | - | 1 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/8 | 7 | 6/6 |
| fatloss | loop | secundair | 20/20 | - | 1 | 9 | 5 | 5/5 | - | 8/8 | - | 5/8 | 7 | 6/6 |
| fatloss | kracht | ondersteunend | 8/8 | - | - | 7 | 1 | 6/6 | 15/15 | - | - | 4/7 | 7 | 3/3 |
| maintenance | fiets | primair | 21/21 | - | 1 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/7 | 7 | 6/6 |
| maintenance | loop | secundair | 21/21 | - | 1 | 9 | 5 | 5/5 | - | 8/8 | - | 5/7 | 7 | 6/6 |
| maintenance | kracht | ondersteunend | 9/9 | - | - | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| short_steady | fiets | primair | 18/18 | 6 | 9 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/8 | 7 | 6/6 |
| short_steady | loop | secundair | 18/18 | 6 | 9 | 9 | 5 | 5/5 | - | 8/8 | - | 5/8 | 7 | 6/6 |
| short_steady | kracht | ondersteunend | 7/7 | 1 | 1 | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| threshold_steady | fiets | primair | 18/18 | 6 | 9 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/8 | 7 | 6/6 |
| threshold_steady | loop | secundair | 18/18 | 6 | 9 | 9 | 5 | 5/5 | - | 8/8 | - | 5/8 | 7 | 6/6 |
| threshold_steady | kracht | ondersteunend | 7/7 | 1 | 1 | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| variable | fiets | primair | 18/18 | 6 | 9 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/8 | 7 | 6/6 |
| variable | loop | secundair | 18/18 | 6 | 9 | 9 | 5 | 5/5 | - | 8/8 | - | 5/8 | 7 | 6/6 |
| variable | kracht | ondersteunend | 7/7 | 1 | 1 | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| long_steady | fiets | primair | 18/18 | 6 | 9 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/8 | 7 | 6/6 |
| long_steady | loop | secundair | 18/18 | 6 | 9 | 9 | 5 | 5/5 | - | 8/8 | - | 5/8 | 7 | 6/6 |
| long_steady | kracht | ondersteunend | 7/7 | 1 | 1 | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| run_short | fiets | secundair | 18/18 | 6 | 9 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/8 | 7 | 6/6 |
| run_short | loop | primair | 18/18 | 6 | 9 | 9 | 5 | 5/5 | - | 7/7 | - | 5/8 | 7 | 6/6 |
| run_short | kracht | ondersteunend | 7/7 | 1 | 1 | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| run_threshold | fiets | secundair | 18/18 | 6 | 9 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/8 | 7 | 6/6 |
| run_threshold | loop | primair | 18/18 | 6 | 9 | 9 | 5 | 5/5 | - | 7/7 | - | 5/8 | 7 | 6/6 |
| run_threshold | kracht | ondersteunend | 7/7 | 1 | 1 | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| run_long | fiets | secundair | 18/18 | 6 | 9 | 9 | 7 | 4/4 | - | 1/1 | 7/7 | 5/8 | 7 | 6/6 |
| run_long | loop | primair | 18/18 | 6 | 9 | 9 | 5 | 5/5 | - | 7/7 | - | 5/8 | 7 | 6/6 |
| run_long | kracht | ondersteunend | 7/7 | 1 | 1 | 7 | 1 | 6/6 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| strength | fiets | secundair | 20/20 | - | 1 | 9 | 7 | 5/5 | - | 1/1 | 7/7 | 5/7 | 7 | 6/6 |
| strength | loop | secundair | 20/20 | - | 1 | 9 | 5 | 6/6 | - | 8/8 | - | 5/7 | 7 | 6/6 |
| strength | kracht | primair | 8/8 | - | - | 7 | 1 | 5/5 | 15/15 | - | - | 4/6 | 7 | 3/3 |
| hypertrophy | fiets | secundair | 20/20 | - | 1 | 9 | 7 | 5/5 | - | 1/1 | 7/7 | 5/7 | 7 | 6/6 |
| hypertrophy | loop | secundair | 20/20 | - | 1 | 9 | 5 | 6/6 | - | 8/8 | - | 5/7 | 7 | 6/6 |
| hypertrophy | kracht | primair | 8/8 | - | - | 7 | 1 | 5/5 | 15/15 | - | - | 4/6 | 7 | 3/3 |

## Vragen per domein

Onderscheid: de assen waarop het antwoord naar verwachting verschilt. Modifiers: de factoren met een modifiervraag op deze vraag.

### PER Periodisering: fasen, blokweek, herstel, opbouw

**V-PER-01** Hoe lang duren base, build en piek voor een event?

- Populatie: Duursporters die naar een A-doel toewerken, naast kracht en een tweede duursport. Ingreep: Faseduur afgestemd op eventduur, niveau en beschikbare weken. Vergelijking: Vaste grenzen op 8, 4 en 2 weken voor iedereen. Uitkomst: Prestatie op het event, behoud van aerobe basis.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: niveau, doeltype. Modifiers: leeftijd, trainingsleeftijd.
- Beslissingen nu: B-PER-01.
- Regels: PER-01.

**V-PER-02** Na hoeveel belastingsweken volgt een herstelweek?

- Populatie: Hybride atleten in opbouw, per niveau en urenbudget. Ingreep: Verhouding 2 om 1 of flexibel op herstelsignalen. Vergelijking: Vaste verhouding 3 om 1. Uitkomst: Prestatieontwikkeling, overbelasting, uitval.
- Cellen: alle cellen. Onderscheid: niveau, urenbudget. Modifiers: leeftijd, geslacht_cyclus, trainingsleeftijd, slaap_stress.
- Beslissingen nu: B-PER-02.
- Regels: PER-02, PER-32.

**V-PER-03** Hoeveel en welke training bevat een herstelweek?

- Populatie: Hybride atleten aan het eind van een belastingsblok. Ingreep: Volumereductie met behoud van enige intensiteit. Vergelijking: Reductie naar 60 procent met alleen lage intensiteit. Uitkomst: Herstel van vermoeidheid, behoud van fitheid.
- Cellen: alle cellen. Onderscheid: niveau, urenbudget. Modifiers: leeftijd, slaap_stress, ziekte.
- Beslissingen nu: B-PER-03, B-PER-04.
- Regels: PER-04, PER-05.

**V-PER-04** Hoe snel mag de belasting per week stijgen?

- Populatie: Duursporters in opbouw, per niveau en discipline. Ingreep: Opbouwtempo per niveau, fase en discipline. Vergelijking: Een vaste stijging van 5 tot 8 CTL-punten per week. Uitkomst: Fitheidswinst, blessures, niet-functionele overreaching.
- Cellen: discipline: fiets, loop. Onderscheid: discipline, niveau, urenbudget. Modifiers: leeftijd, geslacht_cyclus, trainingsleeftijd, blessurehistorie, energiebeschikbaarheid, terugkeer_na_onderbreking.
- Beslissingen nu: B-PER-05, B-PER-06, B-PER-09.
- Regels: PER-06, PER-07.
- Terugval buiten de regels (discipline: loop), terugval engine: Geen eigen opbouwregel in CTL: lopen deelt het weekdoel met fietsen en wordt alleen begrensd door 10 procent groei in loopminuten. Bron: planner.RUN_WEEK_GROWTH_CAP.

**V-PER-05** Hoort het opbouwtempo te verschillen per doeltype?

- Populatie: Atleten zonder event met een doel op FTP, VO2max, vetverlies of onderhoud. Ingreep: Lager opbouwtempo bij een intensiteitsgericht doel of energietekort. Vergelijking: Hetzelfde opbouwtempo als bij een eventdoel. Uitkomst: Doelrealisatie zonder overbelasting.
- Cellen: discipline: fiets, loop; doeltype: base, ftp, vo2max, fatloss, maintenance, strength, hypertrophy. Onderscheid: doeltype. Modifiers: energiebeschikbaarheid.
- Beslissingen nu: B-PER-07.
- Regels: PER-09, INT-15.

**V-PER-06** Hoe periodiseer je zonder event?

- Populatie: Atleten zonder wedstrijddoel. Ingreep: Afwisselende blokken met een eigen nadruk (basis, drempel, VO2max). Vergelijking: Een doorlopend blok in dezelfde fase. Uitkomst: Langetermijnontwikkeling van FTP, VO2max en kracht.
- Cellen: doeltype: base, ftp, vo2max, fatloss, maintenance, strength, hypertrophy. Onderscheid: niveau, urenbudget, doeltype. Modifiers: trainingsleeftijd.
- Beslissingen nu: B-PER-08.
- Regels: PER-10, KRA-21, INT-15.

**V-PER-07** Hoe begrenst het urenbudget het weekdoel?

- Populatie: Atleten met een vast aantal trainingsuren. Ingreep: Weekdoel begrensd op wat in de uren past, met de intensiteit van het gekozen model. Vergelijking: Weekdoel alleen uit CTL-opbouw. Uitkomst: Haalbaarheid van het plan, naleving.
- Cellen: discipline: fiets, loop. Onderscheid: urenbudget, discipline. Modifiers: geen.
- Beslissingen nu: B-PER-10.
- Regels: PER-11, PER-29.

**V-PER-08** Hoe bepaal je het niveau van een atleet per discipline?

- Populatie: Hybride atleten met een verschillende achtergrond per discipline. Ingreep: Niveau per discipline uit belasting, prestatie en trainingsleeftijd. Vergelijking: Niveau uit de CTL van het fietsen alleen. Uitkomst: Juiste indeling voor opbouwtempo en intensiteitsverdeling.
- Cellen: alle cellen. Onderscheid: discipline. Modifiers: trainingsleeftijd, meetmiddelen.
- Beslissingen nu: B-PER-11, B-PER-12, B-PER-15.
- Regels: PER-12, PER-13.
- Terugval buiten de regels (discipline: kracht), terugval geen: Kracht heeft geen niveau. Een beginner en een gevorderde krijgen dezelfde krachtregels.

**V-PER-09** Waar liggen de grenzen tussen laag, gemiddeld en hoog urenbudget?

- Populatie: Hybride atleten met 3 tot meer dan 20 trainingsuren per week. Ingreep: Grenzen op het punt waar het optimale verdelingsmodel verandert, per discipline. Vergelijking: Grenzen op 6 en 12 uur voor alle disciplines samen. Uitkomst: Prestatieontwikkeling per uur training.
- Cellen: alle cellen. Onderscheid: discipline. Modifiers: geen.
- Beslissingen nu: B-PER-13.
- Regels: PER-14.

**V-PER-10** Welk verdelingsmodel past bij welke atleetsituatie?

- Populatie: Duursporters per discipline, niveau, urenbudget en fase. Ingreep: Polarized, pyramidaal of drempelgericht. Vergelijking: De andere twee modellen. Uitkomst: VO2max, drempelvermogen of drempeltempo, tijdritprestatie.
- Cellen: discipline: fiets, loop. Onderscheid: discipline, niveau, urenbudget, doeltype. Modifiers: leeftijd, trainingsleeftijd.
- Beslissingen nu: B-PER-14, B-PER-15.
- Regels: PER-15.

**V-PER-11** Welke verdeling over de drie banden hoort bij elk model en elke fase?

- Populatie: Duursporters die een model volgen. Ingreep: Verdeling per fase en per model. Vergelijking: Een vaste verdeling per model. Uitkomst: Trainingsrespons, naleving.
- Cellen: discipline: fiets, loop. Onderscheid: niveau, urenbudget. Modifiers: geen.
- Beslissingen nu: B-PER-16, B-PER-18.
- Regels: PER-16, PER-17.

**V-PER-12** Hoe verschuift de verdeling bij een doel zonder event?

- Populatie: Atleten met een doel op basis, FTP, VO2max of vetverlies. Ingreep: Meer werk in de band die het doel traint. Vergelijking: De standaardverdeling van het model. Uitkomst: Verbetering van de doelgrootheid.
- Cellen: discipline: fiets, loop; doeltype: base, ftp, vo2max, fatloss, maintenance, strength, hypertrophy. Onderscheid: doeltype, urenbudget. Modifiers: geen.
- Beslissingen nu: B-PER-17.
- Regels: PER-18, INT-15.

**V-PER-13** Welk doel geldt als de atleet er geen kiest?

- Populatie: Atleten zonder expliciete doelkeuze. Ingreep: Afleiding uit event, gewicht en trainingshistorie. Vergelijking: Altijd basisopbouw. Uitkomst: Passend plan zonder invoer.
- Cellen: alle cellen. Onderscheid: geen. Modifiers: energiebeschikbaarheid, meetmiddelen.
- Beslissingen nu: B-PER-19.
- Regels: PER-19.

**V-PER-14** Hoeveel training houdt fitheid vast?

- Populatie: Getrainde hybride atleten in een onderhoudsperiode. Ingreep: Verlaagd volume met behoud van intensiteit. Vergelijking: Normaal volume. Uitkomst: Behoud van VO2max, drempel en kracht.
- Cellen: doeltype: maintenance. Onderscheid: discipline, niveau. Modifiers: leeftijd, trainingsleeftijd.
- Beslissingen nu: B-PER-20.
- Regels: PER-20, PER-21.

**V-PER-15** Welke kwaliteitssessie hoort bij welk doeltype en welke fase?

- Populatie: Duursporters per doeltype. Ingreep: Sessietype afgestemd op de beperkende factor. Vergelijking: Drempelwerk als standaard. Uitkomst: Verbetering van de doelgrootheid.
- Cellen: discipline: fiets, loop. Onderscheid: doeltype, niveau, discipline. Modifiers: trainingsleeftijd.
- Beslissingen nu: B-PER-21.
- Regels: PER-22, INT-15.

**V-PER-16** Hoeveel harde sessies per week en hoeveel tijd ertussen?

- Populatie: Hybride atleten die ook zware kracht doen. Ingreep: Aantal harde duursessies per niveau en budget, zware kracht meegeteld. Vergelijking: Hoogstens 3 met 48 uur ertussen. Uitkomst: Prestatie, herstel, naleving.
- Cellen: discipline: fiets, loop. Onderscheid: niveau, urenbudget. Modifiers: leeftijd, geslacht_cyclus, slaap_stress.
- Beslissingen nu: B-PER-22.
- Regels: PER-23, PER-31.

**V-PER-17** Hoe verdeel je sessies over fietsen, lopen en kracht per hoofddoel?

- Populatie: Hybride atleten met een hoofddiscipline en twee nevendisciplines. Ingreep: Sessieverdeling per hoofddoel, urenbudget en fase. Vergelijking: Vaste tabel van 4, 2 en 1. Uitkomst: Vooruitgang in de hoofddiscipline, behoud in de andere.
- Cellen: alle cellen. Onderscheid: discipline, urenbudget, doeltype. Modifiers: trainingsleeftijd, blessurehistorie, energiebeschikbaarheid, materiaal_en_faciliteiten.
- Beslissingen nu: B-PER-23, B-PER-26.
- Regels: PER-24.

**V-PER-18** Welk doel krijgt voorrang als doelen botsen?

- Populatie: Hybride atleten met een kracht- en een duurdoel. Ingreep: Fasevolgorde: kracht in de basisfase, uithouding daarna. Vergelijking: Gelijke nadruk het hele jaar. Uitkomst: Vooruitgang op beide doelen.
- Cellen: alle cellen. Onderscheid: doeltype. Modifiers: geen.
- Beslissingen nu: B-PER-24.
- Regels: PER-25.

**V-PER-19** Hoe verdeel je de weekbelasting over de dagen?

- Populatie: Atleten met vaste beschikbare dagen. Ingreep: Afwisseling van zware en lichte dagen. Vergelijking: Evenredige verdeling over de beschikbare tijd. Uitkomst: Herstel tussen sessies, monotony.
- Cellen: discipline: fiets, loop. Onderscheid: urenbudget. Modifiers: slaap_stress.
- Beslissingen nu: B-PER-25.
- Regels: PER-26.

**V-PER-20** Hoe telt een vaste groepsrit of looptraining mee in de week, en hoe pas je hem aan in herstel, taper en rond een doel?

- Populatie: Hybride atleten met een vaste wekelijkse clubrit of looptraining naast een eigen schema. Ingreep: Vaste sessie met een rol (hard, lang) die de planner meetelt en die het weektype bijstuurt. Vergelijking: Vaste sessie als losse blokkade naast het plan. Uitkomst: Aantal harde sessies per week, herstel tussen harde dagen, belasting in herstel- en taperweken.
- Cellen: discipline: fiets, loop. Onderscheid: urenbudget. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PER-27.

**V-PER-21** Hoe stijgt de zwaarte van een kwaliteitssessie binnen een energiesysteem, en wanneer kies je een lichtere?

- Populatie: Hybride atleten met een vaste trainingsbibliotheek per energiesysteem. Ingreep: Niveau per energiesysteem dat stijgt of daalt op de gemeten uitvoering per herhaling en de sessie-RPE, met een lichter format bij lage readiness. Vergelijking: Vooraf vastgelegde progressie per blokweek. Uitkomst: Haalbaarheid van de sessies, prestatieontwikkeling, overbelasting.
- Cellen: discipline: fiets, loop. Onderscheid: discipline, niveau. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PER-28.

**V-PER-22** Hoe lang en hoe rustig is het herstel na een wedstrijd, per sport en duur?

- Populatie: Hybride atleten na een loop- of fietswedstrijd van A-, B- of C-prioriteit. Ingreep: Herstelvenster naar sport en duur, met dagen zonder lopen. Vergelijking: Eén vaste rustige dag na een B-doel, niets na een C-doel. Uitkomst: Herstel van kracht, arbeidsvermogen en VO2max, prestatie in de weken erna.
- Cellen: discipline: fiets, loop. Onderscheid: discipline. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PER-30.

### TAP Taper

**V-TAP-01** Hoe lang duurt de taper?

- Populatie: Duursporters voor een A-doel, per eventduur, niveau en trainingsbelasting. Ingreep: Taperduur afgestemd op eventduur en opgebouwde belasting. Vergelijking: Twee weken voor iedereen. Uitkomst: Prestatie op het event.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: niveau, urenbudget, doeltype, discipline. Modifiers: leeftijd, trainingsleeftijd.
- Beslissingen nu: B-TAP-01.
- Leeg, terugval canon: Twee weken voor elk event, elke discipline en elk niveau. Bron: canon "Tapering: de kunst van het aftapereren", engine.TAPER_WEEKS.

**V-TAP-02** Hoeveel volume gaat eraf en in welk verloop?

- Populatie: Duursporters in de taper. Ingreep: Progressieve (exponentiële) reductie van 41 tot 60 procent. Vergelijking: Stapsgewijze reductie naar 50 en 30 procent. Uitkomst: Tijdritprestatie.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: niveau, urenbudget, doeltype. Modifiers: geen.
- Beslissingen nu: B-TAP-02.
- Leeg, terugval canon: Stap naar 50 procent en daarna 30 procent. De canontekst noemt progressief afbouwen een fout; dat klopt niet met Bosquet 2007 en Wang 2023 en gaat mee in CAN03. Bron: canon "Tapering: de kunst van het aftapereren", engine.TAPER_LOAD_FACTOR, engine.RACE_WEEK_LOAD_FACTOR.

**V-TAP-03** Wat gebeurt er met intensiteit en frequentie in de taper?

- Populatie: Duursporters in de taper. Ingreep: Intensiteit en frequentie behouden. Vergelijking: Intensiteit of frequentie verlagen. Uitkomst: Prestatie op het event.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype. Modifiers: geen.
- Beslissingen nu: B-TAP-03.
- Leeg, terugval canon: De verdeling van de piekfase blijft gelden; het aantal duursessies volgt uit het lagere weekdoel. Bron: canon "Tapering: de kunst van het aftapereren", engine.weekDistribution.

**V-TAP-04** Hoe sluit de laatste belastingsweek aan op de taper?

- Populatie: Duursporters in de laatste weken voor een A-doel. Ingreep: Volle belastingsweken direct voor de taper. Vergelijking: Een herstelweek direct voor de taper. Uitkomst: Prestatie op het event, behoud van fitheid.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: geen. Modifiers: geen.
- Beslissingen nu: B-TAP-04.
- Leeg, terugval canon: Blokweken tellen terug vanaf de taper, zodat er geen herstelweek voor valt. Bron: canon "Tapering: de kunst van het aftapereren", engine.computeMacrocycle.

**V-TAP-05** Wat doe je met kracht en de tweede duursport in de taper?

- Populatie: Hybride atleten in de taper voor een duurdoel. Ingreep: Krachtvolume omlaag met behoud van intensiteit, of kracht stoppen. Vergelijking: Kracht ongewijzigd doortrainen. Uitkomst: Prestatie op het event, behoud van kracht.
- Cellen: discipline: kracht, fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype. Modifiers: leeftijd.
- Beslissingen nu: B-TAP-05.
- Leeg, terugval canon: Aantal krachtsessies en loopminuten maal 0,8. De inhoud van de krachtsessie verandert niet. Bron: canon "Tapering: de kunst van het aftapereren", planner.buildMacrocycle.

**V-TAP-06** Hoe herstel je na een A-doel?

- Populatie: Duursporters na een wedstrijd, per eventduur. Ingreep: Hersteltijd afgestemd op eventduur en spierschade. Vergelijking: Eén herstelweek. Uitkomst: Herstel, hervatting van training zonder terugval.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype, discipline. Modifiers: leeftijd.
- Beslissingen nu: B-TAP-06.
- Leeg, terugval canon: Eén herstelweek na elk A-doel, ook na een marathon of een meerdaagse. Bron: canon "Meerdere doelen: A-, B- en C-prioriteit", engine.computeMacrocycle.

### EVT Eventspecificiteit en piekfase

**V-EVT-01** Hoe train je rond een B- en een C-doel?

- Populatie: Duursporters met meerdere wedstrijden. Ingreep: Mini-taper voor een B-doel, doortrainen bij een C-doel. Vergelijking: Elke wedstrijd volledig taperen. Uitkomst: Prestatie op het A-doel, resultaat op B en C.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype. Modifiers: geen.
- Beslissingen nu: B-EVT-01, B-EVT-02.
- Leeg, terugval canon: B: twee dagen ervoor en een dag erna Z2, weekdoel maal 0,80. C: dag ervoor Z2. Gelijk voor elk event. Bron: canon "Meerdere doelen: A-, B- en C-prioriteit", engine.EVENT_DAY_RULES, engine.B_EVENT_WEEK_FACTOR.

**V-EVT-02** Hoeveel pieken per jaar en hoe ver uit elkaar?

- Populatie: Duursporters met meerdere A-doelen. Ingreep: Minstens 12 weken tussen pieken. Vergelijking: Kortere afstand. Uitkomst: Prestatie op elk A-doel.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: niveau, doeltype. Modifiers: geen.
- Beslissingen nu: B-EVT-03.
- Leeg, terugval canon: Waarschuwing bij minder dan 12 weken, geen aanpassing van het plan. Bron: canon "Meerdere doelen: A-, B- en C-prioriteit", engine.A_EVENT_MIN_SPACING_WEEKS.

**V-EVT-03** Hoe deel je events in naar eisenprofiel?

- Populatie: Duursporters met een event, per duur, inspanningspatroon en parcours. Ingreep: Indeling op de bepalende fysiologische eis. Vergelijking: Eén standaardprofiel (vlakke tijdrit). Uitkomst: Specificiteit van de voorbereiding.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: discipline, doeltype. Modifiers: omgeving.
- Beslissingen nu: B-EVT-04, B-EVT-05, B-EVT-06, B-EVT-07.
- Leeg, terugval canon: Zeven profielen op duur, patroon en hoogtemeters; de grenzen buiten 8 minuten en 3 uur zijn schattingen. 90 tot 180 minuten constant valt onder drempel en constant. Bron: canon "Specificiteit per eventtype", engine.deriveEventProfile, engine.EVENT_PROFILE_BOUNDS.

**V-EVT-04** Welke harde sessies bereiden voor op elk eventprofiel?

- Populatie: Duursporters in build en piek, per eventprofiel. Ingreep: Sessies op het inspanningspatroon en de intensiteit van het event. Vergelijking: Algemene drempel- en VO2max-sessies. Uitkomst: Prestatie op het event.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype, niveau, urenbudget. Modifiers: trainingsleeftijd.
- Beslissingen nu: B-EVT-08.
- Leeg, terugval canon: Per profiel en fase een vaste lijst. Drempel en constant krijgt in de piek racetempo en als tweede sessie VO2max in 30/15 (besluit Pieter, 18 december 2026); het bewijs daarvoor wordt in CAN04 als regel vastgelegd. Bron: canon "Specificiteit per eventtype", engine.EVENT_PROFILES.

**V-EVT-05** Hoe verschuift de intensiteitsverdeling per eventprofiel?

- Populatie: Duursporters met een event. Ingreep: Verdeling afgestemd op het eventprofiel. Vergelijking: De verdeling van het gekozen model. Uitkomst: Prestatie op het event.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype, urenbudget. Modifiers: geen.
- Beslissingen nu: B-EVT-09.
- Leeg, terugval engine: Vaste verschuivingen van 3 tot 5 procentpunt per profiel, zonder bron. Bron: canon "Specificiteit per eventtype", engine.EVENT_PROFILES.

**V-EVT-06** Hoe lang wordt de lange rit of lange loop?

- Populatie: Duursporters met een lang event en een beperkt urenbudget. Ingreep: Lange sessie groeit naar een deel van de eventduur. Vergelijking: Vast aandeel van het weekvolume. Uitkomst: Prestatie laat in het event, blessures.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype, urenbudget, niveau, discipline. Modifiers: leeftijd, trainingsleeftijd, blessurehistorie.
- Beslissingen nu: B-EVT-10, B-EVT-11.
- Leeg (doeltype: long_steady, run_long), terugval canon: Groeit in build en piek naar 60 tot 75 procent van de eventduur, begrensd door het langste slot. Bron: canon "Lange rit, lange loop en het urenbudget", engine.LONG_SESSION_EVENT_FRACTION, planner.longSessionMinutes.
- Leeg (doeltype: short_steady, threshold_steady, variable, run_short, run_threshold), terugval canon: 35 procent van de week, geen groei naar het event. Bron: canon "Lange rit, lange loop en het urenbudget", engine.EVENT_PROFILES.

**V-EVT-07** Welke kracht past bij een lang duurdoel?

- Populatie: Duursporters die naar een event van meer dan 3 uur toewerken. Ingreep: Laag krachtvolume met hoge intensiteit. Vergelijking: Normaal krachtvolume of geen kracht. Uitkomst: Spiermassa en kracht, bewegingseconomie, eventprestatie.
- Cellen: discipline: kracht; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype, urenbudget. Modifiers: leeftijd, geslacht_cyclus.
- Beslissingen nu: B-EVT-12.
- Leeg (doeltype: long_steady, run_long), terugval canon: Vanaf build 1 of 2 full-body sessies, 1 tot 3 sets, RPE 7 tot 9, geen zware benen binnen 48 uur voor de lange sessie. Bron: canon "Kracht en spierbehoud bij een lang doel", engine.eventProfileForWeek.
- Leeg (doeltype: short_steady, threshold_steady, variable, run_short, run_threshold), terugval engine: Geen eventspecifieke krachtregel: de gewone sessietabel geldt. Bron: planner.SESSION_TABLE.

**V-EVT-08** Hoe bouw je een intervalsessie op?

- Populatie: Duursporters, per sessietype en niveau. Ingreep: Werk- en hersteltijd afgestemd op het doel van de sessie en het niveau. Vergelijking: Vaste blokken met een variabel aantal herhalingen. Uitkomst: Tijd op doelintensiteit, uitvoerbaarheid.
- Cellen: discipline: fiets, loop. Onderscheid: niveau, discipline. Modifiers: leeftijd, trainingsleeftijd, omgeving.
- Beslissingen nu: B-EVT-13, B-EVT-14.
- Leeg, terugval engine: Vaste werk- en hersteltijden per sessietype; alleen het aantal herhalingen schaalt. Geen progressie in blokduur over weken. Bron: planner.buildSessionBlocks, planner.buildRunSessionBlocks.

**V-EVT-09** Hoeveel belasting reserveer je voor de wedstrijddag?

- Populatie: Duursporters in een week met een wedstrijd. Ingreep: Reservering uit eventduur en verwachte intensiteit. Vergelijking: Vaste 70 TSS. Uitkomst: Juiste weekbelasting rond de wedstrijd.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype. Modifiers: geen.
- Beslissingen nu: B-EVT-15.
- Leeg, terugval engine: 70 TSS voor elke wedstrijd, ook voor een proloog en een granfondo. Bron: planner.EVENT_DAY_TSS_RESERVE.

**V-EVT-10** Hoe bereid je voor op meerdaagse events, klimmen, afdalen en technisch terrein?

- Populatie: Duursporters met een meerdaags of bergachtig doel. Ingreep: Opeenvolgende lange dagen, klimblokken, excentrische gewenning. Vergelijking: Voorbereiding als voor een eendaags vlak event. Uitkomst: Prestatie en herstel tussen de dagen, spierschade.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype, discipline. Modifiers: blessurehistorie, omgeving.
- Beslissingen nu: B-EVT-16.
- Leeg, terugval canon: In build en piek klimblokken op 60 tot 70 rpm, een tweede dag van 75 procent naast de lange rit, heuvelwerk en per fase oplopende afdaalminuten. Alle getallen zijn schattingen uit de coachingpraktijk. Een meerdaagse heeft geen eigen weekopbouw of herstel. Bron: canon "Specificiteit per eventtype", engine.eventWorkForWeek.

### BEL Belasting: TSS, CTL/ATL/TSB, ACWR

**V-BEL-01** Welke tijdconstanten beschrijven fitheid en vermoeidheid?

- Populatie: Duursporters, per discipline en niveau. Ingreep: Tijdconstanten per discipline of individueel geschat. Vergelijking: Vaste 42 en 7 dagen. Uitkomst: Voorspelling van prestatie en vermoeidheid.
- Cellen: alle cellen. Onderscheid: discipline, niveau. Modifiers: leeftijd, terugkeer_na_onderbreking.
- Beslissingen nu: B-BEL-01.
- Leeg, terugval canon: 42 en 7 dagen voor elke discipline. Modelconventie, geen bewijsclaim. Bron: canon "Het Fitness-Vermoeidheidsmodel", engine.CTL_TAU, engine.ATL_TAU.

**V-BEL-02** Hoe druk je de belasting van een duursessie uit?

- Populatie: Duursporters met vermogen of tempo. Ingreep: TSS uit genormaliseerd vermogen of tempo. Vergelijking: Tijd in zone of TRIMP. Uitkomst: Vergelijkbaarheid van sessies, verband met adaptatie.
- Cellen: discipline: fiets, loop. Onderscheid: discipline. Modifiers: omgeving, meetmiddelen.
- Beslissingen nu: B-BEL-02.
- Leeg, terugval canon: IF-kwadraat maal uren maal 100, begrensd op 400. Bij lopen op gemiddelde snelheid zonder hellingcorrectie. Bron: canon "Training Stress Score en FTP", engine.computeETLForActivity, engine.computeRunningLoad.

**V-BEL-03** Welke bron gebruik je als de beste meting ontbreekt?

- Populatie: Duursporters zonder vermogensmeter of drempeltempo. Ingreep: Hartslag tegen LTHR, daarna een schatting. Vergelijking: Sessie weglaten. Uitkomst: Volledige en onvertekende belastingsreeks.
- Cellen: discipline: fiets, loop. Onderscheid: discipline. Modifiers: omgeving, meetmiddelen, medicatie.
- Beslissingen nu: B-BEL-03.
- Leeg, terugval canon: Vermogen, dan hartslag tegen LTHR, dan suffer score, dan een vaste waarde per uur. De terugvalbronnen tellen even zwaar mee als gemeten vermogen. Bron: canon "Training Stress Score en FTP", engine.computeETLForActivity, engine.computeHrTSS.

**V-BEL-04** Hoe weeg je activiteiten buiten de drie disciplines?

- Populatie: Hybride atleten die ook zwemmen, wandelen of iets anders doen. Ingreep: Belasting uit hartslag of ervaren zwaarte. Vergelijking: Vaste waarde per uur. Uitkomst: Volledige belastingsreeks.
- Cellen: alle cellen. Onderscheid: geen. Modifiers: meetmiddelen.
- Beslissingen nu: B-BEL-04.
- Leeg, terugval engine: Vaste waarden per uur (zwemmen 65, hike 35, wandelen 20, overig 40), zonder bron. Bron: engine.computeETLForActivity.

**V-BEL-05** Hoe druk je de belasting van een krachtsessie uit?

- Populatie: Hybride atleten die kracht loggen. Ingreep: Belasting uit sets, nabijheid tot falen en spiergroep. Vergelijking: Duur maal ervaren zwaarte (sessie-RPE). Uitkomst: Verband met vermoeidheid en herstel.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: trainingsleeftijd, meetmiddelen.
- Beslissingen nu: B-BEL-05.
- Leeg, terugval engine: Eigen formule met vier factoren, begrensd op 250. Niet gevalideerd. Bron: engine.computeETLForHevyWorkout.

**V-BEL-06** Tel je fietsen, lopen en kracht op in één belastingsreeks?

- Populatie: Hybride atleten met drie disciplines. Ingreep: Gescheiden reeksen per discipline plus een totaal. Vergelijking: Eén gecombineerde reeks. Uitkomst: Voorspelling van vermoeidheid per weefsel, blessures.
- Cellen: alle cellen. Onderscheid: discipline. Modifiers: geen.
- Beslissingen nu: B-BEL-06.
- Leeg, terugval engine: Fietsen en lopen delen één duurreeks, kracht staat apart en telt niet in TSB, ACWR en readiness. Lopen heeft daarnaast een eigen ACWR. Bron: engine.buildDailyETLSeries.

**V-BEL-07** Voorspelt de verhouding tussen acute en chronische belasting overbelasting?

- Populatie: Duursporters, per discipline. Ingreep: ACWR met grenzen 1,3 en 1,5. Vergelijking: Absolute weekstijging of sprong in één sessie. Uitkomst: Blessures, niet-functionele overreaching.
- Cellen: alle cellen. Onderscheid: discipline, niveau. Modifiers: blessurehistorie.
- Beslissingen nu: B-BEL-07.
- Leeg, terugval canon: ATL gedeeld door CTL met grenzen 1,3 en 1,5 op de duurreeks. Bij een lage CTL is de ratio instabiel; alleen de loopvariant heeft een ondergrens. Bron: canon "Het Fitness-Vermoeidheidsmodel", engine.detectOverreaching.

**V-BEL-08** Zeggen monotony en strain iets over overbelasting?

- Populatie: Duursporters met dagelijkse belastingsdata. Ingreep: Monotony en strain als waarschuwing. Vergelijking: Geen bewaking van variatie. Uitkomst: Ziekte, overtraining.
- Cellen: alle cellen. Onderscheid: urenbudget. Modifiers: geen.
- Beslissingen nu: B-BEL-08.
- Leeg, terugval engine: Monotony boven 2,5 en strain boven 6000 geven een vlag; bij weinig trainingsdagen is monotony vanzelf laag. Bron: engine.computeLoadMetrics, engine.detectOverreaching.

**V-BEL-09** Bij welke TSB is een atleet te vermoeid?

- Populatie: Duursporters, per niveau en belasting. Ingreep: Grenzen relatief aan CTL of individueel bepaald. Vergelijking: Vaste grenzen op -20 en -30. Uitkomst: Prestatie in kwaliteitssessies, overreaching.
- Cellen: alle cellen. Onderscheid: niveau, urenbudget. Modifiers: leeftijd, slaap_stress.
- Beslissingen nu: B-BEL-09.
- Leeg, terugval canon: Vaste grenzen -20 en -30 voor elk niveau, instelbaar door de atleet. Bron: canon "Het Fitness-Vermoeidheidsmodel", engine.detectOverreaching.

**V-BEL-10** Welke intensiteit reken je per zone bij het plannen?

- Populatie: Duursporters, per discipline. Ingreep: Geplande IF per zone uit het midden van de zone. Vergelijking: Achteraf gemeten IF. Uitkomst: Overeenkomst tussen geplande en gerealiseerde belasting.
- Cellen: discipline: fiets, loop. Onderscheid: discipline. Modifiers: geen.
- Beslissingen nu: B-BEL-10.
- Leeg (discipline: fiets), terugval engine: Vaste IF per zone (0,50 tot 1,12, sweetspot 0,90). Bron: engine.ZONE_IF.
- Leeg (discipline: loop), terugval engine: Vaste IF per loopzone (0,70 tot 1,20), eigen synthese. Bron: canon "Hardloopzones en de koppeling met de fietsanalyse", engine.RUN_ZONE_IF.

### ZON Zones en drempels: FTP, LTHR, drempeltempo

**V-ZON-01** Welke zonegrenzen gelden voor fietsvermogen?

- Populatie: Fietsers met een vermogensmeter. Ingreep: Zones op FTP of op twee drempels (LT1 en LT2). Vergelijking: Coggan-zones op FTP. Uitkomst: Juiste intensiteit per sessie.
- Cellen: discipline: fiets. Onderscheid: niveau. Modifiers: trainingsleeftijd, omgeving, meetmiddelen.
- Beslissingen nu: B-ZON-01.
- Leeg, terugval canon: Vijf zones op 55, 75, 90 en 105 procent van FTP, sweetspot 88 tot 94. LT1 wordt niet apart bepaald en ligt bij 75 procent. Bron: canon "Trainingszones", planner.zoneWatts.

**V-ZON-02** Welke hartslagzones gelden en waarop veranker je ze?

- Populatie: Duursporters zonder vermogen of tempo, per discipline. Ingreep: Zones op LTHR per discipline. Vergelijking: Zones op HRmax. Uitkomst: Juiste intensiteit per sessie.
- Cellen: discipline: fiets, loop. Onderscheid: discipline. Modifiers: leeftijd, geslacht_cyclus, omgeving, meetmiddelen, medicatie.
- Beslissingen nu: B-ZON-02.
- Leeg, terugval canon: Op LTHR per discipline (Friel); zonder LTHR op HRmax; zonder hartslag op suffer score per uur. Bron: canon "Hartslagzones op LTHR voor het fietsen", engine.HR_ZONE_LTHR_BOUNDS, engine.activityZoneClassification.

**V-ZON-03** Welke zonegrenzen gelden voor looptempo?

- Populatie: Lopers met een bekend drempeltempo. Ingreep: Zes zones op drempelsnelheid of op critical speed. Vergelijking: Zones op hartslag. Uitkomst: Juiste intensiteit per sessie.
- Cellen: discipline: loop. Onderscheid: niveau. Modifiers: omgeving, meetmiddelen.
- Beslissingen nu: B-ZON-03.
- Leeg, terugval canon: Zes zones op 72, 83, 95, 102 en 114 procent van de drempelsnelheid. Bron: canon "Hardloopzones en de koppeling met de fietsanalyse", engine.RUN_ZONE_BOUNDS.

**V-ZON-04** Hoe vertaal je zones naar de drie banden van de intensiteitsverdeling?

- Populatie: Duursporters in twee disciplines. Ingreep: Grens laag en midden op LT1, midden en hoog op LT2. Vergelijking: Vaste toewijzing van zones aan banden. Uitkomst: Vergelijkbare verdeling over disciplines.
- Cellen: discipline: fiets, loop. Onderscheid: discipline. Modifiers: geen.
- Beslissingen nu: B-ZON-04.
- Leeg, terugval canon: Z1 en Z2 laag, Z3 midden, Z4 en hoger hoog. Per sessie één band, op het sessiegemiddelde. Bron: canon "Trainingsintensiteitsverdeling", engine.zoneToCategory.

**V-ZON-05** Wat doe je zonder ingestelde drempel?

- Populatie: Nieuwe atleten zonder FTP, LTHR of drempeltempo. Ingreep: Schatting uit eerste trainingsdata of een test. Vergelijking: Een aangenomen standaardwaarde. Uitkomst: Bruikbare zones en belasting vanaf de eerste week.
- Cellen: discipline: fiets, loop. Onderscheid: discipline, niveau. Modifiers: leeftijd, geslacht_cyclus, meetmiddelen.
- Beslissingen nu: B-ZON-05.
- Leeg, terugval engine: De belasting rekent zonder instelling met HRmax 197, de waarde van één atleet; zonder FTP telt een rit op hartslag, Relative Effort of duur (FIE-03). De planner schrijft zonder FTP geen watt voor en plaatst zonder drempeltempo geen loopsessie. Bron: engine.DEFAULT_HR_MAX.

**V-ZON-06** Hoe schat je drempels uit trainingsdata en hoe vaak herijk je?

- Populatie: Duursporters die niet regelmatig testen. Ingreep: Schatting uit beste inspanningen in een rollend venster. Vergelijking: Periodieke test. Uitkomst: Nauwkeurigheid van de drempel.
- Cellen: discipline: fiets, loop. Onderscheid: discipline, niveau. Modifiers: meetmiddelen.
- Beslissingen nu: B-ZON-06.
- Leeg, terugval canon: FTP rollend over 60 dagen; LTHR en drempeltempo als suggestie met een dode band. Bron: canon "Drempelsuggesties uit trainingsdata", engine.rollingFtp, engine.suggestThresholds.

**V-ZON-07** Wanneer gebruik je critical power en W' in plaats van FTP?

- Populatie: Fietsers met wisselende inspanningen. Ingreep: CP en W' voor het plannen en beoordelen van intervallen. Vergelijking: FTP alleen. Uitkomst: Voorspelling van uitputting.
- Cellen: discipline: fiets. Onderscheid: doeltype. Modifiers: meetmiddelen.
- Beslissingen nu: B-ZON-07.
- Leeg, terugval canon: CP en W'bal worden berekend en getoond, maar sturen geen enkele planbeslissing. Bron: canon "W'bal en Critical Power", engine.computeCriticalPower, engine.computeWbal.

**V-ZON-08** Tegen welke norm beoordeel je een vermogensprofiel?

- Populatie: Fietsers, per geslacht en leeftijd. Ingreep: Normtabel per geslacht en leeftijdsgroep. Vergelijking: Eén tabel voor mannen. Uitkomst: Juiste typering van sterktes en zwaktes.
- Cellen: discipline: fiets. Onderscheid: geen. Modifiers: leeftijd, geslacht_cyclus.
- Beslissingen nu: B-ZON-08.
- Leeg, terugval engine: Alleen de mannentabel. Bron: engine.POWER_PROFILE_MALE.

**V-ZON-09** Hoe veranker je de intensiteit van krachttraining?

- Populatie: Hybride atleten die kracht trainen. Ingreep: RPE of herhalingen in reserve, of procent van 1RM. Vergelijking: Geen anker. Uitkomst: Juiste prikkel per set.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: trainingsleeftijd, meetmiddelen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Leeg, terugval geen: De engine schrijft geen intensiteit voor krachtsets voor, behalve RPE 7 tot 9 bij een lang doel.

### INT Concurrent training en interferentie

**V-INT-01** Hoe sterk remt duurtraining kracht en spiergroei, per modaliteit?

- Populatie: Hybride atleten die duur en kracht combineren. Ingreep: Lopen naast kracht. Vergelijking: Fietsen naast kracht. Uitkomst: Kracht, spiermassa, explosiviteit.
- Cellen: alle cellen. Onderscheid: discipline, niveau, urenbudget. Modifiers: geslacht_cyclus, trainingsleeftijd, energiebeschikbaarheid.
- Beslissingen nu: B-INT-01.
- Regels: INT-01, INT-02.

**V-INT-02** Hoeveel tijd moet er tussen een duursessie en een krachtsessie zitten, en in welke volgorde?

- Populatie: Hybride atleten met duur en kracht op dezelfde of opeenvolgende dagen. Ingreep: Minstens 6 uur ertussen, of op aparte dagen. Vergelijking: Direct na elkaar. Uitkomst: Krachtontwikkeling, kwaliteit van de duursessie.
- Cellen: alle cellen. Onderscheid: discipline, urenbudget. Modifiers: trainingsleeftijd, slaap_stress.
- Beslissingen nu: B-INT-02, B-INT-05.
- Regels: INT-03, INT-04, INT-05, INT-09.

**V-INT-03** Hoe meet je hoe zwaar een beensessie op de benen drukt?

- Populatie: Hybride atleten die beentraining loggen. Ingreep: Score uit sets, oefening, spiergroep en nabijheid tot falen. Vergelijking: Sessie op naam of split. Uitkomst: Voorspelling van prestatieverlies in de volgende duursessie.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: trainingsleeftijd, meetmiddelen.
- Beslissingen nu: B-INT-03.
- Regels: INT-06.

**V-INT-04** Hoe lang na een beensessie is harde duurtraining beperkt?

- Populatie: Hybride atleten na zware beentraining. Ingreep: Intensiteitsplafond van 24 tot 96 uur, naar zwaarte. Vergelijking: Geen beperking. Uitkomst: Kwaliteit van de harde duursessie, blessures.
- Cellen: discipline: fiets, loop. Onderscheid: discipline, niveau. Modifiers: leeftijd, geslacht_cyclus, trainingsleeftijd.
- Beslissingen nu: B-INT-04.
- Regels: INT-07, INT-08.

**V-INT-05** Wanneer geeft een loop zoveel spierschade dat benen moeten wachten?

- Populatie: Lopers die ook beentraining doen. Ingreep: Wachttijd na afdalen of zeer intensief lopen. Vergelijking: Dezelfde wachttijd als na een gewone loop. Uitkomst: Krachtprestatie, spierpijn, blessures.
- Cellen: discipline: loop, kracht. Onderscheid: niveau. Modifiers: trainingsleeftijd, omgeving.
- Beslissingen nu: B-INT-06.
- Regels: INT-10.

**V-INT-06** Hoeveel beentraining houdt een duursporter per week aan?

- Populatie: Duursporters met kracht als ondersteuning. Ingreep: Eén of twee zware beensessies per week. Vergelijking: Geen beentraining. Uitkomst: Bewegingseconomie, duurprestatie, blessures.
- Cellen: discipline: kracht; doeltype: base, ftp, vo2max, fatloss, maintenance, short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype, urenbudget. Modifiers: leeftijd, geslacht_cyclus.
- Beslissingen nu: B-INT-07.
- Regels: INT-11, INT-12, INT-14.

**V-INT-07** Wat vervalt eerst als kracht en duur niet allebei in de week passen?

- Populatie: Hybride atleten met te weinig dagen of uren. Ingreep: Het ondersteunende onderdeel inkorten. Vergelijking: Alles evenredig inkorten. Uitkomst: Prestatie op het hoofddoel, behoud van het andere onderdeel.
- Cellen: alle cellen. Onderscheid: doeltype, urenbudget. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: INT-13.

**V-INT-08** Hoeveel duurtraining past naast kracht als hoofddoel?

- Populatie: Krachtsporters die ook lopen of fietsen. Ingreep: Duur op behoudsniveau. Vergelijking: Duur die elke week opbouwt. Uitkomst: Krachtwinst, behoud van duurvermogen.
- Cellen: discipline: fiets, loop; doeltype: strength, hypertrophy. Onderscheid: discipline. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: INT-15.

### KRA Krachttraining: niveau, frequentie, volume, zwaarte, progressie, e1RM

**V-KRA-01** Hoe schat je de maximale kracht uit een set?

- Populatie: Krachtsporters die sets tot dicht bij falen loggen. Ingreep: Formule passend bij het aantal herhalingen. Vergelijking: Epley voor elk aantal herhalingen. Uitkomst: Nauwkeurigheid van de e1RM.
- Cellen: discipline: kracht. Onderscheid: geen. Modifiers: trainingsleeftijd, meetmiddelen.
- Beslissingen nu: B-KRA-01.
- Regels: KRA-01.

**V-KRA-02** Wanneer is krachtvooruitgang echt en wanneer stagneert hij?

- Populatie: Krachtsporters met een e1RM-trend. Ingreep: Grens op de test-hertestvariatie. Vergelijking: Elke verandering telt. Uitkomst: Juiste signalering van progressie en plateau.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: trainingsleeftijd.
- Beslissingen nu: B-KRA-02.
- Regels: KRA-02, KRA-03.

**V-KRA-03** Hoeveel sets per spiergroep per week?

- Populatie: Hybride atleten, per krachtniveau en hoofddoel. Ingreep: Volume per niveau en doel (behoud, kracht, spiergroei). Vergelijking: Tien sets voor iedereen. Uitkomst: Kracht, spiermassa, herstel naast duurtraining.
- Cellen: discipline: kracht. Onderscheid: niveau, doeltype, urenbudget. Modifiers: leeftijd, geslacht_cyclus, trainingsleeftijd, energiebeschikbaarheid.
- Beslissingen nu: B-KRA-03.
- Regels: KRA-04, KRA-05, KRA-06, KRA-07, KRA-26, KRA-27, KRA-28.

**V-KRA-04** Hoe verhoog je de belasting van sessie tot sessie?

- Populatie: Krachtsporters, per niveau. Ingreep: Dubbele progressie op herhalingen en gewicht. Vergelijking: Vaste gewichtsstappen of percentages. Uitkomst: Krachttoename, naleving.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: leeftijd, trainingsleeftijd, terugkeer_na_onderbreking, materiaal_en_faciliteiten.
- Beslissingen nu: B-KRA-04.
- Regels: KRA-10, KRA-11.

**V-KRA-05** Welke indeling van krachtsessies past bij welke frequentie?

- Populatie: Hybride atleten met 1 tot 4 krachtsessies per week. Ingreep: Full body bij lage frequentie, split bij hoge. Vergelijking: Push, pull, benen bij elke frequentie. Uitkomst: Prikkelfrequentie per spiergroep, herstel.
- Cellen: discipline: kracht. Onderscheid: urenbudget, doeltype. Modifiers: trainingsleeftijd, blessurehistorie, materiaal_en_faciliteiten.
- Beslissingen nu: B-KRA-05.
- Regels: KRA-13, KRA-14.

**V-KRA-06** Hoe vaak train je kracht naast duursport, per fase?

- Populatie: Duursporters met kracht als ondersteuning. Ingreep: Twee sessies in de opbouw, één als onderhoud. Vergelijking: Geen kracht of het hele jaar dezelfde frequentie. Uitkomst: Duurprestatie, behoud van kracht.
- Cellen: discipline: kracht; doeltype: base, ftp, vo2max, fatloss, maintenance, short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype, urenbudget, niveau. Modifiers: leeftijd, geslacht_cyclus, trainingsleeftijd.
- Beslissingen nu: B-KRA-06.
- Regels: KRA-15, KRA-28.

**V-KRA-07** Wat neem je aan als de zwaarte van een set niet gelogd is?

- Populatie: Krachtsporters die geen RPE loggen. Ingreep: Schatting uit eerdere sessies of uit herhalingen tegen e1RM. Vergelijking: Vaste RPE. Uitkomst: Juiste belasting en beenbelasting.
- Cellen: discipline: kracht. Onderscheid: geen. Modifiers: meetmiddelen.
- Beslissingen nu: B-KRA-07.
- Regels: KRA-22.

**V-KRA-08** Hoe vaak train je per week met kracht of spiermassa als hoofddoel?

- Populatie: Volwassenen met kracht of spiermassa als hoofddoel, met en zonder duursport. Ingreep: Twee, drie of vier trainingen per week. Vergelijking: Eén training per week. Uitkomst: Kracht, spiermassa, volhouden.
- Cellen: discipline: kracht; doeltype: strength, hypertrophy. Onderscheid: niveau, doeltype. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-17, KRA-25.

**V-KRA-09** Hoe bepaal je het krachtniveau?

- Populatie: Iedereen die met kracht begint of doorgaat. Ingreep: Maanden regelmatige krachttraining. Vergelijking: Niveau uit de duursport, of kracht naar lichaamsgewicht. Uitkomst: Passende zwaarte en progressie.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-12.

**V-KRA-10** Hoe begint iemand zonder krachtervaring?

- Populatie: Beginners in kracht, ook fitte duursporters. Ingreep: Eerste weken licht en met weinig sets. Vergelijking: Meteen de gewone zwaarte. Uitkomst: Spierpijn, kwaliteit van duursessies, kracht, volhouden.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-18.

**V-KRA-11** Hoe hervat je kracht na een pauze?

- Populatie: Krachtsporters na drie weken of langer zonder kracht. Ingreep: Lager gewicht en minder sets, daarna terug. Vergelijking: Verder op het oude gewicht. Uitkomst: Spierschade, tijd tot het oude niveau.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-19.

**V-KRA-12** Hoe ziet kracht eruit in een lichtere week, en hoe vaak komt die zonder wedstrijd?

- Populatie: Mensen die kracht trainen, met en zonder duurdoel. Ingreep: Minder sets en minder inspanning. Vergelijking: Doortrainen of helemaal stoppen. Uitkomst: Kracht, spiermassa, herstel.
- Cellen: discipline: kracht. Onderscheid: doeltype, niveau. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-20, KRA-21.

**V-KRA-13** Hoe zwaar en hoe dicht bij falen zijn de sets?

- Populatie: Mensen die kracht trainen, per hoofddoel. Ingreep: Zware sets met herhalingen in reserve. Vergelijking: Lichte sets of sets tot falen. Uitkomst: Maximale kracht, spiermassa, herstel naast duurtraining.
- Cellen: discipline: kracht. Onderscheid: doeltype. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-08, KRA-09.

**V-KRA-14** Wat verandert er zonder zware gewichten?

- Populatie: Mensen die thuis of met weinig materiaal trainen. Ingreep: Veel herhalingen dicht bij falen. Vergelijking: Zware gewichten. Uitkomst: Kracht, spiermassa.
- Cellen: discipline: kracht. Onderscheid: doeltype. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-23.

**V-KRA-15** Hoe weinig kracht is genoeg om vast te houden wat je hebt?

- Populatie: Mensen die kracht tijdelijk terugzetten, ook boven de 60. Ingreep: Eén training per week op gelijk gewicht. Vergelijking: Stoppen of doortrainen. Uitkomst: Behoud van kracht en spiermassa.
- Cellen: discipline: kracht. Onderscheid: doeltype. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-16.

**V-KRA-16** Wat staat er in een krachttraining van 30, 45 of 60 minuten?

- Populatie: Mensen met een vast tijdvak voor kracht. Ingreep: Vaste bewegingen, minder sets bij minder tijd. Vergelijking: Eén vaste training van 60 minuten. Uitkomst: Kracht per bestede minuut, volledigheid.
- Cellen: discipline: kracht. Onderscheid: urenbudget. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: KRA-24.

### LOP Hardlopen: loopbelasting, opbouw, lange loop

**V-LOP-01** Hoe druk je de belasting van een loop uit?

- Populatie: Lopers, met en zonder drempeltempo. Ingreep: rTSS uit hellinggecorrigeerd tempo. Vergelijking: Afstand of tijd. Uitkomst: Verband met vermoeidheid en blessures.
- Cellen: discipline: loop. Onderscheid: niveau. Modifiers: omgeving, meetmiddelen.
- Beslissingen nu: B-LOP-01.
- Regels: LOP-01.

**V-LOP-02** Hoe snel mag het weekvolume lopen stijgen?

- Populatie: Lopers, per niveau en loophistorie. Ingreep: Stijging afgestemd op huidig volume en historie. Vergelijking: Tien procent per week. Uitkomst: Loopblessures.
- Cellen: discipline: loop. Onderscheid: niveau, doeltype. Modifiers: leeftijd, geslacht_cyclus, trainingsleeftijd, blessurehistorie, energiebeschikbaarheid, terugkeer_na_onderbreking.
- Beslissingen nu: B-LOP-02.
- Regels: LOP-02, LOP-03, LOP-12, LOP-15, LOP-16, LOP-17, LOP-21, LOP-22.

**V-LOP-03** Hoeveel langer mag één loop zijn dan de langste van de afgelopen maand?

- Populatie: Lopers die hun lange loop opbouwen. Ingreep: Begrenzing op 10 procent boven de langste loop van 30 dagen. Vergelijking: Geen begrenzing per loop. Uitkomst: Loopblessures.
- Cellen: discipline: loop. Onderscheid: niveau. Modifiers: trainingsleeftijd, blessurehistorie.
- Beslissingen nu: B-LOP-03.
- Regels: LOP-04, LOP-12.

**V-LOP-04** Voegt ACWR op loopbelasting iets toe aan de sprongregel?

- Populatie: Lopers. Ingreep: ACWR als tweede bewaking. Vergelijking: Alleen de sprongregel. Uitkomst: Loopblessures.
- Cellen: discipline: loop. Onderscheid: niveau. Modifiers: blessurehistorie.
- Beslissingen nu: B-LOP-04.
- Regels: LOP-05.

**V-LOP-05** Hoeveel loop je als lopen de tweede sport is?

- Populatie: Fietsers die lopen erbij doen. Ingreep: Loopvolume en frequentie voor behoud of opbouw naast fietsen. Vergelijking: Geen lopen. Uitkomst: Behoud van loopbelastbaarheid, interferentie met fietsen en kracht.
- Cellen: discipline: loop; doeltype: base, ftp, vo2max, fatloss, maintenance, short_steady, threshold_steady, variable, long_steady, strength, hypertrophy. Onderscheid: urenbudget, niveau. Modifiers: trainingsleeftijd, blessurehistorie.
- Beslissingen nu: B-LOP-05.
- Regels: LOP-06, LOP-14.

**V-LOP-06** Hoe plan je lopen als het drempeltempo onbekend is?

- Populatie: Lopers zonder drempeltempo. Ingreep: Plannen op hartslag of ervaren zwaarte. Vergelijking: Geen loopsessies plannen. Uitkomst: Bruikbaar loopplan vanaf de eerste week.
- Cellen: discipline: loop. Onderscheid: niveau. Modifiers: meetmiddelen.
- Beslissingen nu: B-LOP-06.
- Regels: LOP-07, LOP-08, LOP-11, LOP-13, LOP-20.

**V-LOP-07** Hoe verdeel je lange loop, kwaliteitsloop en rustige loop over de week?

- Populatie: Lopers met 2 tot 6 loopsessies. Ingreep: Spreiding van zware loopdagen. Vergelijking: Willekeurige volgorde. Uitkomst: Kwaliteit van de sessies, blessures.
- Cellen: discipline: loop. Onderscheid: urenbudget, niveau. Modifiers: blessurehistorie.
- Beslissingen nu: B-LOP-07.
- Regels: LOP-09, LOP-18, LOP-19.

**V-LOP-08** Wat zeggen efficiency en aerobe ontkoppeling over de basisconditie?

- Populatie: Lopers en fietsers met hartslag. Ingreep: Trend van EF en ontkoppeling als maat voor aerobe basis. Vergelijking: Alleen tempo of vermogen. Uitkomst: Signaal voor het einde van de basisfase.
- Cellen: discipline: fiets, loop. Onderscheid: niveau. Modifiers: omgeving, meetmiddelen.
- Beslissingen nu: B-LOP-08.
- Regels: LOP-10.

### FIE Fietsen: beginnen, herstarten, opbouw, FTP

**V-FIE-01** Hoe begin je met fietsen zonder rithistorie?

- Populatie: Volwassenen die niet of nauwelijks fietsen. Ingreep: Vast beginschema in minuten op lage intensiteit. Vergelijking: Direct trainen naar beschikbare tijd of CTL-doel. Uitkomst: Volhouden, klachten, conditie.
- Cellen: discipline: fiets. Onderscheid: niveau. Modifiers: trainingsleeftijd, blessurehistorie.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: FIE-01, FIE-02, FIE-14.

**V-FIE-02** Hoeveel ritten per week heb je nodig, en hoe voeg je er een toe?

- Populatie: Fietsers met 1 tot 3 ritten per week. Ingreep: Meer ritdagen. Vergelijking: Dezelfde tijd in minder ritten. Uitkomst: VO2max, vermogen, volhouden.
- Cellen: discipline: fiets. Onderscheid: urenbudget. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: FIE-09, FIE-10.

**V-FIE-03** Hoe snel mogen het weekvolume en de langste rit groeien bij weinig fietsuren?

- Populatie: Fietsers op niveau novice. Ingreep: Plafond in minuten per week en per rit. Vergelijking: Alleen een CTL-plafond, of de tienprocentregel van het lopen. Uitkomst: Klachten, duurvermogen.
- Cellen: discipline: fiets. Onderscheid: niveau. Modifiers: leeftijd.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: FIE-05, FIE-06, FIE-09.

**V-FIE-04** Wanneer komen de eerste intervallen, en wanneer sessies op watts?

- Populatie: Beginnende en weinig trainende fietsers. Ingreep: Intervallen na een inleiding. Vergelijking: Intervallen vanaf de eerste week of nooit. Uitkomst: VO2max, vermogen, spierschade, volhouden.
- Cellen: discipline: fiets. Onderscheid: niveau. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: FIE-07, FIE-08.

**V-FIE-05** Hoe plan je fietsen zonder bekende FTP, en wat telt als FTP?

- Populatie: Fietsers zonder vermogensmeter of recente test. Ingreep: Sturen op gevoel en duur, met een eenvoudige test later. Vergelijking: Een aangenomen FTP. Uitkomst: Juiste intensiteit en belasting.
- Cellen: discipline: fiets. Onderscheid: niveau. Modifiers: omgeving, meetmiddelen.
- Beslissingen nu: B-ZON-05, B-ZON-06.
- Regels: FIE-03, FIE-04, FIE-13.

**V-FIE-06** Hoe herstart je na een periode zonder fietsen?

- Populatie: Fietsers die een maand of langer niet reden. Ingreep: Korter beginnen en de FTP verlagen. Vergelijking: Verdergaan op het oude niveau. Uitkomst: Tijd tot het oude niveau, klachten.
- Cellen: discipline: fiets. Onderscheid: niveau. Modifiers: terugkeer_na_onderbreking.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: FIE-11.

**V-FIE-07** Hoeveel weken en welke langste rit vraagt een fietsdoel?

- Populatie: Recreatieve fietsers met een tocht of wedstrijd. Ingreep: Plan vanaf de langste rit van nu. Vergelijking: Vast aantal weken per doel. Uitkomst: Doel gehaald, klachten.
- Cellen: discipline: fiets. Onderscheid: niveau, doeltype. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: FIE-12.

### VOE Voeding: energie, macro's, fueling

**V-VOE-01** Hoeveel eiwit per dag?

- Populatie: Hybride atleten, per doel en energiebalans. Ingreep: Eiwitinname afgestemd op doel, energietekort en leeftijd. Vergelijking: Vaste 2,0 g per kg. Uitkomst: Spiermassa, herstel.
- Cellen: alle cellen. Onderscheid: doeltype. Modifiers: leeftijd, geslacht_cyclus, energiebeschikbaarheid.
- Beslissingen nu: B-VOE-01.
- Leeg, terugval canon: 2,0 g per kg lichaamsgewicht voor iedereen. Bron: canon "Macrodoelen bij concurrent training", engine.MACRO_PROTEIN_G_PER_KG.

**V-VOE-02** Hoeveel koolhydraten en vet per dag?

- Populatie: Hybride atleten, per trainingsbelasting. Ingreep: Koolhydraten in g per kg naar trainingsbelasting van de dag. Vergelijking: Koolhydraten als restpost na eiwit en vet. Uitkomst: Trainingskwaliteit, herstel, glycogeen.
- Cellen: alle cellen. Onderscheid: urenbudget, doeltype. Modifiers: geslacht_cyclus, energiebeschikbaarheid.
- Beslissingen nu: B-VOE-01, B-VOE-05.
- Regels: VOE-01, VOE-02.
- Terugval buiten de regels, terugval canon: Vet 25 procent van de energie en eiwit vast; koolhydraten zijn de rest van het kcal-doel. De band per dagklasse (VOE-01) staat ernaast, maar stuurt het getal nog niet (F3). Bron: canon "Macrodoelen bij concurrent training", engine.macroTargets.

**V-VOE-03** Hoe bepaal je de energiebehoefte?

- Populatie: Hybride atleten. Ingreep: Schatting uit rustmetabolisme en trainingsenergie. Vergelijking: Een zelf ingesteld doel. Uitkomst: Energiebalans, energiebeschikbaarheid.
- Cellen: alle cellen. Onderscheid: urenbudget. Modifiers: leeftijd, geslacht_cyclus, energiebeschikbaarheid.
- Beslissingen nu: B-VOE-02.
- Regels: VOE-03, VOE-04.
- Terugval buiten de regels, terugval geen: De rustdagbasis komt nog uit het zelf ingestelde doel; het dagdoel uit inname en trendgewicht volgt in F3b. Geen schatting van energiebeschikbaarheid. Bron: engine.macroTargets.

**V-VOE-04** Hoe train je tijdens een energietekort?

- Populatie: Hybride atleten die vet willen verliezen. Ingreep: Volume omlaag, intensiteit en kracht behouden, tekort begrensd. Vergelijking: Training ongewijzigd. Uitkomst: Vetverlies, behoud van spiermassa en vermogen.
- Cellen: doeltype: fatloss. Onderscheid: discipline, niveau. Modifiers: leeftijd, geslacht_cyclus, energiebeschikbaarheid.
- Beslissingen nu: B-VOE-03.
- Leeg, terugval engine: Volume maal 0,85, opbouw maal 0,8 en geen harde sessies, terwijl de vlag zegt dat intensiteit beschermd wordt. Geen grens aan het tekort, geen eigen krachtregel. Bron: engine.GOAL_PROFILES.

**V-VOE-05** Bij welke inname lijdt het herstel?

- Populatie: Hybride atleten die voeding loggen. Ingreep: Grenzen relatief aan lichaamsgewicht en trainingsbelasting. Vergelijking: Absolute grenzen in kcal. Uitkomst: Herstel, readiness.
- Cellen: alle cellen. Onderscheid: geen. Modifiers: geslacht_cyclus, energiebeschikbaarheid, meetmiddelen.
- Beslissingen nu: B-VOE-04.
- Leeg, terugval canon: Eiwit 1,6 en 2,0 g per kg; energie 1500 en 1800 kcal als absolute grens, ongeacht lichaamsgewicht en training. Bron: canon "Readiness Score", engine.NUTRITION_READINESS.

**V-VOE-06** Hoeveel koolhydraten en vocht tijdens een sessie?

- Populatie: Duursporters in sessies langer dan een uur. Ingreep: Koolhydraten per uur naar duur en intensiteit. Vergelijking: Geen inname. Uitkomst: Prestatie, maag-darmklachten.
- Cellen: discipline: fiets, loop. Onderscheid: doeltype, urenbudget. Modifiers: geslacht_cyclus, omgeving.
- Beslissingen nu: B-VOE-05.
- Regels: VOE-05, VOE-07, VOE-08, VOE-12.

**V-VOE-07** Hoe eet je in de dagen voor een wedstrijd?

- Populatie: Duursporters voor een event van meer dan 90 minuten. Ingreep: Koolhydraatlading. Vergelijking: Normale voeding. Uitkomst: Prestatie op het event.
- Cellen: discipline: fiets, loop; doeltype: short_steady, threshold_steady, variable, long_steady, run_short, run_threshold, run_long. Onderscheid: doeltype. Modifiers: geslacht_cyclus.
- Beslissingen nu: geen, de engine beslist hier niets.
- Leeg, terugval geen: Geen regel.

**V-VOE-08** Wat eet je voor en na een sessie?

- Populatie: Hybride atleten rond een geplande duur- of krachtsessie. Ingreep: Koolhydraten 1 tot 4 uur vooraf naar duur en klasse, eiwit kort na de sessie, snel bijvullen alleen bij een volgende kwaliteitssessie. Vergelijking: Gewone maaltijden zonder afstemming op de sessie. Uitkomst: Trainingskwaliteit, spiereiwitsynthese, glycogeenherstel.
- Cellen: alle cellen. Onderscheid: discipline. Modifiers: geen.
- Beslissingen nu: B-VOE-05.
- Regels: VOE-06, VOE-09, VOE-10.

**V-VOE-09** Helpt eiwit voor het slapen?

- Populatie: Hybride atleten op kracht- en zware duurdagen. Ingreep: 30 tot 40 g caseine voor het slapen. Vergelijking: Geen eiwit voor het slapen. Uitkomst: Nachtelijke spiereiwitsynthese, winst in spiermassa en kracht.
- Cellen: alle cellen. Onderscheid: discipline. Modifiers: geen.
- Beslissingen nu: B-VOE-05.
- Regels: VOE-11.

### HER Herstel en readiness: slaap, HRV, overreaching

**V-HER-01** Uit welke signalen bestaat readiness en hoe weeg je ze?

- Populatie: Hybride atleten met belastings-, slaap- en voedingsdata. Ingreep: Gewogen score uit gevalideerde signalen. Vergelijking: Eén signaal of geen score. Uitkomst: Voorspelling van prestatie in de sessie van vandaag.
- Cellen: alle cellen. Onderscheid: geen. Modifiers: slaap_stress, meetmiddelen.
- Beslissingen nu: B-HER-01.
- Leeg, terugval canon: Zeven onderdelen met vaste gewichten, samen 100 punten; de gewichten zijn een eigen keuze. Bron: canon "Readiness Score", engine.readinessScore.

**V-HER-02** Bij welke TSB presteert een atleet het best?

- Populatie: Duursporters met een belastingshistorie. Ingreep: Individueel venster uit eigen data. Vergelijking: Vast venster van -10 tot +5. Uitkomst: Prestatie in kwaliteitssessies en wedstrijden.
- Cellen: alle cellen. Onderscheid: niveau, discipline. Modifiers: leeftijd.
- Beslissingen nu: B-HER-02.
- Leeg, terugval canon: -10 tot +5, individueel vanaf 20 ritten met vermogen. Alleen uit fietsdata. Bron: canon "Readiness Score", engine.buildPersonalResponseModel.

**V-HER-03** Hoeveel slaap is genoeg en hoe weeg je een tekort?

- Populatie: Hybride atleten met slaapdata. Ingreep: Individuele slaapbehoefte en opgebouwde schuld. Vergelijking: Vaste 8 uur. Uitkomst: Herstel, prestatie, blessures.
- Cellen: alle cellen. Onderscheid: urenbudget. Modifiers: leeftijd, geslacht_cyclus, slaap_stress, meetmiddelen.
- Beslissingen nu: B-HER-03.
- Leeg, terugval canon: Behoefte 8 uur of de drie langste nachten; schuld over 14 nachten; slaap weegt 20 punten. Bron: canon "Readiness Score", engine.computeSleepMetrics.

**V-HER-04** Wanneer is er sprake van overbelasting?

- Populatie: Hybride atleten in een zwaar blok. Ingreep: Combinatie van belasting, prestatie en subjectieve signalen. Vergelijking: Alleen belastingscijfers. Uitkomst: Tijdige herkenning van niet-functionele overreaching.
- Cellen: alle cellen. Onderscheid: niveau. Modifiers: geslacht_cyclus, energiebeschikbaarheid, slaap_stress.
- Beslissingen nu: B-HER-04.
- Leeg, terugval engine: Aantal vlaggen uit TSB, ACWR, monotony en strain. Prestatie, gevoel en rusthartslag tellen niet mee. Bron: engine.detectOverreaching.

**V-HER-05** Hoe pas je de training aan bij lage readiness?

- Populatie: Hybride atleten met een geplande sessie en lage readiness. Ingreep: Intensiteit of volume verlagen, of de sessie verplaatsen. Vergelijking: Het plan uitvoeren. Uitkomst: Trainingskwaliteit, overbelasting.
- Cellen: alle cellen. Onderscheid: niveau, discipline. Modifiers: leeftijd, slaap_stress, ziekte.
- Beslissingen nu: B-HER-05, B-HER-08.
- Leeg, terugval engine: Onder 50: fiets hoogstens 60 minuten herstel, kracht naar minimaal volume. Lopen heeft geen regel. De knop voor een TSB-ondergrens wordt niet gelezen. Bron: engine.adaptiveWeekAdjustments.

**V-HER-06** Hoe lang herstelt een spiergroep na krachttraining?

- Populatie: Hybride atleten na krachttraining. Ingreep: Hersteltijd per spiergroep naar volume en nabijheid tot falen. Vergelijking: Vaste 72 uur voor het onderlichaam. Uitkomst: Krachtprestatie in de volgende sessie.
- Cellen: discipline: kracht. Onderscheid: niveau. Modifiers: leeftijd, geslacht_cyclus, trainingsleeftijd.
- Beslissingen nu: B-HER-06.
- Leeg, terugval canon: Alleen het onderlichaam telt: 1, 2 en 3 dagen, plus weekvolume tegen het gemiddelde. Bron: canon "Readiness Score", engine.readinessScore.

**V-HER-07** Wanneer stagneert een duurprestatie en wat doe je dan?

- Populatie: Duursporters met een vlakke prestatietrend. Ingreep: Prikkel veranderen (verdeling, intensiteit, volume). Vergelijking: Doorgaan met hetzelfde. Uitkomst: Doorbreken van het plateau.
- Cellen: discipline: fiets, loop. Onderscheid: niveau, discipline. Modifiers: energiebeschikbaarheid.
- Beslissingen nu: B-HER-07.
- Leeg, terugval engine: Minder dan 5 watt of 0,05 min per km over 3 maanden; advies VO2max toevoegen of polariseren. Absolute grens, ongeacht niveau. Bron: engine.detectPlateau, engine.adaptiveWeekAdjustments.

**V-HER-08** Voegen HRV en rusthartslag iets toe aan het sturen van training?

- Populatie: Duursporters met een HRV-meting. Ingreep: Harde sessies plannen op HRV. Vergelijking: Vooraf vastgelegd plan. Uitkomst: VO2max, prestatie, overbelasting.
- Cellen: alle cellen. Onderscheid: niveau. Modifiers: geslacht_cyclus, slaap_stress, meetmiddelen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Leeg, terugval geen: De engine gebruikt geen HRV en geen rusthartslag.

### PLA Plan tot het doel: opbouw, bijsturen, inspraak

**V-PLA-01** Hoe loopt één opbouw over meerdere doelen, en waaruit volgt de invulling?

- Populatie: Hybride atleten met een plan tot een doel en één of meer wedstrijden. Ingreep: Eén doorlopende opbouw, afgeleid uit de situatie van de atleet. Vergelijking: Losse weken of een vast sjabloon. Uitkomst: Prestatie op de doeldagen, volhouden.
- Cellen: alle cellen. Onderscheid: doeltype, niveau. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PLA-01, PLA-02.

**V-PLA-02** Hoe snel wordt de harde sessie zwaarder binnen een blok?

- Populatie: Duursporters met één tot drie harde sessies per week. Ingreep: Hoogstens één stap per week. Vergelijking: Sprongen, of dezelfde sessie herhalen. Uitkomst: Voltooide sessies, drempel, VO2max.
- Cellen: discipline: fiets, loop. Onderscheid: niveau. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PLA-03.

**V-PLA-03** Wat doet het plan met een gemiste of extra training?

- Populatie: Duursporters die een geplande training missen of er een toevoegen. Ingreep: Laten vervallen of ruilen met een rustige training. Vergelijking: Inhalen en stapelen. Uitkomst: Belasting per week, blessures, prestatie.
- Cellen: discipline: fiets, loop. Onderscheid: geen. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PLA-04.

**V-PLA-04** Hoe ga je verder na een week zonder training?

- Populatie: Duursporters met 7 tot 28 dagen onderbreking. Ingreep: Hervatten op een lagere stap. Vergelijking: Doorgaan waar het plan stond. Uitkomst: Prestatie, klachten, volhouden.
- Cellen: discipline: fiets, loop. Onderscheid: niveau. Modifiers: terugkeer_na_onderbreking, ziekte.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PLA-05.

**V-PLA-05** Wanneer verandert slecht herstel het plan?

- Populatie: Atleten met dagelijkse herstelgegevens. Ingreep: Bijsturen op herhaald slecht herstel. Vergelijking: Vast plan. Uitkomst: VO2max, prestatie, overbelasting.
- Cellen: alle cellen. Onderscheid: geen. Modifiers: slaap_stress, meetmiddelen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PLA-06.

**V-PLA-06** Hoe stabiel is het plan, en welke wijziging vraagt akkoord?

- Populatie: Gebruikers van een plan dat zichzelf aanpast. Ingreep: Wijzigen op vaste regels, met uitleg, terugzetten en akkoord bij grote wijzigingen. Vergelijking: Doorlopend of ongevraagd herplannen. Uitkomst: Vertrouwen, volhouden.
- Cellen: alle cellen. Onderscheid: geen. Modifiers: geen.
- Beslissingen nu: geen, de engine beslist hier niets.
- Regels: PLA-07, PLA-08, PLA-09.

## Modifiers

Een modifier verschuift een parameter binnen de band van een regel. Per factor en domein staat er een modifiervraag of een reden waarom de factor daar niet speelt.

| Factor | Waarden | PER | TAP | EVT | BEL | ZON | INT | KRA | LOP | FIE | VOE | HER | PLA |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| leeftijd | jeugd_u18, volwassen_18_39, masters_40_49, masters_50_59, masters_60_plus | LFT-01 LFT-02 LFT-04 | LFT-01 | LFT-02 LFT-03 | LFT-05 | LFT-05 | LFT-03 | LFT-03 LFT-04 | LFT-04 | LFT-04 | LFT-03 LFT-04 | LFT-02 LFT-03 | n.v.t. |
| geslacht_cyclus | man, vrouw_natuurlijke_cyclus, vrouw_hormonale_anticonceptie, vrouw_perimenopauze, vrouw_postmenopauze, zwanger_postpartum | GSL-01 GSL-05 | n.v.t. | GSL-04 | n.v.t. | GSL-03 | GSL-01 GSL-04 | GSL-01 GSL-04 GSL-05 | GSL-04 GSL-05 | n.v.t. | GSL-02 | GSL-01 | n.v.t. |
| trainingsleeftijd | onder_1_jaar, 1_tot_3_jaar, 3_tot_10_jaar, boven_10_jaar | TRL-01 TRL-03 | TRL-03 | TRL-03 | TRL-02 | TRL-02 TRL-03 | TRL-01 TRL-02 | TRL-02 | TRL-01 | TRL-01 | n.v.t. | TRL-02 | n.v.t. |
| blessurehistorie | geen, recent_hersteld_onder_12_mnd, terugkerend_overbelasting, bot_stressreactie_historie, actueel_beperkt | BLS-01 BLS-02 | n.v.t. | BLS-02 | BLS-01 | n.v.t. | n.v.t. | BLS-02 | BLS-01 | BLS-01 | n.v.t. | n.v.t. | n.v.t. |
| energiebeschikbaarheid | energiebalans, gepland_tekort_matig, gepland_tekort_fors, lage_ea_signalen, overschot_massa_opbouw | ENB-01 ENB-03 | n.v.t. | n.v.t. | n.v.t. | n.v.t. | ENB-01 | ENB-01 ENB-03 | ENB-02 | n.v.t. | ENB-01 ENB-02 ENB-03 | ENB-02 | n.v.t. |
| slaap_stress | normaal, slaaptekort_acuut, slaaptekort_chronisch, hoge_levensstress, ploegendienst_jetlag | SLS-01 SLS-02 | n.v.t. | n.v.t. | SLS-01 | n.v.t. | SLS-02 | n.v.t. | n.v.t. | n.v.t. | n.v.t. | SLS-01 SLS-02 | SLS-01 |
| omgeving | gematigd, hitte, kou, hoogte_boven_1500m, indoor, heuvelachtig_terrein | n.v.t. | n.v.t. | OMG-01 OMG-02 OMG-03 | OMG-01 OMG-03 | OMG-01 OMG-02 OMG-03 | OMG-03 | n.v.t. | OMG-01 OMG-03 | OMG-03 | OMG-01 | n.v.t. | n.v.t. |
| meetmiddelen | vermogensmeter, alleen_hartslag, geen_hartslag_geen_vermogen, drempeltempo_bekend, geen_drempeltempo, hrv_beschikbaar, slaaptracking, kracht_rpe_gelogd, weging_voeding_gelogd | MTM-01 MTM-02 | n.v.t. | n.v.t. | MTM-01 MTM-03 | MTM-01 MTM-02 MTM-03 | MTM-03 | MTM-03 | MTM-01 MTM-02 | MTM-01 MTM-02 | MTM-04 | MTM-04 | MTM-04 |
| terugkeer_na_onderbreking | geen, pauze_2_tot_4_weken, pauze_1_tot_3_maanden, pauze_boven_3_maanden | TNO-01 | n.v.t. | n.v.t. | TNO-01 | n.v.t. | n.v.t. | TNO-01 | TNO-01 | TNO-01 | n.v.t. | n.v.t. | TNO-01 |
| ziekte | gezond, klachten_boven_de_nek, klachten_onder_de_nek_of_koorts, herstellend_na_ziekte | ZKT-01 | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. | ZKT-01 | ZKT-01 |
| medicatie | geen, hartslagverlagend, overig_prestatie_of_herstel | n.v.t. | n.v.t. | n.v.t. | MED-01 | MED-01 | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. |
| materiaal_en_faciliteiten | volledig, geen_zware_gewichten, geen_krachtmateriaal, geen_indoor_trainer | MAT-01 | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. | MAT-01 | n.v.t. | n.v.t. | n.v.t. | n.v.t. | n.v.t. |

**M-LFT-01** (leeftijd: masters_40_49, masters_50_59, masters_60_plus) Hebben masters meer herstel nodig tussen blokken en een lager opbouwtempo?

- Populatie: Duursporters vanaf 40 jaar. Ingreep: Kortere blokken en langzamere opbouw. Vergelijking: Dezelfde opbouw als jongere atleten. Uitkomst: Prestatie, overbelasting, blessures.
- Verschuift: V-PER-02, V-PER-03, V-PER-04, V-TAP-01, V-TAP-06, V-PER-01, V-PER-14, V-TAP-05.
- Regels: PER-03, PER-08.

**M-LFT-02** (leeftijd: masters_40_49, masters_50_59, masters_60_plus) Verandert de intensiteitsverdeling en het aantal harde sessies bij masters?

- Populatie: Duursporters vanaf 40 jaar. Ingreep: Behoud van hoge intensiteit met meer herstel ertussen. Vergelijking: Dezelfde verdeling en spreiding. Uitkomst: VO2max-behoud, herstel.
- Verschuift: V-PER-10, V-PER-16, V-EVT-08, V-HER-05, V-HER-02, V-EVT-06, V-HER-03.
- Leeg, terugval geen: Geen aanpassing.

**M-LFT-03** (leeftijd: masters_40_49, masters_50_59, masters_60_plus) Hebben masters meer kracht en meer eiwit nodig?

- Populatie: Hybride atleten vanaf 40 jaar. Ingreep: Hogere krachtprioriteit, zware belasting, hogere eiwitinname per maaltijd. Vergelijking: Dezelfde kracht- en eiwitregels. Uitkomst: Spiermassa, kracht, botdichtheid.
- Verschuift: V-KRA-03, V-KRA-06, V-INT-04, V-INT-06, V-VOE-01, V-HER-06, V-EVT-07, V-KRA-04, V-VOE-04.
- Leeg, terugval geen: Geen aanpassing. KRA-16 legt voor behoud van kracht vanaf 60 jaar 2 trainingen per week vast; strengthLibrary.strengthSessions volgt die, de planner nog niet (KR2).

**M-LFT-04** (leeftijd: jeugd_u18) Welke grenzen gelden voor jeugdige atleten?

- Populatie: Atleten jonger dan 18 jaar. Ingreep: Begrensde belasting, nadruk op veelzijdigheid en techniek. Vergelijking: Regels voor volwassenen. Uitkomst: Gezonde ontwikkeling, blessures, uitval.
- Verschuift: V-PER-04, V-KRA-03, V-LOP-02, V-VOE-03, V-FIE-03.
- Leeg, terugval geen: Geen aanpassing; de engine kent geen ondergrens voor leeftijd.

**M-LFT-05** (leeftijd: masters_40_49, masters_50_59, masters_60_plus) Hoe verschuiven hartslag-ankers en normen met de leeftijd?

- Populatie: Duursporters vanaf 40 jaar. Ingreep: Gemeten drempels en leeftijdsnormen. Vergelijking: Vaste standaardwaarde en één normtabel. Uitkomst: Juiste zones en typering.
- Verschuift: V-ZON-02, V-ZON-05, V-ZON-08, V-BEL-01, V-BEL-09.
- Leeg, terugval geen: HRmax valt terug op 197 ongeacht leeftijd. Bron: engine.DEFAULT_HR_MAX.

**M-GSL-01** (geslacht_cyclus: vrouw_natuurlijke_cyclus, vrouw_hormonale_anticonceptie) Moet training worden afgestemd op de fase van de menstruatiecyclus?

- Populatie: Vrouwelijke duur- en krachtsporters. Ingreep: Belasting of sessietype per cyclusfase. Vergelijking: Geen afstemming, sturen op ervaren herstel. Uitkomst: Prestatie, adaptatie, herstel.
- Verschuift: V-PER-02, V-PER-16, V-KRA-03, V-HER-03, V-HER-04, V-HER-08, V-INT-04, V-HER-06, V-INT-01.
- Leeg, terugval geen: Geen aanpassing; de engine kent geen geslacht.

**M-GSL-02** (geslacht_cyclus: vrouw_natuurlijke_cyclus, vrouw_hormonale_anticonceptie, vrouw_perimenopauze, vrouw_postmenopauze) Verschillen energie-, koolhydraat-, eiwit- en ijzerbehoefte en het risico op lage energiebeschikbaarheid?

- Populatie: Vrouwelijke hybride atleten. Ingreep: Grenzen en doelen per geslacht en levensfase. Vergelijking: Dezelfde grenzen als voor mannen. Uitkomst: Energiebeschikbaarheid, cyclusgezondheid, botgezondheid, herstel.
- Verschuift: V-VOE-01, V-VOE-02, V-VOE-03, V-VOE-04, V-VOE-05, V-VOE-06, V-VOE-07.
- Leeg, terugval geen: Absolute kcal-grenzen van 1500 en 1800 voor iedereen. Bron: engine.NUTRITION_READINESS.

**M-GSL-03** (geslacht_cyclus: vrouw_natuurlijke_cyclus, vrouw_hormonale_anticonceptie, vrouw_perimenopauze, vrouw_postmenopauze) Welke normen en ankers gelden voor vrouwen?

- Populatie: Vrouwelijke fietsers en lopers. Ingreep: Normtabellen en drempelschattingen per geslacht. Vergelijking: Mannentabel en mannelijke standaardwaarden. Uitkomst: Juiste typering en zones.
- Verschuift: V-ZON-02, V-ZON-05, V-ZON-08.
- Leeg, terugval engine: Alleen de mannentabel voor het vermogensprofiel; zonder FTP geen aangenomen waarde. Bron: engine.POWER_PROFILE_MALE.

**M-GSL-04** (geslacht_cyclus: vrouw_perimenopauze, vrouw_postmenopauze) Welke nadruk hoort bij de peri- en postmenopauze?

- Populatie: Vrouwelijke hybride atleten rond en na de menopauze. Ingreep: Meer zware kracht en hoge intensiteit, botbelasting. Vergelijking: Dezelfde opzet als voor de menopauze. Uitkomst: Spiermassa, botdichtheid, VO2max.
- Verschuift: V-KRA-03, V-KRA-06, V-INT-06, V-LOP-02, V-EVT-07.
- Leeg, terugval geen: Geen aanpassing.

**M-GSL-05** (geslacht_cyclus: zwanger_postpartum) Hoe train je tijdens en na een zwangerschap?

- Populatie: Zwangere atleten en atleten in het eerste jaar na een bevalling. Ingreep: Begrensde belasting op medisch advies. Vergelijking: Het gewone plan. Uitkomst: Veiligheid, terugkeer naar training.
- Verschuift: V-PER-04, V-LOP-02, V-KRA-03.
- Leeg, terugval geen: Geen aanpassing en geen melding. Hoort als advies met een waarschuwing, niet als planregel.

**M-TRL-01** (trainingsleeftijd: onder_1_jaar, 1_tot_3_jaar) Hoe bouw je op in een discipline waarin de atleet nieuw is, bij een hoge fitheid uit een andere discipline?

- Populatie: Getrainde atleten die een nieuwe discipline starten (fietser die gaat lopen, loper die gaat fietsen). Ingreep: Opbouw op de belastbaarheid van de nieuwe discipline. Vergelijking: Opbouw op de algemene fitheid. Uitkomst: Blessures, vooruitgang in de nieuwe discipline.
- Verschuift: V-PER-04, V-PER-08, V-PER-10, V-LOP-02, V-LOP-03, V-LOP-05, V-INT-05, V-FIE-01.
- Leeg, terugval geen: Bij een loop-A-doel komt het niveau uit de loop-CTL, dus een sterke fietser die begint met lopen krijgt daar het beginnersniveau; zonder loopdoel komt het niveau uit de fiets-CTL en remt alleen de groeigrens van 10 procent het loopvolume. LOP-11 en LOP-12 maken van een fietser zonder loophistorie een beginnende loper; de planner geeft die het beginnersschema (runPlan.computeRunProfile). Een loper die begint met fietsen stapt in week 5 van het beginschema in (FIE-02, ridePlan.computeRideProfile).

**M-TRL-02** (trainingsleeftijd: onder_1_jaar, 1_tot_3_jaar, 3_tot_10_jaar, boven_10_jaar) Verandert het krachtvolume, de progressie en de interferentie met trainingsjaren in kracht?

- Populatie: Hybride atleten, per aantal jaren krachttraining. Ingreep: Volume en progressie per krachtniveau. Vergelijking: Eén set regels. Uitkomst: Kracht, spiermassa, herstel.
- Verschuift: V-KRA-01, V-KRA-02, V-KRA-03, V-KRA-04, V-KRA-05, V-KRA-06, V-INT-01, V-INT-03, V-INT-04, V-BEL-05, V-HER-06, V-INT-02, V-ZON-09.
- Leeg, terugval geen: Geen aanpassing in de code. KRA-12 bepaalt het krachtniveau, KRA-11 en KRA-17 progressie en frequentie per niveau, KRA-18 de beginnersstart, KRA-26 het setdoel van een beginner; strengthLibrary.js volgt die, de planner nog niet (KR2). Voor de interferentie geldt geen onderscheid: de meta-analyses spreken elkaar tegen (INT-01).

**M-TRL-03** (trainingsleeftijd: 3_tot_10_jaar, boven_10_jaar) Vragen ervaren duursporters om een andere periodisering en verdeling?

- Populatie: Duursporters met meer dan 3 jaar gestructureerde training. Ingreep: Meer specifiek werk, blokperiodisering, kortere basisfase. Vergelijking: Dezelfde periodisering als minder ervaren atleten. Uitkomst: Prestatieontwikkeling.
- Verschuift: V-PER-01, V-PER-06, V-PER-10, V-PER-15, V-EVT-04, V-EVT-08, V-TAP-01, V-ZON-01, V-EVT-06, V-PER-02, V-PER-14, V-PER-17.
- Leeg, terugval geen: Geen aanpassing; alleen CTL bepaalt het niveau.

**M-BLS-01** (blessurehistorie: recent_hersteld_onder_12_mnd, terugkerend_overbelasting, bot_stressreactie_historie) Hoe begrens je loopopbouw na een blessure?

- Populatie: Lopers met een eerdere loopblessure. Ingreep: Langzamere opbouw en strengere sprongregel. Vergelijking: De standaard opbouwregels. Uitkomst: Nieuwe blessure.
- Verschuift: V-LOP-02, V-LOP-03, V-LOP-04, V-LOP-05, V-LOP-07, V-PER-04, V-BEL-07, V-FIE-01.
- Leeg, terugval geen: Geen aanpassing. Het coachgeheugen kent de categorie blessure, maar de engine leest die niet. LOP-21 geeft een advies met een waarschuwing. FIE-14 geeft bij fietsklachten een advies.

**M-BLS-02** (blessurehistorie: actueel_beperkt) Hoe plan je om een actuele beperking heen?

- Populatie: Hybride atleten met een actuele blessure. Ingreep: Belasting verschuiven naar de disciplines die kunnen. Vergelijking: Het gewone plan. Uitkomst: Behoud van fitheid, herstel van de blessure.
- Verschuift: V-PER-17, V-EVT-06, V-EVT-10, V-KRA-05.
- Leeg, terugval geen: Geen aanpassing; de atleet moet zelf sessies verwijderen of beschikbaarheid aanpassen.

**M-ENB-01** (energiebeschikbaarheid: gepland_tekort_matig, gepland_tekort_fors) Hoeveel training verdraagt een atleet bij een gepland tekort, en hoe groot mag het tekort zijn?

- Populatie: Hybride atleten in een periode van vetverlies. Ingreep: Tekort begrensd, volume omlaag, kracht en eiwit omhoog. Vergelijking: Training en voeding ongewijzigd. Uitkomst: Vetverlies, behoud van spiermassa en prestatie.
- Verschuift: V-PER-04, V-PER-05, V-PER-13, V-VOE-01, V-VOE-02, V-VOE-04, V-KRA-03, V-INT-01.
- Leeg, terugval engine: Alleen via het doeltype fatloss; de grootte van het tekort speelt geen rol. Bron: engine.GOAL_PROFILES.

**M-ENB-02** (energiebeschikbaarheid: lage_ea_signalen) Wanneer wijst het patroon op lage energiebeschikbaarheid en wat doe je dan?

- Populatie: Hybride atleten met aanhoudend lage inname, gewichtsverlies of uitblijvend herstel. Ingreep: Belasting verlagen en inname verhogen, verwijzen. Vergelijking: Doortrainen. Uitkomst: Gezondheid (RED-S), prestatie.
- Verschuift: V-VOE-03, V-VOE-05, V-HER-04, V-HER-07, V-LOP-02.
- Leeg, terugval geen: Geen detectie. Hoort als advies met een waarschuwing aan de atleet.

**M-ENB-03** (energiebeschikbaarheid: overschot_massa_opbouw) Hoe combineer je spieropbouw in een overschot met duurtraining?

- Populatie: Hybride atleten die spiermassa willen opbouwen. Ingreep: Hoger krachtvolume, begrensd duurvolume. Vergelijking: De gewone verdeling. Uitkomst: Spiermassa, behoud van duurvermogen.
- Verschuift: V-KRA-03, V-PER-17, V-VOE-01.
- Leeg, terugval geen: Het doeltype hypertrophy bestaat in de canon (KRA-07, KRA-09), nog niet in de planner. De grootte van een energieoverschot naast duurtraining is niet vastgelegd.

**M-SLS-01** (slaap_stress: slaaptekort_acuut, slaaptekort_chronisch) Hoe pas je training aan bij slaaptekort?

- Populatie: Hybride atleten met een acuut of chronisch slaaptekort. Ingreep: Harde sessies verplaatsen of verlichten, blok verkorten. Vergelijking: Het plan uitvoeren. Uitkomst: Trainingskwaliteit, blessures, ziekte.
- Verschuift: V-HER-01, V-HER-03, V-HER-05, V-PER-02, V-PER-03, V-PER-16, V-PER-19, V-BEL-09, V-PLA-05.
- Leeg, terugval engine: Slaap weegt 20 punten in de readiness; alleen een totaal onder 50 leidt tot een voorstel. De macrocyclus verandert niet. Bron: engine.computeSleepMetrics, engine.readinessScore.

**M-SLS-02** (slaap_stress: hoge_levensstress, ploegendienst_jetlag) Telt stress buiten de sport mee in de belastbaarheid?

- Populatie: Hybride atleten met hoge werk- of levensstress, ploegendienst of jetlag. Ingreep: Trainingsbelasting verlagen in stressperioden. Vergelijking: Het plan uitvoeren. Uitkomst: Adaptatie, ziekte, blessures.
- Verschuift: V-HER-01, V-HER-04, V-HER-08, V-PER-02, V-INT-02.
- Leeg, terugval geen: Geen invoer voor stress; alleen het coachgeheugen (categorie gevoel) legt het vast, zonder effect op het plan.

**M-OMG-01** (omgeving: hitte) Hoe train en meet je in de hitte?

- Populatie: Duursporters bij hoge temperatuur. Ingreep: Intensiteit op gevoel of hartslag verlagen, acclimatiseren, meer vocht. Vergelijking: Dezelfde doelen als in gematigd weer. Uitkomst: Prestatie, veiligheid, juiste belasting.
- Verschuift: V-ZON-02, V-ZON-03, V-BEL-03, V-EVT-03, V-EVT-08, V-VOE-06, V-LOP-01, V-LOP-08.
- Leeg, terugval geen: Geen aanpassing; hartslagbelasting en ontkoppeling worden in de hitte hoger gemeten en tellen ongecorrigeerd mee.

**M-OMG-02** (omgeving: hoogte_boven_1500m) Hoe pas je doelen aan op hoogte?

- Populatie: Duursporters die op hoogte trainen of presteren. Ingreep: Vermogen en tempo verlagen naar hoogte. Vergelijking: Dezelfde doelen als op zeeniveau. Uitkomst: Juiste intensiteit, prestatie.
- Verschuift: V-ZON-01, V-ZON-03, V-EVT-03, V-EVT-10.
- Leeg, terugval geen: Geen aanpassing.

**M-OMG-03** (omgeving: indoor, kou, heuvelachtig_terrein) Verschillen doelen en belasting binnen, in de kou en in heuvels?

- Populatie: Duursporters op de trainer, in de kou of in heuvelachtig terrein. Ingreep: Eigen ankers of correcties per omgeving. Vergelijking: Dezelfde ankers overal. Uitkomst: Juiste intensiteit en belasting.
- Verschuift: V-ZON-01, V-BEL-02, V-LOP-01, V-INT-05, V-EVT-10, V-FIE-05.
- Leeg, terugval engine: Hellingcorrectie alleen op de detailpagina van een loop; de weekbelasting rekent op gemiddelde snelheid, wat heuvellopen onderschat. FIE-13 geeft een advies voor binnen rijden. Bron: engine.runZoneFromActivity, engine.computeNGP.

**M-MTM-01** (meetmiddelen: alleen_hartslag, geen_hartslag_geen_vermogen) Hoe betrouwbaar is belasting en zone-indeling zonder vermogensmeter?

- Populatie: Duursporters zonder vermogensmeter. Ingreep: Hartslag of ervaren zwaarte als bron, met een betrouwbaarheidsoordeel. Vergelijking: Vermogen. Uitkomst: Nauwkeurigheid van belasting en verdeling.
- Verschuift: V-BEL-02, V-BEL-03, V-BEL-04, V-ZON-01, V-ZON-02, V-ZON-07, V-PER-08, V-LOP-01, V-LOP-08, V-ZON-03, V-FIE-05.
- Leeg, terugval engine: Terugvalketen naar hartslag, suffer score en vaste waarden; de bron wordt gelabeld, maar weegt even zwaar. Zonder vermogensmeter plant de planner ritten op gevoel, zonder watts (FIE-03, FIE-04). Bron: engine.computeETLForActivity.

**M-MTM-02** (meetmiddelen: geen_drempeltempo, geen_hartslag_geen_vermogen) Hoe plan je voor een atleet zonder drempels?

- Populatie: Nieuwe atleten zonder FTP, LTHR of drempeltempo. Ingreep: Plannen op ervaren zwaarte en een startprotocol om drempels te vinden. Vergelijking: Aangenomen drempels of geen plan. Uitkomst: Bruikbaar plan vanaf de eerste week.
- Verschuift: V-ZON-05, V-ZON-06, V-LOP-06, V-PER-13, V-FIE-05.
- Leeg, terugval engine: Fiets: sessies zonder wattdoel. Lopen: alleen rustig op gevoel, zonder tempodoel (LOP-07); een wedstrijd geeft een voorstel voor het drempeltempo (LOP-08). Zonder FTP komt de belasting van een rit uit hartslag, Relative Effort of duur (FIE-03). Bron: planner.zoneWatts, planner.solveWeek.

**M-MTM-03** (meetmiddelen: kracht_rpe_gelogd) Wat verandert er als de atleet geen RPE logt bij kracht?

- Populatie: Krachtsporters met en zonder gelogde RPE. Ingreep: Schatting uit de set zelf. Vergelijking: Vaste aangenomen RPE. Uitkomst: Juiste belasting, beenbelasting en fietsplafond.
- Verschuift: V-KRA-07, V-KRA-01, V-INT-03, V-BEL-05, V-ZON-09.
- Leeg, terugval engine: Zonder RPE geldt 7,5 of 8; de beenbelasting meldt een lage dekking. Vastgelegd in KRA-22. Bron: engine.computeLegLoad.

**M-MTM-04** (meetmiddelen: hrv_beschikbaar, slaaptracking, weging_voeding_gelogd) Welke herstelsignalen tellen mee als ze beschikbaar zijn, en wat doe je als ze ontbreken?

- Populatie: Hybride atleten met en zonder HRV, slaaptracking en voedingslog. Ingreep: Readiness uit de beschikbare signalen met herverdeling van gewichten. Vergelijking: Neutrale waarde voor wat ontbreekt. Uitkomst: Voorspellende waarde van de readiness.
- Verschuift: V-HER-01, V-HER-03, V-HER-08, V-VOE-05, V-PLA-05.
- Leeg, terugval engine: Ontbrekende slaap en voeding tellen neutraal (10 van 20 en 4 van 8 punten); HRV wordt niet gebruikt. Bron: engine.readinessScore, engine.nutritionReadiness.

**M-TNO-01** (terugkeer_na_onderbreking: pauze_2_tot_4_weken, pauze_1_tot_3_maanden, pauze_boven_3_maanden) Hoe bouw je op na een onderbreking, en vanaf welke belasting begin je?

- Populatie: Hybride atleten die hervatten na twee weken of langer zonder training. Ingreep: Startbelasting en opbouwtempo afgestemd op de duur van de pauze en het niveau ervoor. Vergelijking: Doorrekenen op de gedaalde CTL met het gewone opbouwtempo. Uitkomst: Tijd tot het oude niveau, blessures bij hervatten.
- Verschuift: V-PER-04, V-BEL-01, V-KRA-04, V-LOP-02, V-FIE-06, V-PLA-04.
- Leeg, terugval engine: Geen terugkeerregel: de macrocyclus rekent door op de gedaalde CTL met het gewone opbouwtempo; kracht hervat op de oude zwaarte. Lopen begint na 30 dagen op de helft (LOP-16, runPlan.planRunWeek). Fietsen begint na 28 dagen op 70 procent en na 84 dagen op de helft (FIE-11, ridePlan.planRideWeek). Voor kracht volgt strengthLibrary.js de herstart uit KRA-19; de planner nog niet (KR2). Bron: engine.computeMacrocycle.

**M-ZKT-01** (ziekte: klachten_boven_de_nek, klachten_onder_de_nek_of_koorts, herstellend_na_ziekte) Wanneer train je door bij ziekte, wanneer niet, en hoe hervat je daarna?

- Populatie: Hybride atleten met een acute infectie of in de eerste weken erna. Ingreep: Rust of alleen lichte training afhankelijk van de klachten, met een stapsgewijze terugkeer. Vergelijking: Het geplande schema volgen. Uitkomst: Duur van de ziekte, complicaties, verloren trainingsdagen.
- Verschuift: V-PER-03, V-HER-05, V-PLA-04.
- Leeg, terugval geen: Geen invoer voor ziekte en geen regel. Hoort als advies met een waarschuwing, niet als planregel.

**M-MED-01** (medicatie: hartslagverlagend, overig_prestatie_of_herstel) Hoe bepaal je zones en belasting als medicatie de hartslag of belastbaarheid verandert?

- Populatie: Hybride atleten die hartslagverlagende of andere prestatiebeïnvloedende middelen gebruiken. Ingreep: Zones en belasting op vermogen, tempo of ervaren inspanning in plaats van hartslag. Vergelijking: Hartslagzones en hartslagbelasting zonder correctie. Uitkomst: Juistheid van de intensiteit en van de berekende belasting.
- Verschuift: V-ZON-02, V-BEL-03.
- Leeg, terugval geen: Geen invoer voor medicatie; hartslagzones en hartslagbelasting worden ongecorrigeerd gebruikt.

**M-MAT-01** (materiaal_en_faciliteiten: geen_zware_gewichten, geen_krachtmateriaal, geen_indoor_trainer) Welke sessies vervang je als zware gewichten, krachtmateriaal of een trainer ontbreken?

- Populatie: Hybride atleten zonder sportschool, zonder zware gewichten of zonder indoor trainer. Ingreep: Vervangende sessies met het beschikbare materiaal (lichte gewichten tot dicht bij falen, eigen gewicht, buitenritten). Vergelijking: Het standaardplan dat volledig materiaal veronderstelt. Uitkomst: Krachtbehoud en krachtwinst, uitvoerbaarheid van intervalsessies.
- Verschuift: V-PER-17, V-KRA-04, V-KRA-05.
- Leeg, terugval geen: Geen invoer voor materiaal; het plan veronderstelt een volledige sportschool en vrije keuze tussen binnen en buiten fietsen. Een krachtschema van PeakForm kent drie soorten materiaal en volgt KRA-23 (strengthLibrary.js); de planner nog niet (KR2).

Niet van toepassing:

- geslacht_cyclus × TAP: Geen aanwijzing dat de taper per geslacht verschilt; herbeoordelen bij nieuw bewijs.
- geslacht_cyclus × BEL: Het belastingsmodel is een rekenconventie die niet van geslacht afhangt.
- trainingsleeftijd × VOE: Voedingsdoelen hangen af van belasting en lichaamsgewicht, niet van trainingsjaren.
- blessurehistorie × INT: Interferentie hangt niet af van blessurehistorie; een actuele beperking werkt via de sessieverdeling (M-BLS-02).
- blessurehistorie × TAP: De taper verlaagt de belasting al; een blessure verandert het doel zelf, niet de taper.
- blessurehistorie × ZON: Zones en drempels hangen niet af van blessurehistorie.
- blessurehistorie × VOE: Voeding bij blessureherstel valt buiten de engine; vastleggen als advies als het ooit nodig is.
- blessurehistorie × HER: Readiness meet de dagvorm; de blessure werkt via de opbouwregels in M-BLS-01.
- energiebeschikbaarheid × TAP: In de taper hoort geen tekort; dat is een voedingsregel (V-VOE-07), geen taperregel.
- energiebeschikbaarheid × EVT: Eventspecificiteit hangt niet af van energiebalans; fueling staat in V-VOE-06.
- energiebeschikbaarheid × BEL: Het belastingsmodel is een rekenconventie.
- energiebeschikbaarheid × ZON: Zones en drempels hangen niet af van energiebalans.
- slaap_stress × TAP: De taper verlaagt de belasting al; slaap rond een event is advies, geen planregel.
- slaap_stress × EVT: Eventspecificiteit hangt niet af van slaap of stress.
- slaap_stress × ZON: Zones en drempels hangen niet af van slaap of stress.
- slaap_stress × KRA: Loopt via de readiness (V-HER-05), niet via eigen krachtregels.
- slaap_stress × LOP: Loopt via de readiness (V-HER-05), niet via eigen loopregels.
- slaap_stress × VOE: Voedingsdoelen hangen niet af van slaap of stress.
- omgeving × PER: Periodisering hangt niet af van de omgeving; acclimatisatie voor een event staat in M-OMG-01 onder EVT.
- omgeving × TAP: Geen aparte taper per omgeving.
- omgeving × KRA: Krachttraining is binnen en omgevingsonafhankelijk.
- omgeving × HER: Hitte werkt via de gemeten belasting (M-OMG-01), niet via een eigen herstelregel.
- meetmiddelen × TAP: De taper hangt niet af van meetmiddelen.
- meetmiddelen × EVT: Eventspecificiteit hangt niet af van meetmiddelen; sessies zonder wattdoel staan in M-MTM-02.
- terugkeer_na_onderbreking × TAP: Een onderbreking verandert de startbelasting en het opbouwtempo; dit domein volgt daaruit en krijgt geen eigen terugkeerregel. Herbeoordelen als een regel hier het tegendeel laat zien.
- terugkeer_na_onderbreking × EVT: Een onderbreking verandert de startbelasting en het opbouwtempo; dit domein volgt daaruit en krijgt geen eigen terugkeerregel. Herbeoordelen als een regel hier het tegendeel laat zien.
- terugkeer_na_onderbreking × ZON: Een onderbreking verandert de startbelasting en het opbouwtempo; dit domein volgt daaruit en krijgt geen eigen terugkeerregel. Herbeoordelen als een regel hier het tegendeel laat zien.
- terugkeer_na_onderbreking × INT: Een onderbreking verandert de startbelasting en het opbouwtempo; dit domein volgt daaruit en krijgt geen eigen terugkeerregel. Herbeoordelen als een regel hier het tegendeel laat zien.
- terugkeer_na_onderbreking × VOE: Een onderbreking verandert de startbelasting en het opbouwtempo; dit domein volgt daaruit en krijgt geen eigen terugkeerregel. Herbeoordelen als een regel hier het tegendeel laat zien.
- terugkeer_na_onderbreking × HER: Een onderbreking verandert de startbelasting en het opbouwtempo; dit domein volgt daaruit en krijgt geen eigen terugkeerregel. Herbeoordelen als een regel hier het tegendeel laat zien.
- ziekte × TAP: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- ziekte × EVT: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- ziekte × BEL: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- ziekte × ZON: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- ziekte × INT: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- ziekte × KRA: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- ziekte × LOP: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- ziekte × VOE: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- medicatie × PER: Medicatie raakt de meting van intensiteit en belasting (zones en belastingsmodel); dit domein rekent met de uitkomst daarvan.
- medicatie × TAP: Medicatie raakt de meting van intensiteit en belasting (zones en belastingsmodel); dit domein rekent met de uitkomst daarvan.
- medicatie × EVT: Medicatie raakt de meting van intensiteit en belasting (zones en belastingsmodel); dit domein rekent met de uitkomst daarvan.
- medicatie × INT: Medicatie raakt de meting van intensiteit en belasting (zones en belastingsmodel); dit domein rekent met de uitkomst daarvan.
- medicatie × KRA: Medicatie raakt de meting van intensiteit en belasting (zones en belastingsmodel); dit domein rekent met de uitkomst daarvan.
- medicatie × LOP: Medicatie raakt de meting van intensiteit en belasting (zones en belastingsmodel); dit domein rekent met de uitkomst daarvan.
- medicatie × VOE: Medicatie raakt de meting van intensiteit en belasting (zones en belastingsmodel); dit domein rekent met de uitkomst daarvan.
- medicatie × HER: Medicatie raakt de meting van intensiteit en belasting (zones en belastingsmodel); dit domein rekent met de uitkomst daarvan.
- materiaal_en_faciliteiten × TAP: Materiaal bepaalt welke kracht- en fietssessies uitvoerbaar zijn (sessieverdeling en kracht); de regels van dit domein hangen er niet van af.
- materiaal_en_faciliteiten × EVT: Materiaal bepaalt welke kracht- en fietssessies uitvoerbaar zijn (sessieverdeling en kracht); de regels van dit domein hangen er niet van af.
- materiaal_en_faciliteiten × BEL: Materiaal bepaalt welke kracht- en fietssessies uitvoerbaar zijn (sessieverdeling en kracht); de regels van dit domein hangen er niet van af.
- materiaal_en_faciliteiten × ZON: Materiaal bepaalt welke kracht- en fietssessies uitvoerbaar zijn (sessieverdeling en kracht); de regels van dit domein hangen er niet van af.
- materiaal_en_faciliteiten × INT: Materiaal bepaalt welke kracht- en fietssessies uitvoerbaar zijn (sessieverdeling en kracht); de regels van dit domein hangen er niet van af.
- materiaal_en_faciliteiten × LOP: Materiaal bepaalt welke kracht- en fietssessies uitvoerbaar zijn (sessieverdeling en kracht); de regels van dit domein hangen er niet van af.
- materiaal_en_faciliteiten × VOE: Materiaal bepaalt welke kracht- en fietssessies uitvoerbaar zijn (sessieverdeling en kracht); de regels van dit domein hangen er niet van af.
- materiaal_en_faciliteiten × HER: Materiaal bepaalt welke kracht- en fietssessies uitvoerbaar zijn (sessieverdeling en kracht); de regels van dit domein hangen er niet van af.
- geslacht_cyclus × FIE: De gevonden fietsstudies geven geen aanwijzing voor een ander beginschema per geslacht; herbeoordelen bij nieuw bewijs.
- energiebeschikbaarheid × FIE: Een energietekort werkt via het opbouwtempo in PER en de voeding in VOE.
- slaap_stress × FIE: Loopt via de readiness (V-HER-05), niet via eigen fietsregels.
- ziekte × FIE: Ziekte bepaalt of en hoeveel er getraind wordt (periodisering en herstel); de regels van dit domein veranderen er niet door.
- medicatie × FIE: Medicatie werkt via hartslag en zones (ZON) en via het advies van een arts; het beginschema stuurt op gevoel.
- materiaal_en_faciliteiten × FIE: Binnen of buiten staat in FIE-13; de keuze van het format hoort bij de workoutbibliotheek.
- leeftijd × PLA: Leeftijd werkt via de blokweek (PER-03) en het opbouwplafond (PER-08); de regels voor bijsturen veranderen er niet door.
- geslacht_cyclus × PLA: Geen aanwijzing gevonden dat bijsturen per geslacht of cyclusfase verschilt; klachten werken via het dagelijkse herstel (PLA-06).
- trainingsleeftijd × PLA: Ervaring werkt via het niveau en de startstap (PER-12, PER-28), niet via de regels voor bijsturen.
- blessurehistorie × PLA: Een blessure werkt via de groeiregels (LOP-21, FIE-14) en de sessieverdeling (M-BLS-02).
- energiebeschikbaarheid × PLA: Een energietekort werkt via het opbouwtempo in PER en de voeding in VOE.
- omgeving × PLA: De omgeving bepaalt het format en de doelwaarden (FIE-13, M-OMG-01), niet wanneer het plan wijzigt.
- medicatie × PLA: Medicatie raakt de meting van intensiteit en belasting (ZON, BEL); dit domein rekent met de uitkomst daarvan.
- materiaal_en_faciliteiten × PLA: Materiaal bepaalt welke sessies uitvoerbaar zijn (sessieverdeling en kracht), niet wanneer het plan wijzigt.

## Niet van toepassing per cel

- TAP (doeltype: base, ftp, vo2max, fatloss, maintenance, strength, hypertrophy): Zonder event is er geen taper.
- EVT (doeltype: base, ftp, vo2max, fatloss, maintenance, strength, hypertrophy; discipline: kracht): Zonder event is er geen eventspecifieke krachtregel.
- KRA (discipline: fiets, loop): Krachtregels gelden voor de discipline kracht; de wisselwerking met duurtraining staat in INT.
- LOP (discipline: kracht): Loopregels gelden voor de discipline lopen; de wisselwerking met kracht staat in INT.
- FIE (discipline: loop, kracht): Fietsregels gelden voor de discipline fietsen; de wisselwerking met lopen en kracht staat in INT.

## Gaten op de assen zelf

Atleetsituaties die geen eigen waarde op een as hebben en dus stil op een andere cel terugvallen. Of ze een waarde krijgen is een besluit, geen bevinding.

| As | Ontbrekende waarde | Wat er nu gebeurt | Vraag |
|---|---|---|---|
| doeltype | event_zonder_profiel | Een fietsdoel zonder profielvelden krijgt het tijdritplan van drempel en constant. | V-EVT-03 |
| doeltype | fiets_constant_90_tot_180_min | Valt onder drempel en constant, hoewel de inspanning onder de drempel ligt. | V-EVT-03 |
| doeltype | loopdoel_zonder_event | base, ftp, vo2max, fatloss en maintenance zijn fietsdoelen; een loper zonder wedstrijd kan lopen niet als hoofddiscipline kiezen. | V-PER-17 |
| doeltype | multisport | Duatlon en triatlon bestaan niet; een event heeft één sport. Zwemmen telt 65 TSS per uur. | V-BEL-04 |
| doeltype | meerdaags | Het veld days zet de vlag back_to_back; die geeft een tweede lange dag, geen eigen profiel of herstel tussen de dagen. | V-EVT-10 |
| doeltype | ultralang_boven_6_uur | Valt onder lang, met dezelfde sessies als een event van 3 uur. | V-EVT-06 |
| discipline | zwemmen | Alleen een vaste belasting van 65 per uur; geen zones, geen planning. | V-BEL-04 |
| discipline | wandelen_en_overig | Vaste belasting per uur (20 tot 40); telt mee in de duurreeks. | V-BEL-04 |
| niveau | niveau_per_discipline | De macrocyclus gebruikt één niveau, dat van het fietsen, voor alle disciplines. | V-PER-08 |
| urenbudget | onder_4_uur | Valt onder laag; onder 4 uur past de sessietabel van 7 sessies niet. | V-PER-09 |
| urenbudget | budget_per_discipline | Het budget is één totaal; het weekdoel rekent alsof alle uren fietsuren zijn. | V-PER-07 |

Voorgestelde extra modifierfactoren, nog niet in assen.json:


## Beslissingen die de engine nu neemt

| ID | Beslissing | Waarde nu | Onderbouwing | Varieert nu op | Vragen |
|---|---|---|---|---|---|
| B-PER-01 | Fase volgt uit het aantal weken tot het A-doel. | base meer dan 8 weken, build week 5 tot 8, piek week 3 en 4, taper week 2, raceweek week 1 | canon: "Periodisering: fasen, mesocycli en de 3:1 structuur" | niets | V-PER-01 |
| B-PER-02 | Aantal belastingsweken voor een herstelweek. | 3 belastingsweken en 1 herstelweek; 2 en 1 vanaf 50 jaar | canon: "Periodisering: fasen, mesocycli en de 3:1 structuur" | leeftijd | V-PER-02, M-LFT-01 |
| B-PER-03 | Weekbelasting in een herstelweek als fractie van CTL maal 7. | 0,60 | canon: "Periodisering: fasen, mesocycli en de 3:1 structuur" | niets | V-PER-03 |
| B-PER-04 | Een herstelweek bevat alleen werk in de lage band. | 100 procent laag, geen harde sessie | eigen_keuze | niets | V-PER-03 |
| B-PER-05 | CTL-opbouw per belastingsweek per fase. | base 6, build 7, piek 4 punten; begrensd door rampCapCtlPerWeek 6, waardoor build in de praktijk 6 is | canon: "Periodisering: fasen, mesocycli en de 3:1 structuur" | niets | V-PER-04 |
| B-PER-06 | Lagere opbouwgrens voor beginners en masters. | hoogstens 4 CTL-punten per week bij niveau novice of leeftijd vanaf 50 | eigen_keuze | niveau, leeftijd | V-PER-04, M-LFT-01 |
| B-PER-07 | Opbouwtempo per doeltype als vermenigvuldiger. | event 1,0; base 1,0; ftp 0,9; vo2max 0,85; fatloss 0,8; maintenance 0 | eigen_keuze | doeltype | V-PER-05 |
| B-PER-08 | Zonder A-doel loopt een doorlopend blok in fase build. | 12 weken vooruit, altijd fase build, blokteller vanaf een vast anker | eigen_keuze | niets | V-PER-06 |
| B-PER-09 | Ondergrens van het weekdoel. | 50 TSS | eigen_keuze | niets | V-PER-04 |
| B-PER-10 | Het urenbudget begrenst het weekdoel. | uren maal gewogen IF-kwadraat (Z2, sweetspot, Z4) maal 100 | afleiding: "Lange rit, lange loop en het urenbudget" | urenbudget | V-PER-07 |
| B-PER-11 | Niveau volgt uit CTL. | fiets 40, 70, 100; lopen 20, 40, 60 (eigen synthese); kracht heeft geen niveau | eigen_keuze: "Intensiteitsverdeling en periodisering per atleetsituatie" | discipline | V-PER-08 |
| B-PER-12 | Te korte historie telt als beginner. | minder dan 84 dagen historie geeft novice | afleiding: "Intensiteitsverdeling en periodisering per atleetsituatie" | niets | V-PER-08 |
| B-PER-13 | Grenzen van het urenbudget. | laag onder 6 uur, gemiddeld 6 tot 12 uur, hoog vanaf 12 uur; de leerlaag mag niet onder 4 en 10 uur | eigen_keuze: "Intensiteitsverdeling en periodisering per atleetsituatie" | niets | V-PER-09 |
| B-PER-14 | Keuze van het verdelingsmodel per atleetsituatie. | novice pyramidaal; lopen als tweede sport pyramidaal; fiets laag budget sweetspot, gemiddeld pyramidaal, hoog pyramidaal in base en anders polarized; lopen laag budget polarized, gemiddeld pyramidaal en polarized in de piek | canon: "Intensiteitsverdeling en periodisering per atleetsituatie" | discipline, niveau, urenbudget | V-PER-10 |
| B-PER-15 | De macrocyclus rekent niveau en verdelingsmodel in de discipline van het anker-A-doel. | lopen bij een loop-A-doel met doeltype event (niveau op de loop-CTL tegen de loopgrenzen, zonder loop-CTL het fietsniveau), anders fiets | eigen_keuze | discipline | V-PER-10, V-PER-08 |
| B-PER-16 | Streefverdeling per model. | polarized 80/5/15; pyramidaal base 80/15/5, build 75/20/5, piek 65/20/15; sweetspot 55/35/10 | canon: "Trainingsintensiteitsverdeling" | niets | V-PER-11 |
| B-PER-17 | Verschuiving van de verdeling per doeltype. | base +5 laag; ftp +15 midden; vo2max +10 hoog; fatloss +8 laag | eigen_keuze | doeltype | V-PER-12 |
| B-PER-18 | Classificatie van de gereden verdeling. | polarized bij hoog vanaf 12 procent, midden onder 20 en laag vanaf 65; threshold-heavy bij midden vanaf 25 of midden plus hoog vanaf 40 | eigen_keuze: "Trainingsintensiteitsverdeling" | niets | V-PER-11 |
| B-PER-19 | Afleiding van de doelmodus. | toekomstig event wint; anders fatloss bij meer dan 1 kg boven het streefgewicht; anders base | eigen_keuze | niets | V-PER-13 |
| B-PER-20 | Onderhoudsmodus. | geen opbouw, 2 tot 3 sessies, harde sessie sweetspot | eigen_keuze | niets | V-PER-14 |
| B-PER-21 | Soort harde sessie per doeltype zonder eventprofiel. | event drempel en VO2max in piek en raceweek; ftp drempel; vo2max VO2max; maintenance sweetspot; base en fatloss geen harde sessie | eigen_keuze | doeltype | V-PER-15 |
| B-PER-22 | Aantal en spreiding van harde sessies. | hoogstens 3 per week, minstens 48 uur ertussen; aantal uit het hoge aandeel van het weekdoel gedeeld door 70 TSS; 2 bij sweetspot | eigen_keuze | niets | V-PER-16 |
| B-PER-23 | Sessieaantallen per dominante modaliteit. | fiets dominant 4 fiets, 2 kracht (1 vanaf de piek), 1 loop; loop dominant gespiegeld; kracht dominant 2 tot 4 kracht naar niveau (KRA-17) en 2 duursessies samen (INT-15) | eigen_keuze | discipline | V-PER-17 |
| B-PER-24 | Voorrang tussen doelen. | doel binnen 4 weken wint; bij gelijk gewicht kracht in de basisfase, uithouding daarna | literatuur_in_code | niets | V-PER-18 |
| B-PER-25 | Verdeling van het weekdoel over de dagen. | langste dag 35 procent van het resterende weekdoel; elke andere dag hoogstens 20 procent; ondergrens 15 tot 20 TSS | eigen_keuze | niets | V-PER-19 |
| B-PER-26 | Kracht- en loopdoelen zonder event zijn niet bereikbaar. | de planner kent de typen strength en running, maar de doelomzetting levert alleen event, composition, base, ftp, vo2max en maintenance | geen | niets | V-PER-17 |
| B-TAP-01 | Duur van de taper. | 2 weken: taperweek en raceweek | canon: "Tapering: de kunst van het aftapereren" | niets | V-TAP-01 |
| B-TAP-02 | Volumereductie in de taper. | taperweek 0,50 en raceweek 0,30 van CTL maal 7, in stappen | canon: "Tapering: de kunst van het aftapereren" | niets | V-TAP-02 |
| B-TAP-03 | Intensiteit in de taper. | taper en raceweek erven de verdeling en het model van de piekfase | canon: "Tapering: de kunst van het aftapereren" | niets | V-TAP-03 |
| B-TAP-04 | Geen herstelweek direct voor de taper. | blokweken tellen terug vanaf de start van de taper | afleiding: "Tapering: de kunst van het aftapereren" | niets | V-TAP-04 |
| B-TAP-05 | Frequentie van kracht en lopen in de taper. | loopminuten maal 0,8; kracht volgt vanaf de piek KRA-15 | canon: "Tapering: de kunst van het aftapereren" | niets | V-TAP-05 |
| B-TAP-06 | Week na een A-doel. | altijd een herstelweek, nooit twee herstelweken op rij | canon: "Meerdere doelen: A-, B- en C-prioriteit" | niets | V-TAP-06 |
| B-EVT-01 | Dagregels rond A-, B- en C-doelen. | A: dag geblokkeerd; B: twee dagen ervoor en een dag erna hoogstens Z2; C: dag ervoor hoogstens Z2 | canon: "Meerdere doelen: A-, B- en C-prioriteit" | niets | V-EVT-01 |
| B-EVT-02 | Weekdoel in de week van een B-doel. | maal 0,80 | canon: "Meerdere doelen: A-, B- en C-prioriteit" | niets | V-EVT-01 |
| B-EVT-03 | Minimale afstand tussen A-doelen. | 12 weken, alleen een waarschuwing | coachingpraktijk: "Meerdere doelen: A-, B- en C-prioriteit" | niets | V-EVT-02 |
| B-EVT-04 | Grenzen waarmee het eventprofiel wordt afgeleid. | fiets korter dan 8 min kort; langer dan 180 min of vanaf 2000 hoogtemeters lang; lopen tot 60 min kort, tot 150 min drempel, daarboven lang | eigen_keuze: "Specificiteit per eventtype" | discipline | V-EVT-03 |
| B-EVT-05 | Een constant fietsdoel van 90 tot 180 minuten heeft geen eigen profiel. | valt onder drempel en constant | geen: "Specificiteit per eventtype" | niets | V-EVT-03 |
| B-EVT-06 | Een event zonder profielvelden. | geen afgeleid profiel; een fietsdoel krijgt het tijdritplan van drempel en constant; bij lopen met een deels gevuld profiel halve marathon | geen: "Specificiteit per eventtype" | niets | V-EVT-03 |
| B-EVT-07 | Het eventprofiel geldt alleen bij doeltype event en alleen voor het anker-A-doel. | B- en C-doelen en expliciete modi (ftp, vo2max) negeren het profiel | eigen_keuze | doeltype | V-EVT-03 |
| B-EVT-08 | Harde sessies per eventprofiel en fase. | zeven profielen, per fase een geordende lijst sessiesleutels | canon: "Specificiteit per eventtype" | doeltype | V-EVT-04 |
| B-EVT-09 | Verschuiving van de verdeling per eventprofiel. | kort en wisselend +5 hoog; lang +5 midden en 5 minder hoog; marathon +3 laag | eigen_keuze: "Specificiteit per eventtype" | doeltype | V-EVT-05 |
| B-EVT-10 | Aandeel en groei van de lange sessie. | 35 procent van de week, 50 procent bij een lang profiel; groeit daar naar 60 tot 75 procent van de eventduur | coachingpraktijk: "Lange rit, lange loop en het urenbudget" | doeltype | V-EVT-06 |
| B-EVT-11 | Tempoblokken laat in de lange rit. | 2 maal 15 minuten Z3 met 5 minuten Z2 in de laatste 40 minuten | canon: "Specificiteit per eventtype" | niets | V-EVT-06 |
| B-EVT-12 | Kracht bij een lang doel. | vanaf build 1 full-body sessie, 2 als het budget niet laag is; 1 tot 3 sets, RPE 7 tot 9; geen zware benen binnen 48 uur voor de lange sessie | canon: "Kracht en spierbehoud bij een lang doel" | urenbudget, doeltype | V-EVT-07 |
| B-EVT-13 | Opbouw van de fietssessies. | vaste werk- en hersteltijden per sessietype (bijvoorbeeld drempel 12 om 5 minuten, VO2max 4 om 4); het aantal herhalingen volgt uit TSS en duur | eigen_keuze | niets | V-EVT-08 |
| B-EVT-14 | Opbouw van de loopsessies. | vaste werk- en hersteltijden per sessietype (bijvoorbeeld drempel 10 om 2 minuten, VO2max 4 om 3) | eigen_keuze | niets | V-EVT-08 |
| B-EVT-15 | Belasting die een wedstrijddag van het weekbudget vrijhoudt. | 70 TSS, ongeacht eventduur | eigen_keuze | niets | V-EVT-09 |
| B-EVT-16 | Meerdaagse doelen, klimwerk, afdalen en technisch terrein. | vlaggen back_to_back vanaf 2 dagen, climbing vanaf 1000 hoogtemeters, hills vanaf 300; in build en piek klimblokken op 60 tot 70 rpm, een tweede dag van 75 procent van de lange rit, heuvelwerk, en afdalen 5, 10 en 15 minuten per fase | coachingpraktijk: "Specificiteit per eventtype" | niets | V-EVT-10 |
| B-BEL-01 | Tijdconstanten van het belastingsmodel. | CTL 42 dagen, ATL 7 dagen, exponentieel gewogen | canon: "Het Fitness-Vermoeidheidsmodel" | niets | V-BEL-01 |
| B-BEL-02 | Belasting van een rit. | IF-kwadraat maal uren maal 100, begrensd op 400 per activiteit | canon: "Training Stress Score en FTP" | niets | V-BEL-02 |
| B-BEL-03 | Volgorde van belastingsbronnen. | gemeten vermogen, dan hartslag tegen LTHR, dan suffer score, dan 50 per uur | eigen_keuze: "Training Stress Score en FTP" | meetmiddelen | V-BEL-03, M-MTM-01 |
| B-BEL-04 | Vaste belasting per uur voor activiteiten zonder meetdata. | zwemmen 65, hike 35, wandelen 20, kracht 45, overig 40 | eigen_keuze | niets | V-BEL-04 |
| B-BEL-05 | Belasting van een krachtsessie. | RPE maal duur maal volume-, spiergroep-, compound- en intensiteitsfactor gedeeld door 10, begrensd op 250 | eigen_keuze | niets | V-BEL-05 |
| B-BEL-06 | Welke belasting telt in welke reeks. | fietsen en lopen delen de duurreeks; kracht staat in een eigen reeks en telt niet in TSB, ACWR en monotony | eigen_keuze | niets | V-BEL-06 |
| B-BEL-07 | ACWR en zijn grenzen. | ATL gedeeld door CTL; waarschuwing boven 1,3 en kritiek boven 1,5 | canon: "Het Fitness-Vermoeidheidsmodel" | niets | V-BEL-07 |
| B-BEL-08 | Monotony en strain. | gemiddelde gedeeld door spreiding over 7 dagen; vlag boven 2,5; strain boven 6000 | eigen_keuze | niets | V-BEL-08 |
| B-BEL-09 | TSB-grenzen. | waarschuwing onder -20, kritiek onder -30, chronisch bij 7 van 14 dagen onder -20 | eigen_keuze: "Het Fitness-Vermoeidheidsmodel" | niets | V-BEL-09 |
| B-BEL-10 | Geplande belasting per zone. | fiets IF 0,50, 0,65, 0,83, 0,98, 1,12 en sweetspot 0,90; lopen 0,70 tot 1,20 (eigen synthese) | eigen_keuze | discipline | V-BEL-10 |
| B-ZON-01 | Vermogenszones op FTP. | grenzen 55, 75, 90 en 105 procent; sweetspot 88 tot 94 | canon: "Trainingszones" | niets | V-ZON-01 |
| B-ZON-02 | Hartslagzones. | op LTHR: fiets 81, 90, 94, 100 procent en lopen 85, 90, 95, 100; zonder LTHR op HRmax 68, 83, 90, 95; zonder hartslag op suffer score per uur | canon: "Hartslagzones op LTHR voor het fietsen" | discipline, meetmiddelen | V-ZON-02, M-MTM-01 |
| B-ZON-03 | Loopzones op drempelsnelheid. | grenzen 72, 83, 95, 102 en 114 procent, zes zones | canon: "Hardloopzones en de koppeling met de fietsanalyse" | niets | V-ZON-03 |
| B-ZON-04 | Vertaling naar drie banden. | Z1 en Z2 laag, Z3 midden, Z4 en hoger hoog, gelijk voor fiets en lopen | canon: "Trainingsintensiteitsverdeling" | niets | V-ZON-04 |
| B-ZON-05 | Standaardwaarden zonder instelling. | HRmax 197 voor de belastingsberekening; zonder FTP geen aangenomen waarde (FIE-03) en geen watt in het plan | geen | niets | V-ZON-05, M-MTM-02, V-FIE-05 |
| B-ZON-06 | Schatting van FTP, LTHR en drempeltempo uit data. | FTP rollend over 60 dagen uit ritten vanaf 20 minuten; drempelsuggesties over 60 dagen met een dode band van 2 | canon: "Drempelsuggesties uit trainingsdata" | niets | V-ZON-06, V-FIE-05 |
| B-ZON-07 | Critical power en W'. | tweeparametermodel op de beste 3, 5, 8 en 12 minuten uit 90 dagen | canon: "W'bal en Critical Power" | niets | V-ZON-07 |
| B-ZON-08 | Vermogensprofiel tegen normtabel. | alleen de mannentabel, watt per kilo op 5 s, 1 min, 5 min en 20 min | literatuur_in_code | niets | V-ZON-08, M-GSL-03 |
| B-INT-01 | Interferentiegewicht per modaliteit. | fiets 1,0; lopen 1,75 binnen de band 1,5 tot 2,0 | canon: "Concurrent training: fietsen en krachttraining combineren" | discipline | V-INT-01 |
| B-INT-02 | Tijd tussen lopen en een beensessie. | minstens 6 uur, voorkeur 24 uur, 48 uur na een loop met excentrische belasting | canon: "Concurrent training: fietsen en krachttraining combineren" | niets | V-INT-02 |
| B-INT-03 | Beenbelastingsscore van een krachtsessie. | werksets maal spiergewicht maal oefeningsklasse (0,4 tot 1,5) maal RPE-factor (0,5 tot 1,4); geplande sessie zonder historie 14 of 7 | canon: "Beenbelasting uit krachttraining en het fietsplafond" | niets | V-INT-03 |
| B-INT-04 | Fietsplafond na een beensessie. | matig vanaf score 4: 24 uur Z2 en tot 48 uur Z3; zwaar vanaf 10: 48 en 72 uur; zeer zwaar vanaf 18: 48 en 96 uur | canon: "Beenbelasting uit krachttraining en het fietsplafond" | niets | V-INT-04 |
| B-INT-05 | Fietsen voor een beensessie. | binnen 6 uur ervoor hoogstens Z2 | canon: "Concurrent training: fietsen en krachttraining combineren" | niets | V-INT-02 |
| B-INT-06 | Vlag voor excentrische belasting bij lopen. | meer dan 250 dalingsmeters of meer dan 25 procent van de tijd in Z4 en Z5 | canon: "Excentrische belasting en spierschade" | niets | V-INT-05 |
| B-INT-07 | Aantal beensessies per week. | 2 in base en build, 1 vanaf de piek; past dat niet, dan vervangt een training voor het bovenlichaam de tweede | canon: "Concurrent training: fietsen en krachttraining combineren" | niets | V-INT-06 |
| B-KRA-01 | Schatting van de e1RM. | Epley: gewicht maal (1 plus herhalingen gedeeld door 30) | canon: "e1RM en krachtprogressie" | niets | V-KRA-01 |
| B-KRA-02 | Meetruis en plateau. | verschil kleiner dan 4,2 procent is ruis; plateau als de e1RM over 3 maanden binnen die ruis blijft | canon: "e1RM en krachtprogressie" | niets | V-KRA-02 |
| B-KRA-03 | Weekvolume per spiergroep. | richtwaarde 10 werksets; primaire spier telt 1, secundaire 0,5; warming-up telt niet | canon: "Weekvolume per spiergroep en progressie per sessie" | niets | V-KRA-03 |
| B-KRA-04 | Progressie per sessie. | een herhaling erbij; vanaf 12 herhalingen de kleinste gewichtsstap (2,5 kg vanaf 20 kg, anders 1 kg); drie keer dezelfde topset is stilstand | canon: "Weekvolume per spiergroep en progressie per sessie" | niets | V-KRA-04 |
| B-KRA-05 | Indeling van krachtsessies. | 1 of 2 keer het hele lichaam, derde keer bovenlichaam; krachtdoel met 4 trainingen boven en onder; lengte 30, 45 of 60 minuten naar het tijdvak | canon: "Kracht in de week: frequentie, indeling en zwaarte" | niets | V-KRA-05 |
| B-KRA-06 | Krachtfrequentie naast duursport. | 2 sessies in base en build, 1 vanaf de piek; eigen keuze 1 tot 3; met kracht als hoofddoel 2, 3 of 4 naar niveau | canon: "Kracht in de week: frequentie, indeling en zwaarte" | niets | V-KRA-06 |
| B-KRA-07 | RPE als er niets gelogd is. | 7,5 voor de belasting, 8 voor de beenbelasting | canon: "Weekvolume per spiergroep en progressie per sessie" | meetmiddelen | V-KRA-07, M-MTM-03 |
| B-LOP-01 | Belasting van een loop. | rTSS uit snelheid tegen drempeltempo; anders hartslag tegen LTHR; anders TRIMP maal 1,2; anders 90 per uur | canon: "Hardloopbelasting: rTSS, NGP en decoupling" | meetmiddelen | V-LOP-01 |
| B-LOP-02 | Groei van het weekvolume lopen. | hoogstens 10 procent meer loopminuten dan vorige week | coachingpraktijk: "Hardloopvolume en blessurepreventie" | niets | V-LOP-02 |
| B-LOP-03 | Sprong in de langste loop. | tegen de langste loop van 30 dagen: klein boven 10, matig boven 30, groot boven 100 procent; de lange loop wordt op 10 procent groei begrensd | literatuur_in_code: "Hardloopvolume en blessurepreventie" | niets | V-LOP-03 |
| B-LOP-04 | ACWR op loopbelasting. | laag onder 0,80, waarschuwing boven 1,30, hoog boven 1,50; pas vanaf loop-CTL 5 | literatuur_in_code: "Hardloopvolume en blessurepreventie" | niets | V-LOP-04 |
| B-LOP-05 | Loopvolume als tweede sport. | 1 sessie van 45 minuten per week | eigen_keuze | niets | V-LOP-05 |
| B-LOP-06 | Geen loopsessies zonder drempeltempo. | de planner plaatst geen loopsessie als het drempeltempo ontbreekt; een loopsessie duurt minstens 20 minuten | eigen_keuze: "Hardlopen: het intensiteitsanker" | meetmiddelen | V-LOP-06, M-MTM-02 |
| B-LOP-07 | Plaats van de kwaliteitsloop. | minstens 2 dagen van de lange loop | eigen_keuze | niets | V-LOP-07 |
| B-LOP-08 | Aerobe ontkoppeling en efficiency bij lopen. | meter per minuut per hartslag; ontkoppeling tussen eerste en tweede helft; trend op weglopen van minstens 20 min onder 90% loop-LTHR (zonder LTHR 83% HRmax) en hoogstens 15 m klim per km | canon: "Hardloopbelasting: rTSS, NGP en decoupling" | niets | V-LOP-08 |
| B-VOE-01 | Macrodoelen per dag. | eiwit 2,0 g per kg, vet 25 procent van de energie, koolhydraten de rest | canon: "Macrodoelen bij concurrent training" | niets | V-VOE-01, V-VOE-02 |
| B-VOE-02 | Energiedoel. | kcal-doel door de atleet zelf ingesteld; op trainingsdagen komt voorlopig de helft van het geschatte sessieverbruik erbovenop, als koolhydraten (overbrugging tot F3b); geen schatting van energiebeschikbaarheid | eigen_keuze | niets | V-VOE-03 |
| B-VOE-03 | Trainen bij een energietekort. | modus fatloss bij meer dan 1 kg boven het streefgewicht: volume maal 0,85, opbouw maal 0,8, geen harde sessies, verdeling +8 laag | eigen_keuze | doeltype | V-VOE-04 |
| B-VOE-04 | Voeding in de readiness. | eiwit vanaf 2,0 g per kg 5 punten en vanaf 1,6 3 punten; energie vanaf 1800 kcal 5 en vanaf 1500 3 punten, als absolute grenzen; neutraal bij minder dan 3 gelogde dagen | canon: "Readiness Score" | niets | V-VOE-05 |
| B-VOE-05 | Fueling rond een geplande sessie. | verbruik uit kJ (fiets) of kg maal km (lopen); klasse licht, matig, kwaliteit, lang; voor 1 g per kg per uur op het moment 1 tot 4 uur ervoor, tijdens de glijdende schaal tot 90 g per uur, na 0,3 g per kg eiwit (kracht 0,4), snel bijvullen alleen bij een kwaliteitssessie binnen 8 uur, caseine voor het slapen op kracht- en kwaliteitsdagen | literatuur_in_code: "Fueling rond sessies" | discipline | V-VOE-02, V-VOE-06, V-VOE-08, V-VOE-09 |
| B-HER-01 | Opbouw van de readiness-score. | TSB 28, ACWR 16, monotony 12, belastingshelling 8, voeding 8, krachtherstel 8, slaap 20 punten; grenzen 80, 65, 50 en 35 | canon: "Readiness Score" | niets | V-HER-01 |
| B-HER-02 | Optimaal TSB-venster. | -10 tot +5; vanaf 20 ritten met vermogen het venster rond de beste ritten | eigen_keuze: "Readiness Score" | niets | V-HER-02 |
| B-HER-03 | Slaapbehoefte, slaapschuld en nachtscore. | behoefte 8 uur of het gemiddelde van de drie langste nachten; schuld over 14 nachten; score 60 procent duur en 40 procent kwaliteit | eigen_keuze: "Readiness Score" | niets | V-HER-03 |
| B-HER-04 | Niveaus van overbelasting. | aantal vlaggen uit TSB, ACWR, monotony en strain: 1 licht, 2 matig, 3 ernstig | eigen_keuze | niets | V-HER-04 |
| B-HER-05 | Aanpassing van de week bij lage readiness of overbelasting. | readiness onder 50: fiets hoogstens 60 minuten herstel, kracht naar minimaal volume; overbelasting: herstelrit en geen beensessie | eigen_keuze | niets | V-HER-05 |
| B-HER-06 | Krachtherstel in de readiness. | dagen sinds de laatste onderlichaamsessie (1, 2, 3) en weekvolume tegen het gemiddelde (1,2 en 1,5) | eigen_keuze: "Readiness Score" | niets | V-HER-06 |
| B-HER-07 | Plateau in duurprestaties. | top-NP minder dan 5 watt of toptempo minder dan 0,05 min per km veranderd over 3 maanden bij gelijke of stijgende belasting | eigen_keuze | niets | V-HER-07 |
| B-HER-08 | Ondergrens van TSB voor een kwaliteitssessie. | knop minTsbForQuality -25 bestaat, maar geen enkele functie leest hem | geen | niets | V-HER-05 |
