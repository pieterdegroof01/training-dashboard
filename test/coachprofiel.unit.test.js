'use strict';
// P1 coachprofiel: live sitebronnen per knoop plus geheugen, het promptblok,
// de literatuurtool, de nieuwe geheugencategorieën en de categoriemigratie.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const coachProfile = require('../coachProfile');
const coachMemory = require('../coachMemory');
const coachTools = require('../coachTools');
const db = require('../db');

const TODAY = '2026-12-20';

const fullUser = {
  goals: { primary: 'Sterker klimmen in de Ardennen', mode: 'ftp', timeline: 'voorjaar 2027', weightTarget: '90-92', weightTargetDate: '2027-04-01', notes: 'Liever geen lange binnenritten' },
  patterns: [{ day: 'saturday', modality: 'cycling', duration: 180, zone: 'Z2', timeOfDay: '08:00' }],
  literature: [{ id: '1', title: 'Seiler 2010 polarized', content: 'x'.repeat(30000), addedDate: '2026-11-01' }, { id: '2', title: 'Rønnestad concurrent', content: 'kort' }],
};
const fullSettings = {
  age: 34, ftp: 280, lthr: 168, lthrRun: 174, thresholdPace: 275, hrMax: 192,
  targetWeightLossPerWeek: 0.5, targetKcalPerDay: 2600,
  weekCapacity: { hours: 9.5, strengthSessions: 2, preferredDays: ['monday', 'saturday'] },
  mealTimes: { weekdayBreakfast: '07:15', weekdayDinner: '18:30', weekendBreakfast: '09:00' },
  unreliablePowerStart: '2024-03-01', unreliablePowerEnd: '2024-05-15',
};
const goalEvents = [
  { id: 7, name: 'Amstel Gold toertocht', date: '2027-04-18', priority: 'A', sport: 'cycling', duration_min: 330, elevation_m: 2400, effort_pattern: 'variable', days: 1, surface: 'road', preset: 'gran_fondo' },
  { id: 8, name: 'Oud doel', date: '2026-10-01', priority: 'C', sport: 'running' },
];
const weight = { '2026-12-10': 93.4, '2026-12-18': 92.6, '2026-12-25': 99 };
const slots = [
  { slot_date: '2026-12-21', minutes: 90, modalities: ['cycling'], time_of_day: '07:00' },
  { slot_date: '2027-01-30', minutes: 60, modalities: ['running'], time_of_day: null },
];
const bronStatus = [
  { id: 'slaap', label: 'Slaap', status: 'verouderd', reden: 'Laatste nacht is 5 dagen oud (grens 1 dag).' },
  { id: 'strava', label: 'Strava', status: 'ok', reden: null },
  { id: 'voeding', label: 'Voeding', status: 'geen_data', reden: null },
  { id: 'coach', label: 'Coach', status: 'geen_data', reden: null },
];
const memories = [
  { id: 1, fact: 'Linkerknie zeurt bij diepe squats', category: 'blessure', updated_at: '2026-12-18T10:00:00Z', links: [{ kind: 'sport', target: 'strength' }] },
  { id: 2, fact: 'Werkt dinsdag en donderdag op kantoor', category: 'beschikbaarheid', updated_at: '2026-12-18T10:00:00Z', links: [] },
  { id: 3, fact: 'Drukke periode', category: 'gevoel', expires_at: '2026-12-01', links: [] },
];

function build(extra = {}) {
  return coachProfile.buildProfile({
    user: fullUser, settings: fullSettings, goalEvents, weight, availabilitySlots: slots, bronStatus,
    memories, today: TODAY, ...extra,
  });
}
const node = (p, key) => p.nodes.find(n => n.key === key);
const texts = (p, key) => node(p, key).lines.map(l => l.text);

test('knopen: acht in kaartvolgorde, elke geheugencategorie is een knoop', () => {
  const p = build();
  assert.deepStrictEqual(p.nodes.map(n => n.key), ['doel', 'lichaam', 'beschikbaarheid', 'voorkeur', 'achtergrond', 'blessure', 'gevoel', 'afspraak']);
  assert.deepStrictEqual([...coachMemory.CATEGORIES].sort(), coachProfile.NODES.map(n => n.key).sort());
});

test('Doel: eventprofiel, hoofddoel, focus, termijn, streefgewicht, afvaltempo, eigen kcal-doel, notitie; verleden doel valt weg', () => {
  const t = texts(build(), 'doel');
  const ev = t.find(x => x.startsWith('A-doel'));
  assert.ok(ev, 'A-doel ontbreekt');
  for (const part of ['Amstel Gold toertocht', '2027-04-18', 'fietsen', 'duur 5 u 30 min', '2400 hoogtemeters', 'inspanning wisselend', 'ondergrond weg', 'soort gran fondo', 'over 17 weken']) {
    assert.ok(ev.includes(part), `${part} niet in: ${ev}`);
  }
  assert.ok(!t.some(x => x.includes('Oud doel')));
  assert.ok(t.includes('Hoofddoel: Sterker klimmen in de Ardennen'));
  assert.ok(t.includes('Trainingsfocus: FTP / drempel verbeteren'));
  assert.ok(t.includes('Termijn: voorjaar 2027'));
  assert.ok(t.includes('Streefgewicht: 90-92 kg (bereiken op 2027-04-01)'));
  assert.ok(t.includes('Gewenst afvaltempo: 0,5 kg per week'));
  assert.ok(t.includes('Zelf ingesteld kcal-doel: 2600 kcal per dag'));
  assert.ok(t.includes('Notitie bij de doelen: Liever geen lange binnenritten'));
  const l = node(build(), 'doel').lines[0];
  assert.deepStrictEqual({ origin: l.origin, sourceKey: l.sourceKey, href: l.href }, { origin: 'site', sourceKey: 'goal_event:7', href: '/doelen' });
});

test('Lichaam en drempels: ingestelde waarden en laatste meting met datum (geen toekomst)', () => {
  const t = texts(build(), 'lichaam');
  assert.ok(t.includes('Leeftijd: 34 jaar'));
  assert.ok(t.includes('Laatst gemeten gewicht: 92,6 kg (2026-12-18)'));
  assert.ok(t.includes('LTHR fiets (ingesteld): 168 bpm'));
  assert.ok(t.includes('LTHR hardlopen (ingesteld): 174 bpm'));
  assert.ok(t.includes('Drempeltempo hardlopen (ingesteld): 4:35 per km'));
  assert.ok(t.includes('Maximale hartslag (ingesteld): 192 bpm'));
  assert.ok(t.some(x => x.startsWith('FTP ingesteld, testdatum onbekend') && x.endsWith('280 W')));
});

test('Beschikbaarheid: weekcapaciteit, voorkeursdagen, vaste sessies, slots binnen 14 dagen', () => {
  const t = texts(build(), 'beschikbaarheid');
  assert.ok(t.includes('Weekcapaciteit: 9,5 uur training per week'));
  assert.ok(t.includes('Krachtsessies per week: 2'));
  assert.ok(t.includes('Voorkeursdagen om te trainen: ma, za'));
  const fixed = t.find(x => x.startsWith('Vaste sessies'));
  assert.ok(fixed && fixed.includes('za 08:00') && fixed.includes('180 min'), fixed);
  const sl = t.find(x => x.startsWith('Opgegeven tijd'));
  assert.ok(sl.includes('ma 21-12 1 u 30 min (fiets, vanaf 07:00)'), sl);
  assert.ok(!sl.includes('30-01'), 'slot buiten 14 dagen valt weg');
  assert.ok(texts(build(), 'beschikbaarheid').length >= 5);
  const mem = node(build(), 'beschikbaarheid').lines.find(l => l.origin === 'geheugen');
  assert.strictEqual(mem.text, 'Werkt dinsdag en donderdag op kantoor');
});

test('Voorkeur: maaltijdtijden; Achtergrond: bronnen, achterlopende bron, vermogensmeter, literatuurtitels', () => {
  const v = texts(build(), 'voorkeur');
  assert.ok(v.includes('Maaltijdtijden doordeweeks: ontbijt 07:15, diner 18:30'));
  assert.ok(v.includes('Maaltijdtijden weekend: ontbijt 09:00'));
  const a = texts(build(), 'achtergrond');
  assert.ok(a.some(x => x.startsWith('Gekoppelde bronnen: Strava') && x.includes('Hevy')));
  assert.ok(a.some(x => x.startsWith('Gekoppelde bronnen:') && x.includes('Garmin (Slaapuren en slaapscore')));
  assert.ok(a.some(x => x.startsWith('Zonder automatische koppeling') && x.includes('Gewicht (Garmin (automatisch), Garmin Connect CSV-import') && /nog nergens in meegerekend/.test(x)));
  assert.ok(a.includes('Slaap loopt achter: Laatste nacht is 5 dagen oud (grens 1 dag).'));
  assert.ok(!a.some(x => x.startsWith('Strava')));
  assert.ok(a.includes('Voeding: nog geen gegevens binnen'));
  assert.ok(!a.some(x => x.startsWith('Coach:')), 'invoerkanalen niet als bron');
  assert.ok(a.some(x => x.includes('2024-03-01 t/m 2024-05-15')));
  assert.ok(a.some(x => x.includes('"Seiler 2010 polarized"') && x.includes('haal_literatuur')));
  assert.ok(!a.join(' ').includes('xxxx'), 'literatuurinhoud gaat niet mee in het profiel');
  // Kaart (P2) toont een tekst zonder toolnaam; de prompt houdt de volledige tekst.
  const lit = node(build(), 'achtergrond').lines.find(l => l.sourceKey === 'literature');
  assert.strictEqual(lit.display, 'Eigen literatuur: "Seiler 2010 polarized"; "Rønnestad concurrent"');
  assert.ok(!node(build(), 'achtergrond').lines.some(l => l.sourceKey !== 'literature' && 'display' in l));
});

test('leeg veld = regel weggelaten, nooit "onbekend"; lege knopen blijven leeg', () => {
  const p = coachProfile.buildProfile({ user: {}, settings: {}, goalEvents: [], weight: {}, memories: [], today: TODAY });
  for (const key of ['doel', 'lichaam', 'beschikbaarheid', 'voorkeur', 'blessure', 'gevoel', 'afspraak']) {
    assert.deepStrictEqual(node(p, key).lines, [], key);
  }
  // Achtergrond heeft altijd de vaste bronnenlijst.
  assert.ok(node(p, 'achtergrond').lines.length >= 1);
  const all = p.nodes.flatMap(n => n.lines.map(l => l.text)).join('\n');
  assert.doesNotMatch(all, /onbekend|undefined|null|NaN/i);
});

test('geen engine-uitvoer in site-regels', () => {
  const ENGINE = /\b(ctl|atl|tsb|acwr|monotony|readiness|e1rm|etl|tss|w'?bal|rolling|vorm|belasting|macrodoel)\b/i;
  for (const l of build().nodes.flatMap(n => n.lines).filter(l => l.origin === 'site')) {
    assert.doesNotMatch(l.text, ENGINE, l.text);
  }
  // De module leest niets uit de engine.
  const src = fs.readFileSync(path.join(__dirname, '..', 'coachProfile.js'), 'utf8');
  assert.doesNotMatch(src, /require\('\.\/engine'\)/);
});

test('geheugen: verlopen punten weg, gekoppelde punten gemarkeerd en vooraan in de prompt', () => {
  const p = build({ keys: new Set(['sport|strength']) });
  assert.strictEqual(node(p, 'gevoel').lines.length, 0, 'verlopen punt valt weg');
  const knee = node(p, 'blessure').lines[0];
  assert.strictEqual(knee.linked, true);
  assert.strictEqual(knee.id, 1);
  const txt = coachProfile.profileForPrompt(p);
  assert.match(txt, /^COACHPROFIEL VAN DE ATLEET/);
  const iLinked = txt.indexOf('Hoort bij het onderwerp');
  assert.ok(iLinked > 0 && txt.indexOf('Blessure: Linkerknie zeurt bij diepe squats (2026-12-18)') > iLinked);
  assert.strictEqual(txt.split('Linkerknie').length - 1, 1, 'gekoppeld punt niet dubbel');
  assert.match(txt, /\nBeschikbaarheid\n(- \[site\].*\n)+- \[gesprek\] Werkt dinsdag en donderdag op kantoor \(2026-12-18\)/);
  assert.doesNotMatch(txt, /\nGevoel\n/, 'lege knoop niet in de prompt');
  assert.doesNotMatch(txt, /\nAfspraak\n/);
});

test('promptblok bevat elke bron uit de tabel van het voorstel', () => {
  const txt = coachProfile.profileForPrompt(build());
  for (const s of ['A-doel: Amstel Gold', 'Hoofddoel', 'Termijn', 'Streefgewicht', 'afvaltempo', 'Leeftijd', 'FTP ingesteld', 'LTHR fiets', 'LTHR hardlopen', 'Drempeltempo', 'Maximale hartslag', 'Laatst gemeten gewicht',
    'Weekcapaciteit', 'Opgegeven tijd', 'Vaste sessies', 'Maaltijdtijden', 'Gekoppelde bronnen', 'Zonder automatische koppeling', 'Vermogensmeter onbetrouwbaar', 'Eigen literatuur']) {
    assert.ok(txt.includes(s), s);
  }
  assert.strictEqual(coachProfile.profileForPrompt({ nodes: [] }), '');
});

test('haal_literatuur: deel van de titel, delen van LIT_CHUNK, fouten met titellijst', () => {
  assert.ok(coachTools.READ_TOOLS.some(t => t.name === 'haal_literatuur'));
  assert.ok(coachTools.READ_TOOL_NAMES.has('haal_literatuur'));
  const data = { literature: fullUser.literature };
  const r1 = coachTools.runReadTool('haal_literatuur', { titel: 'seiler' }, data);
  assert.strictEqual(r1.titel, 'Seiler 2010 polarized');
  assert.strictEqual(r1.delen, Math.ceil(30000 / coachTools.LIT_CHUNK));
  assert.strictEqual(r1.inhoud.length, coachTools.LIT_CHUNK);
  const r3 = coachTools.runReadTool('haal_literatuur', { titel: 'Seiler', deel: 99 }, data);
  assert.strictEqual(r3.deel, r3.delen);
  assert.strictEqual(r3.inhoud.length, 30000 - (r3.delen - 1) * coachTools.LIT_CHUNK);
  assert.strictEqual(coachTools.runReadTool('haal_literatuur', { titel: 'rønnestad' }, data).inhoud, 'kort');
  const none = coachTools.runReadTool('haal_literatuur', { titel: 'Banister' }, data);
  assert.ok(none.fout && none.titels.length === 2);
  const multi = coachTools.runReadTool('haal_literatuur', { titel: 'e' }, data);
  assert.match(multi.fout, /meerdere/);
  assert.match(coachTools.runReadTool('haal_literatuur', { titel: 'x' }, { literature: [] }).fout, /geen literatuur/);
});

test('geheugen: nieuwe categorieën lichaam, beschikbaarheid, achtergrond worden geaccepteerd', () => {
  for (const c of ['lichaam', 'beschikbaarheid', 'achtergrond']) {
    assert.ok(!coachMemory.validateFact('Fietst sinds 2019 op de weg', c).error, c);
    assert.ok(coachMemory.EXTRACTION_SCHEMA.properties.operaties.items.properties.categorie.enum.includes(c));
    assert.match(coachMemory.EXTRACTION_SYSTEM, new RegExp(`- ${c}:`));
  }
  assert.ok(coachMemory.validateFact('FTP is 300 W', 'lichaam').error, 'engine-termen blijven geweigerd');
});

test('migratie: oude CHECK met vijf categorieën wordt verruimd, herhaalbaar', async () => {
  const { newDb } = require('pg-mem');
  const mem = newDb();
  mem.public.none(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT);
    CREATE TABLE coach_memory (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id),
      fact TEXT NOT NULL,
      -- Postgres noemt de inline CHECK coach_memory_category_check; pg-mem
      -- verzint een eigen naam, dus hier expliciet dezelfde naam.
      category TEXT NOT NULL CONSTRAINT coach_memory_category_check CHECK (category IN ('blessure','voorkeur','afspraak','gevoel','doel'))
    );
    INSERT INTO users (username) VALUES ('pieter');
  `);
  assert.throws(() => mem.public.none("INSERT INTO coach_memory (user_id, fact, category) VALUES (1, 'Fietst sinds 2019', 'achtergrond')"));
  mem.public.none(db.COACH_MEMORY_CATEGORY_SQL);
  mem.public.none(db.COACH_MEMORY_CATEGORY_SQL);
  mem.public.none("INSERT INTO coach_memory (user_id, fact, category) VALUES (1, 'Fietst sinds 2019', 'achtergrond')");
  assert.throws(() => mem.public.none("INSERT INTO coach_memory (user_id, fact, category) VALUES (1, 'x y z', 'onzin')"));
  assert.match(db.COACH_MEMORY_SQL, /'lichaam','beschikbaarheid','achtergrond'/);
});

// server.js wordt niet gerequired (start een poort); broncontroles.
const SERVER_JS = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const between = (a, b) => { const i = SERVER_JS.indexOf(a); const j = SERVER_JS.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i, a); return SERVER_JS.slice(i, j); };

test('server: GET /api/coach/profile, literatuur naar de tools, initSchema draait de categoriemigratie', () => {
  assert.match(SERVER_JS, /app\.get\('\/api\/coach\/profile'/);
  const tools = between('function coachToolData(ctx)', '\n}');
  assert.match(tools, /literature: ctx\.user\.literature/);
  const DB_JS = fs.readFileSync(path.join(__dirname, '..', 'db.js'), 'utf8');
  assert.match(DB_JS, /\$\{COACH_MEMORY_SQL\}\n\$\{COACH_MEMORY_CATEGORY_SQL\}/);
  const sys = between('function buildCoachChatSystem(', '// Coachprofiel (P1)');
  assert.doesNotMatch(sys, /goals\.weightTarget|goals\.primary/, 'doelen staan in het profiel, niet dubbel in het engine-blok');
});
