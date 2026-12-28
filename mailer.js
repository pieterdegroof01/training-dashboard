'use strict';
// E-mail via Resend over HTTPS (Railway laat SMTP alleen vanaf Pro toe).
// Zonder RESEND_API_KEY gaat er niets de deur uit en geeft configured() false.
// MAIL_FROM moet op een domein staan dat bij Resend is geverifieerd.
const axios = require('axios');

const configured = (env = process.env) => !!env.RESEND_API_KEY;

// Basisadres voor links in mails. Nooit uit de Host-header: die kiest de aanvrager zelf.
function appUrl(env = process.env) {
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, '');
  if (/^staging$/i.test(env.RAILWAY_ENVIRONMENT_NAME || '') && env.RAILWAY_PUBLIC_DOMAIN) return `https://${env.RAILWAY_PUBLIC_DOMAIN}`;
  return 'https://peakform.me';
}

const esc = t => String(t).replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`);

// regels = alinea's platte tekst; knop = { tekst, url }
function opmaak(regels, knop) {
  const p = t => `<p style="margin:0 0 16px">${esc(t)}</p>`;
  const [eerste, ...rest] = regels;
  return {
    text: [eerste, knop && `${knop.tekst}:\n${knop.url}`, ...rest, 'PeakForm'].filter(Boolean).join('\n\n'),
    html: `<div style="font:16px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#1c2430;max-width:520px">${p(eerste)}${knop
      ? `<p style="margin:0 0 16px"><a href="${esc(knop.url)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600">${esc(knop.tekst)}</a></p>` : ''}${rest.map(p).join('')}${p('PeakForm')}</div>`,
  };
}

const herstelMail = ({ username, url }) => ({
  subject: 'Je inloggegevens voor PeakForm',
  ...opmaak([
    `Je gebruikersnaam is ${username}. Met de link hieronder kies je een nieuw wachtwoord.`,
    'De link werkt één keer en is 24 uur geldig. Weet je je wachtwoord nog, dan kun je gewoon inloggen.',
    'Heb je dit niet aangevraagd? Dan hoef je niets te doen, je wachtwoord blijft hetzelfde.',
  ], { tekst: 'Nieuw wachtwoord kiezen', url }),
});
// Bewust zonder gebruikersnaam: bij een tikfout komt deze mail bij een vreemde aan.
const bevestigMail = ({ url }) => ({
  subject: 'Bevestig je e-mailadres voor PeakForm',
  ...opmaak([
    'Dit adres is ingevuld bij een account op PeakForm. Bevestig het, dan kun je er later je inloggegevens mee herstellen.',
    'De link is 24 uur geldig.',
    'Ken je PeakForm niet? Bevestig dan niet en negeer deze mail.',
  ], { tekst: 'E-mailadres bevestigen', url }),
});
const wachtwoordGewijzigdMail = ({ username }) => ({
  subject: 'Je wachtwoord voor PeakForm is gewijzigd',
  ...opmaak([
    `Het wachtwoord van ${username} is zojuist gewijzigd via een herstellink. Alle apparaten zijn uitgelogd.`,
    'Was jij dit niet? Vraag op het inlogscherm meteen een nieuwe herstellink aan.',
  ]),
});
const adresGewijzigdMail = ({ username }) => ({
  subject: 'Je e-mailadres bij PeakForm is gewijzigd',
  ...opmaak([
    `Dit adres hoort niet meer bij het account ${username}. Herstel van de inloggegevens loopt voortaan niet meer via dit adres.`,
    'Was jij dit niet? Wijzig dan je wachtwoord in Instellingen en neem contact op met de beheerder.',
  ]),
});

// → true als Resend de mail heeft aangenomen, false zonder sleutel. Gooit bij een storing.
async function send(to, mail, { env = process.env, http = axios } = {}) {
  if (!configured(env)) return false;
  try {
    await http.post('https://api.resend.com/emails', {
      from: env.MAIL_FROM || 'PeakForm <inlog@peakform.me>', to: [to], ...mail,
    }, { headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` }, timeout: 10000 });
    return true;
  } catch (err) {
    // Alleen status en melding: het axios-foutobject bevat de sleutel en de link.
    throw new Error(`Resend ${err.response?.status || ''} ${err.response?.data?.message || err.message}`.replace(/\s+/g, ' '));
  }
}

module.exports = { configured, appUrl, send, herstelMail, bevestigMail, wachtwoordGewijzigdMail, adresGewijzigdMail };
