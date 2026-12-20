'use strict';
// Bronnenoverzicht (B2): per bron status, laatst binnen, laatste fout, wat de
// bron levert en welke tabs minder betrouwbaar worden als hij achterloopt.
// Puur: krijgt synclog-regels (source_events) en de nieuwste data per bron
// binnen, doet zelf geen I/O. De versheidsregels zijn Pieters besluit van
// 2026-12-18 (voorstel bronnen-en-coachgeheugen):
//   slaap    verouderd als de nieuwste nacht ouder is dan 1 dag
//   gewicht  verouderd als de nieuwste meting ouder is dan 7 dagen
//   voeding  verouderd als er vandaag na 14:00 nog niets gegeten is gelogd
//   strava, hevy, garmin  alleen verouderd als de laatste poging mislukte
// Handmatig en coach zijn invoerkanalen zonder eigen versheidsregel; ze zijn
// alleen verouderd als hun laatste invoer mislukte.

const TIMEZONE = 'Europe/Amsterdam';
const SLAAP_MAX_DAGEN = 1;
const GEWICHT_MAX_DAGEN = 7;
const VOEDING_UITERLIJK_UUR = 14;

const BRONNEN = Object.freeze([
  {
    id: 'strava', label: 'Strava', manier: 'Webhook, ophalen bij paginalading en Nu synchroniseren',
    levert: 'Fiets- en loopactiviteiten met vermogen, hartslag en streams',
    voedt: ['Vandaag', 'Week', 'Activiteiten', 'Voortgang', 'Planning', 'Coach'],
    raakt: 'Belasting (CTL, ATL, TSB), compliance en fietsplafond missen de nieuwste activiteiten.',
    synchroniseerbaar: true,
  },
  {
    id: 'hevy', label: 'Hevy', manier: 'Ophalen bij paginalading en Nu synchroniseren',
    levert: 'Krachtworkouts met sets, gewichten en RPE',
    voedt: ['Vandaag', 'Week', 'Activiteiten', 'Voortgang', 'Planning', 'Coach'],
    raakt: 'Krachtprogressie, beenbelasting en fietsplafond missen de nieuwste workouts.',
    synchroniseerbaar: true,
  },
  {
    id: 'garmin', label: 'Garmin', manier: 'Personal API, automatisch ophalen (hooguit elke 3 uur) en Nu synchroniseren',
    levert: 'Slaapuren en slaapscore, gewicht, HRV en rusthartslag (HRV en rusthartslag alleen opgeslagen)',
    voedt: ['Vandaag', 'Voeding', 'Voortgang', 'Planning', 'Coach'],
    raakt: 'Slaap en gewicht komen niet meer vanzelf binnen; readiness en kcal-doelen rekenen met oude waarden.',
    synchroniseerbaar: true,
  },
  {
    id: 'gewicht', label: 'Gewicht', manier: 'Garmin (automatisch), Garmin Connect CSV-import, handmatig of via de coach',
    levert: 'Lichaamsgewicht per dag',
    voedt: ['Voeding', 'Voortgang', 'Planning', 'Coach'],
    raakt: 'Kcal- en macrodoelen, W/kg en het gewichtsdoel rekenen met een oud gewicht.',
    synchroniseerbaar: false,
  },
  {
    id: 'slaap', label: 'Slaap', manier: 'Garmin (automatisch), handmatig op Vandaag of via de coach',
    levert: 'Slaapuren, kwaliteit (zelf ingevuld) en Garmin-slaapscore per nacht',
    voedt: ['Vandaag', 'Coach'],
    raakt: 'Hersteloordeel op Vandaag en de coach missen de afgelopen nacht.',
    synchroniseerbaar: false,
  },
  {
    id: 'voeding', label: 'Voeding', manier: 'Voedingsregels in PeakForm of via de coach',
    levert: 'Gegeten maaltijden met kcal en macro\'s',
    voedt: ['Voeding', 'Coach'],
    raakt: 'Dagbalans en macro-voortgang van vandaag zijn onvolledig.',
    synchroniseerbaar: false,
  },
  {
    id: 'handmatig', label: 'Handmatig', manier: 'Invoer in PeakForm zelf',
    levert: 'Gewicht, slaap en voedingsregels die je zelf invoert',
    voedt: ['Vandaag', 'Voeding', 'Voortgang', 'Coach'],
    raakt: 'De laatste handmatige invoer is niet opgeslagen.',
    synchroniseerbaar: false,
  },
  {
    id: 'coach', label: 'Coach', manier: 'Genoemd in het coachgesprek, vastgelegd met een bon',
    levert: 'Gewicht, slaap en voedingsregels die je aan de coach doorgeeft',
    voedt: ['Vandaag', 'Voeding', 'Voortgang', 'Coach'],
    raakt: 'De laatste invoer via de coach is niet opgeslagen.',
    synchroniseerbaar: false,
  },
]);

// Lokale datum (YYYY-MM-DD) en uur in Europe/Amsterdam.
function localParts(nowMs, timeZone = TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(nowMs));
  const get = t => parts.find(p => p.type === t).value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

function toDateString(v) {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function toIso(v) {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Hele kalenderdagen van a naar b (beide YYYY-MM-DD).
function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

// Welke synclog-regels horen bij een bron. Handmatig en coach zijn kanalen
// (soort), de rest zijn bronnen (source).
function eventsFor(id, events) {
  if (id === 'handmatig') return events.filter(e => e.kind === 'handmatig');
  if (id === 'coach') return events.filter(e => e.kind === 'coach');
  return events.filter(e => e.source === id);
}

function newest(list, key) {
  let best = null;
  for (const x of list) if (x[key] && (!best || x[key] > best)) best = x[key];
  return best;
}

// events: rijen uit listSourceEvents (occurred_at, source, kind, ok, item_count, error).
// latest: { strava, hevy } = tijd nieuwste activiteit/workout; { gewicht, slaap } =
// datum nieuwste meting/nacht; voedingVandaag = aantal gegeten regels vandaag;
// voedingLaatst = tijd nieuwste voedingsregel. lastSync = settings.lastSync
// (Strava, van vóór de synclog).
function evaluateBronnen({ nowMs = Date.now(), events = [], latest = {}, lastSync = null, timeZone = TIMEZONE } = {}) {
  const { date: today, hour } = localParts(nowMs, timeZone);
  const evs = events.map(e => ({ ...e, occurred_at: toIso(e.occurred_at) }))
    .sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1));

  return BRONNEN.map(def => {
    const own = eventsFor(def.id, evs);
    const laatstePoging = own[0] || null;
    const laatsteOk = own.find(e => e.ok) || null;
    const laatsteFoutEv = own.find(e => !e.ok) || null;
    const pogingMislukt = !!(laatstePoging && !laatstePoging.ok);

    let laatstBinnen = laatsteOk ? laatsteOk.occurred_at : null;
    let nieuwsteData = null;
    let status = 'ok';
    let reden = null;

    if (def.id === 'strava' || def.id === 'hevy' || def.id === 'garmin') {
      nieuwsteData = def.id === 'garmin' ? null : toIso(latest[def.id]);
      if (def.id === 'strava' && lastSync) {
        const ls = toIso(lastSync);
        if (ls && (!laatstBinnen || ls > laatstBinnen)) laatstBinnen = ls;
      }
      if (pogingMislukt) { status = 'verouderd'; reden = 'Laatste poging mislukt: ' + laatstePoging.error; }
      else if (!laatstBinnen && !nieuwsteData) status = 'geen_data';
    } else if (def.id === 'gewicht' || def.id === 'slaap') {
      nieuwsteData = toDateString(latest[def.id]);
      const max = def.id === 'slaap' ? SLAAP_MAX_DAGEN : GEWICHT_MAX_DAGEN;
      if (!nieuwsteData) { status = 'geen_data'; }
      else {
        const oud = daysBetween(nieuwsteData, today);
        if (oud > max) {
          status = 'verouderd';
          reden = def.id === 'slaap'
            ? `Laatste nacht is ${oud} dagen oud (grens ${max} dag).`
            : `Laatste meting is ${oud} dagen oud (grens ${max} dagen).`;
        }
      }
      if (pogingMislukt && status === 'ok') { status = 'verouderd'; reden = 'Laatste invoer mislukt: ' + laatstePoging.error; }
    } else if (def.id === 'voeding') {
      nieuwsteData = toIso(latest.voedingLaatst);
      const vandaag = Number(latest.voedingVandaag) || 0;
      if (vandaag === 0 && hour >= VOEDING_UITERLIJK_UUR) {
        status = 'verouderd';
        reden = `Vandaag na ${VOEDING_UITERLIJK_UUR}:00 nog niets gegeten gelogd.`;
      } else if (!nieuwsteData && vandaag === 0) status = 'geen_data';
      if (pogingMislukt && status !== 'verouderd') { status = 'verouderd'; reden = 'Laatste invoer mislukt: ' + laatstePoging.error; }
    } else {
      // handmatig, coach: kanaal, geen eigen versheidsregel.
      if (pogingMislukt) { status = 'verouderd'; reden = 'Laatste invoer mislukt: ' + laatstePoging.error; }
      else if (!laatsteOk) status = 'geen_data';
    }

    return {
      id: def.id,
      label: def.label,
      status,
      reden,
      laatstBinnen: laatstBinnen || null,
      nieuwsteData,
      laatstePoging: laatstePoging ? { tijd: laatstePoging.occurred_at, soort: laatstePoging.kind, ok: laatstePoging.ok, aantal: laatstePoging.item_count ?? null } : null,
      laatsteFout: laatsteFoutEv ? { tijd: laatsteFoutEv.occurred_at, soort: laatsteFoutEv.kind, melding: laatsteFoutEv.error, actueel: pogingMislukt } : null,
      manier: def.manier,
      levert: def.levert,
      voedt: def.voedt,
      minderBetrouwbaar: status === 'verouderd' ? def.voedt : [],
      gevolg: status === 'verouderd' ? def.raakt : null,
      synchroniseerbaar: def.synchroniseerbaar,
    };
  });
}

module.exports = {
  BRONNEN, TIMEZONE, SLAAP_MAX_DAGEN, GEWICHT_MAX_DAGEN, VOEDING_UITERLIJK_UUR,
  evaluateBronnen, localParts, daysBetween,
};
