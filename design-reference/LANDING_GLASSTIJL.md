# Landingspagina in glasstijl (L8)

Bron van waarheid voor `/welkom`, `/aanmelden` en `/login.html`. Vervangt `SPEC.md` en de twee
schermafbeeldingen in deze map, die de stijl van voor G1 beschrijven.

Ontwerp: https://claude.ai/artifact/VooAucUZuXpZzMxUBmqscr (alleen zichtbaar voor Pieter).

## Regels

1. Eén idee per scherm: wat je vandaag kunt, duur naast kracht, de score, vragen, afsluiting.
2. Het product laten zien in plaats van beschrijven. Geen raster met uitlegkaartjes.
3. Een kader betekent iets. Glaskaarten staan alleen in de hero, waar ze een appscherm
   voorstellen, en om het aanmeldformulier. De rest staat vrij op de pagina.
4. Geen versiering die overal kan staan: geen gespatieerde kapitalen, geen cursief woord
   in een kop (alleen in het woordmerk), geen genummerde kolommen, geen verloop op tekst.
5. Copy die alleen over PeakForm kan gaan, en die klopt met de code.

## Opbouw

| Onderdeel | Klasse | Bron |
|---|---|---|
| Kleur, type, vorm | tokens | `tokens.css` |
| Glaskaart, bergscène aanmelden | `.pf-glass`, `.pf-scene` | `components.css` |
| Koppen: zware zin, lichte vervolgzin | `.pf-verdict`, `.pf-verdict__light` | `components.css`; `.kop` zet alleen de maat |
| Coachkaart | `.pf-tile.pf-card--ink` | `components.css` |
| Licht of donker | `pf-theme` in localStorage | zelfde script als `login.html` en het dashboard |
| Bergen hero en afsluiting | `.scene-svg` | inline SVG in `landing.html`, kleuren `--peak-*` |
| Nachtversie onderaan | `data-theme="dark"` op `.closing` | donkere tokens |

De bergrug is links laag en rechts hoog, zodat hij nooit achter de kop of de knop loopt.

## Inhoudelijke grenzen

- Duur (TSS) en kracht (op basis van RPE) worden nergens opgeteld.
- Kracht telt niet mee in de vormcurve, wel in readiness (8 van 100 punten).
- Geen belofte over exporteren: PeakForm heeft nog geen exportfunctie.
- Voorbeeldcijfers staan als voorbeeld gemarkeerd.
- De krachtpunten in `landing.js` volgen `readinessScore`; `test/landing.test.js` bewaakt dat.
