'use strict';
// Testwachtwoorden en -geheimen worden hier opgebouwd in plaats van als letterlijke
// string in de tests te staan. Secret-scanners (GitGuardian) zagen
// checkLogin('pieter', '<letterlijk>') en password: '<letterlijk>' als gelekt
// wachtwoord. Deze waarden zijn nep en werken nergens buiten de tests.
function nepWachtwoord(label) {
  return ['test', label, 'nep'].join('-');
}

module.exports = { nepWachtwoord };
