'use strict';
// GEGENEREERD door canonRegister.js uit docs/canon/. Niet met de hand wijzigen:
// pas het register aan en draai `npm run canon:gen`. De testsuite faalt als dit
// bestand afwijkt van het register.
//
// Exporteert elke registerparameter met een constante als eigen naam, plus
// CANON_REGELS met per regel-ID de sterkte, parameters (met band voor de
// leerlaag), toepassingsgebied, modifier en atleetmelding.

const CONSTANTEN = {};

const CANON_REGELS = {};

module.exports = Object.freeze({ ...CONSTANTEN, CANON_REGELS: Object.freeze(CANON_REGELS) });
