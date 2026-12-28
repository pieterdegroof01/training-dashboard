'use strict';

const { Pool } = require('pg');
const { createDataCache } = require('./dataCache');
const { SCHEMA_SQL: AI_USAGE_SQL } = require('./aiUsage');

let pool = null;

// Laadtijd maatregel 3: geheugencache voor de zware leesfuncties (dataCache.js).
// DATA_CACHE=off zet hem uit zonder deploy van andere code.
// Tabellen in INPUT_FINGERPRINT_PARTS (onderaan). Alleen schrijven hiernaar
// maakt de cache ongeldig; een nieuwe invoertabel hoort op beide plekken.
const INPUT_TABLES = ['activities', 'hevy_workouts', 'weights', 'nutrition', 'food_log', 'availability_slots',
  'athlete_model_params', 'exercise_templates', 'goals', 'sleep', 'activity_streams'];
const dataCache = createDataCache({
  fingerprint: userId => getInputFingerprint(userId),
  inputTables: INPUT_TABLES,
  enabled: process.env.DATA_CACHE !== 'off',
});

if (process.env.DATABASE_URL) {
  const isInternal = process.env.DATABASE_URL.includes('railway.internal');
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: isInternal ? false : { rejectUnauthorized: false },
  });
  // Elke verbinding volgen, zodat ook transacties via pool.connect() (en
  // queries buiten db.js om) de cache ongeldig maken.
  pool.on('connect', client => dataCache.trackClient(client));
}

// Alleen voor tests: een vervangende pool (pg-mem). Cache uit: tests lezen
// en schrijven buiten de gevolgde verbindingen om.
function _setPoolForTest(p) { pool = p; dataCache.setEnabled(false); }

async function query(text, params) {
  return pool.query(text, params);
}

// Leesfunctie met geheugencache. name + argumenten vormen de sleutel.
function cachedReader(name, fn) {
  return function (userId, ...args) {
    return dataCache.cached(name + ':' + userId + ':' + JSON.stringify(args), userId, () => fn(userId, ...args));
  };
}

// goals-tabel (C8) plus eventprofiel. Los zodat de test exact dezelfde
// migratie draait als initSchema (idempotent: IF NOT EXISTS).
const GOALS_SQL = `
    CREATE TABLE IF NOT EXISTS goals (
      id            BIGSERIAL PRIMARY KEY,
      user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      goal_type     TEXT NOT NULL,
      weight        SMALLINT NOT NULL DEFAULT 2 CHECK (weight BETWEEN 1 AND 3),
      target_date   DATE,
      target_value  REAL,
      baseline_value REAL,
      metric        TEXT,
      status        TEXT NOT NULL DEFAULT 'active',
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      notes         TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_goals_user_status ON goals (user_id, status);
    -- C8: doelen met A/B/C-prioriteit (weight 3/2/1), naam en sport.
    ALTER TABLE goals ADD COLUMN IF NOT EXISTS name TEXT;
    ALTER TABLE goals ADD COLUMN IF NOT EXISTS sport TEXT;
    -- Eventprofiel: optioneel; leeg = huidig gedrag (canon "Specificiteit per eventtype").
    ALTER TABLE goals ADD COLUMN IF NOT EXISTS duration_min   INTEGER;
    ALTER TABLE goals ADD COLUMN IF NOT EXISTS elevation_m    INTEGER;
    ALTER TABLE goals ADD COLUMN IF NOT EXISTS effort_pattern TEXT;
    ALTER TABLE goals ADD COLUMN IF NOT EXISTS days           SMALLINT;
    ALTER TABLE goals ADD COLUMN IF NOT EXISTS surface        TEXT;
    ALTER TABLE goals ADD COLUMN IF NOT EXISTS preset         TEXT;
`;

// Gesprekken (M6h): elk coachbericht hoort bij één gesprek. Los van weken;
// de atleet start er op elk moment een nieuw en kan oude voortzetten.
// Berichten van vóór M6h krijgen er bij het opstarten een per week
// (migrateCoachConversations).
const COACH_CONVERSATIONS_SQL = `
    CREATE TABLE IF NOT EXISTS coach_conversations (
      id             BIGSERIAL PRIMARY KEY,
      user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title          TEXT,
      started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_active_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_coach_conversations_user ON coach_conversations (user_id, last_active_at);
    ALTER TABLE coach_messages ADD COLUMN IF NOT EXISTS conversation_id BIGINT REFERENCES coach_conversations(id) ON DELETE CASCADE;
    CREATE INDEX IF NOT EXISTS idx_coach_messages_conversation ON coach_messages (conversation_id, created_at);
`;

// Geheugen van de coach (M6i): korte feiten over de atleet uit eerdere
// gesprekken (coachMemory.js toetst ze). memory_notes op een coachbericht is
// wat er na die beurt onthouden, bijgewerkt of vergeten werd ("Onthouden: …").
const COACH_MEMORY_SQL = `
    CREATE TABLE IF NOT EXISTS coach_memory (
      id                     BIGSERIAL PRIMARY KEY,
      user_id                BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fact                   TEXT NOT NULL,
      category               TEXT NOT NULL CHECK (category IN ('blessure','voorkeur','afspraak','gevoel','doel','lichaam','beschikbaarheid','achtergrond')),
      source_conversation_id BIGINT REFERENCES coach_conversations(id) ON DELETE SET NULL,
      created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_coach_memory_user ON coach_memory (user_id, updated_at);
    ALTER TABLE coach_messages ADD COLUMN IF NOT EXISTS memory_notes JSONB;
    -- M6k: tijdgebonden punten verlopen vanzelf (niet meer in de prompt).
    ALTER TABLE coach_memory ADD COLUMN IF NOT EXISTS expires_at DATE;
    -- P3 coachprofiel: wie het punt vastlegde, 'coach' (extractie uit een gesprek) of 'atleet' (zelf toegevoegd). Alleen de server zet het.
    ALTER TABLE coach_memory ADD COLUMN IF NOT EXISTS added_by TEXT NOT NULL DEFAULT 'coach';
    -- M6k: koppelingen van een punt naar bestaande PeakForm-objecten. Soorten
    -- uit een vaste lijst (oefening, spiergroep, sessietype, sport, weekdag)
    -- staan in target_key; doel, gesprek en ander punt hebben een echte
    -- verwijzing, zodat de koppeling verdwijnt als het doel verdwijnt.
    -- coachMemory.validateLinks toetst elk doel vóór het hier komt.
    CREATE TABLE IF NOT EXISTS coach_memory_links (
      id                     BIGSERIAL PRIMARY KEY,
      user_id                BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      memory_id              BIGINT NOT NULL REFERENCES coach_memory(id) ON DELETE CASCADE,
      kind                   TEXT NOT NULL CHECK (kind IN ('oefening','spiergroep','sessietype','sport','weekdag','doel','gesprek','punt')),
      target_key             TEXT,
      target_goal_id         BIGINT REFERENCES goals(id) ON DELETE CASCADE,
      target_conversation_id BIGINT REFERENCES coach_conversations(id) ON DELETE CASCADE,
      target_memory_id       BIGINT REFERENCES coach_memory(id) ON DELETE CASCADE,
      created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_coach_memory_links_memory ON coach_memory_links (memory_id);
    CREATE INDEX IF NOT EXISTS idx_coach_memory_links_user_kind ON coach_memory_links (user_id, kind, target_key);
`;

// Coachprofiel P1: drie nieuwe geheugencategorieën (knopen lichaam,
// beschikbaarheid, achtergrond). Een bestaande tabel heeft nog de oude CHECK
// met vijf waarden; Postgres noemt die coach_memory_category_check. Weggooien
// en opnieuw zetten is herhaalbaar bij elke start (kleine tabel).
const COACH_MEMORY_CATEGORY_SQL = `
    ALTER TABLE coach_memory DROP CONSTRAINT IF EXISTS coach_memory_category_check;
    ALTER TABLE coach_memory ADD CONSTRAINT coach_memory_category_check
      CHECK (category IN ('blessure','voorkeur','afspraak','gevoel','doel','lichaam','beschikbaarheid','achtergrond'));
`;

// Fueling F1: maaltijdmoment 'during' (tijdens training, canon VOE-12). Een
// bestaande tabel heeft nog de CHECK met vijf momenten; Postgres noemt die
// food_log_meal_check. Weggooien en opnieuw zetten is herhaalbaar bij elke start.
const FOOD_LOG_MEAL_SQL = `
    ALTER TABLE food_log DROP CONSTRAINT IF EXISTS food_log_meal_check;
    ALTER TABLE food_log ADD CONSTRAINT food_log_meal_check
      CHECK (meal IN ('breakfast','snack','lunch','dinner','bedtime','during'));
`;

// Gegevens uit het gesprek (M6j): data_log = bon van wat de coach direct
// vastlegde (gewicht, slaap, voedingsregel) met de oude waarde voor Ongedaan
// maken; settings_proposal = bevestigingskaart voor instellingen en doelen.
const COACH_DATA_SQL = `
    ALTER TABLE coach_messages ADD COLUMN IF NOT EXISTS data_log JSONB;
    ALTER TABLE coach_messages ADD COLUMN IF NOT EXISTS settings_proposal JSONB;
    -- Profielvraag (P5 coachprofiel): de lege profielknoop waarnaar de coach in
    -- dit antwoord vroeg. Per knoop één keer ooit, per gesprek hoogstens één.
    ALTER TABLE coach_messages ADD COLUMN IF NOT EXISTS profile_question TEXT;
`;

// Synclog van de bronnen (B1): elke Strava-sync, Hevy-ophaling, gewichtimport
// en handmatige invoer schrijft één regel. Basis voor GET /api/bronnen (B2).
// integration_tokens bewaart het nieuwste Strava refresh token, zodat een
// geroteerd token een redeploy overleeft (env is alleen de eerste terugval).
const SOURCE_EVENTS_SQL = `
    CREATE TABLE IF NOT EXISTS source_events (
      id          BIGSERIAL PRIMARY KEY,
      user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source      TEXT NOT NULL CHECK (source IN ('strava','hevy','gewicht','slaap','voeding','garmin')),
      kind        TEXT NOT NULL CHECK (kind IN ('webhook','sync','ophalen','import','handmatig','coach')),
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ok          BOOLEAN NOT NULL,
      item_count  INTEGER,
      error       TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_source_events_user ON source_events (user_id, source, occurred_at);
    CREATE TABLE IF NOT EXISTS integration_tokens (
      provider      TEXT PRIMARY KEY,
      refresh_token TEXT NOT NULL,
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );
`;

// MU3: koppelingen per gebruiker. secret_enc is versleuteld (integrations.js);
// meta bevat alleen niet-geheime gegevens (Strava-atleet-id en naam, scope).
// Eén Strava-atleet hoort bij hooguit één gebruiker: de webhook zoekt op
// owner_id, dus een dubbele koppeling zou ritten bij de verkeerde neerzetten.
const USER_INTEGRATIONS_SQL = `
    CREATE TABLE IF NOT EXISTS user_integrations (
      user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider   TEXT NOT NULL CHECK (provider IN ('strava','hevy','kookboek','garmin')),
      secret_enc TEXT,
      meta       JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, provider)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_integrations_strava_athlete
      ON user_integrations ((meta->>'athleteId')) WHERE provider = 'strava' AND meta ? 'athleteId';
`;

const SOURCE_EVENT_SOURCES = Object.freeze(['strava', 'hevy', 'gewicht', 'slaap', 'voeding', 'garmin']);
const SOURCE_EVENT_KINDS = Object.freeze(['webhook', 'sync', 'ophalen', 'import', 'handmatig', 'coach']);

// B2: soort 'coach' (invoer via het coachgesprek) kwam na B1. Een bestaande
// tabel krijgt de verruimde CHECK alleen als die 'coach' nog niet kent.
const SOURCE_EVENTS_MIGRATE_SQL = `
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'source_events_kind_check'
          AND pg_get_constraintdef(oid) NOT LIKE '%coach%'
      ) THEN
        ALTER TABLE source_events DROP CONSTRAINT source_events_kind_check;
        ALTER TABLE source_events ADD CONSTRAINT source_events_kind_check
          CHECK (kind IN ('webhook','sync','ophalen','import','handmatig','coach'));
      END IF;
      -- B4: bron 'garmin' (Personal API) kwam na B2.
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'source_events_source_check'
          AND pg_get_constraintdef(oid) NOT LIKE '%garmin%'
      ) THEN
        ALTER TABLE source_events DROP CONSTRAINT source_events_source_check;
        ALTER TABLE source_events ADD CONSTRAINT source_events_source_check
          CHECK (source IN ('strava','hevy','gewicht','slaap','voeding','garmin'));
      END IF;
    END $$;
`;

// B4: Garmin Personal API. Slaapscore (0-100) als extra kolom bij sleep; HRV
// en rusthartslag per dag in garmin_daily, alleen opgeslagen (nog niet in
// readiness, eerst een canonsectie). garmin_daily is bewust geen invoertabel
// van de engine en staat dus niet in INPUT_TABLES.
const GARMIN_SQL = `
    ALTER TABLE sleep ADD COLUMN IF NOT EXISTS score SMALLINT;
    CREATE TABLE IF NOT EXISTS garmin_daily (
      user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date           DATE NOT NULL,
      hrv_last_night REAL,
      hrv_weekly_avg REAL,
      hrv_status     TEXT,
      resting_hr     SMALLINT,
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, date)
    );
`;
const SOURCE_EVENTS_RETENTION_DAYS = 180;

// Het bewaarde plan tot het doel (PLA3, canon:PLA-07).
const GOAL_PLANS_SQL = `
    CREATE TABLE IF NOT EXISTS goal_plans (
      user_id    BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      plan       JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );`;

// AGN2: de geheime agendalink, hooguit een per gebruiker. De link geeft alleen het
// trainingsplan te lezen en moet opnieuw getoond kunnen worden, dus hij staat er leesbaar in.
// fetched_at: wanneer een agenda hem voor het laatst ophaalde; served: wat er toen in stond
// (calendarFeed.feedState), om te zien of die agenda achterloopt.
// INL1: inloggegevens herstellen per e-mail (account.js). users.email is altijd een
// bevestigd adres; een nieuw adres wacht in account_tokens tot de link is gebruikt.
// Per gebruiker en soort hooguit één code, dus een nieuwe link vervangt de vorige.
// Alleen de sha256 van de code staat hier.
const ACCOUNT_RECOVERY_SQL = `
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email);
    CREATE TABLE IF NOT EXISTS account_tokens (
      user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind       TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      email      TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (user_id, kind)
    );`;

const CALENDAR_FEEDS_SQL = `
    CREATE TABLE IF NOT EXISTS calendar_feeds (
      user_id    BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token      TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      fetched_at TIMESTAMPTZ
    );
    ALTER TABLE calendar_feeds ADD COLUMN IF NOT EXISTS served JSONB;`;

// AGN4a, proef met slepen in Apple Agenda (agendaProef.js). Een tabel voor alles, los van het
// plan, zodat hij na de proef in een keer weg kan. kind: toestel, afspraak of log. Alleen
// aangemaakt waar de proef aanstaat, dus nooit op productie.
const CALDAV_PROEF_SQL = `
    CREATE TABLE IF NOT EXISTS caldav_proef (
      id      BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind    TEXT NOT NULL,
      key     TEXT,
      data    JSONB NOT NULL,
      UNIQUE (user_id, kind, key)
    );`;

async function initSchema() {
  if (!pool) {
    console.warn('DB: geen DATABASE_URL geconfigureerd — schema-initialisatie overgeslagen');
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id               BIGSERIAL PRIMARY KEY,
      username         TEXT UNIQUE NOT NULL,
      password_hash    TEXT,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
      goals            JSONB NOT NULL DEFAULT '{}'::jsonb,
      patterns         JSONB NOT NULL DEFAULT '[]'::jsonb,
      settings         JSONB NOT NULL DEFAULT '{}'::jsonb,
      week_plan        JSONB NOT NULL DEFAULT '{}'::jsonb,
      ai_insights      JSONB NOT NULL DEFAULT '{}'::jsonb,
      week_availability JSONB NOT NULL DEFAULT '{}'::jsonb,
      calibration      JSONB NOT NULL DEFAULT '{}'::jsonb,
      literature       JSONB NOT NULL DEFAULT '[]'::jsonb
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS literature JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_skeleton JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS cp_model JSONB NOT NULL DEFAULT '{}'::jsonb;
    -- M4b: kopie van de patronen van vóór de migratie naar vaste sessies.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS patterns_legacy JSONB;
    -- WB2a: workoutniveau per energiesysteem uit de uitvoering, als
    -- { log: [...], niveaus: {...}, bijgewerkt }. niveaus is afgeleid uit log.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS progression_levels JSONB NOT NULL DEFAULT '{}'::jsonb;
    -- WB5: omgeving per dag en modaliteit, { 'YYYY-MM-DD': { cycling: 'binnen' } }.
    -- Alleen binnen staat erin; niets = buiten (standaard voor harde sessies).
    ALTER TABLE users ADD COLUMN IF NOT EXISTS workout_environment JSONB NOT NULL DEFAULT '{}'::jsonb;

    CREATE TABLE IF NOT EXISTS activities (
      user_id                 BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      strava_id               BIGINT NOT NULL,
      start_date              TIMESTAMPTZ,
      type                    TEXT,
      moving_time             INTEGER,
      average_watts           REAL,
      weighted_average_watts  REAL,
      suffer_score            REAL,
      device_watts            BOOLEAN,
      power_source            TEXT,
      tss                     REAL,
      tss_source              TEXT,
      raw                     JSONB,
      mmp                     JSONB,
      streams                 JSONB,
      PRIMARY KEY (user_id, strava_id)
    );

    ALTER TABLE activities ADD COLUMN IF NOT EXISTS threshold_peaks JSONB;

    CREATE INDEX IF NOT EXISTS idx_activities_user_date ON activities (user_id, start_date);
    CREATE INDEX IF NOT EXISTS idx_activities_user_type ON activities (user_id, type);

    CREATE TABLE IF NOT EXISTS weights (
      user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date      DATE NOT NULL,
      weight_kg NUMERIC(5,1),
      source    TEXT,
      PRIMARY KEY (user_id, date)
    );

    CREATE TABLE IF NOT EXISTS sleep (
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date    DATE NOT NULL,
      hours   NUMERIC(4,2),
      quality SMALLINT,
      source  TEXT,
      PRIMARY KEY (user_id, date)
    );

    CREATE TABLE IF NOT EXISTS nutrition (
      user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date      DATE NOT NULL,
      kcal      INTEGER,
      protein_g NUMERIC(6,1),
      carbs_g   NUMERIC(6,1),
      fat_g     NUMERIC(6,1),
      raw       JSONB,
      PRIMARY KEY (user_id, date)
    );

    -- Voedingsregels (M7 stap 2). Elke regel draagt een kopie van het product
    -- (naam en waarden per 100 g of per portie), zodat oude regels blijven
    -- kloppen als het product in de catalogus later verandert. Voedingswaarden
    -- van een regel zijn product maal hoeveelheid (engine.foodEntryNutrients).
    -- De tabel nutrition blijft als historie; voor dagen met gegeten regels is
    -- het dagtotaal de som van de regels (engine.nutritionWithFoodLog).
    CREATE TABLE IF NOT EXISTS food_log (
      id             BIGSERIAL PRIMARY KEY,
      user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date           DATE NOT NULL,
      meal           TEXT NOT NULL CHECK (meal IN ('breakfast','snack','lunch','dinner','bedtime','during')),
      status         TEXT NOT NULL CHECK (status IN ('gegeten','gepland')),
      source         TEXT NOT NULL CHECK (source IN ('peakform','kookboek')),
      external_id    TEXT,
      product_key    TEXT NOT NULL,
      product_name   TEXT NOT NULL,
      product_brand  TEXT,
      basis          TEXT NOT NULL CHECK (basis IN ('100g','portie')),
      kcal           NUMERIC(7,1) NOT NULL CHECK (kcal >= 0),
      protein_g      NUMERIC(7,2) NOT NULL CHECK (protein_g >= 0),
      carbs_g        NUMERIC(7,2) NOT NULL CHECK (carbs_g >= 0),
      fat_g          NUMERIC(7,2) NOT NULL CHECK (fat_g >= 0),
      portion_g      NUMERIC(7,1) CHECK (portion_g > 0),
      portion_label  TEXT,
      quantity       NUMERIC(7,2) NOT NULL CHECK (quantity > 0),
      unit           TEXT NOT NULL CHECK (unit IN ('g','portie')),
      created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (basis = '100g' OR unit = 'portie'),
      CHECK (unit = 'g' OR basis = 'portie' OR portion_g IS NOT NULL)
    );

    CREATE INDEX IF NOT EXISTS idx_food_log_user_date ON food_log (user_id, date);
    CREATE INDEX IF NOT EXISTS idx_food_log_user_product ON food_log (user_id, product_key, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_food_log_external
      ON food_log (user_id, source, external_id) WHERE external_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS hevy_workouts (
      user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      hevy_id    TEXT NOT NULL,
      start_date TIMESTAMPTZ,
      raw        JSONB,
      PRIMARY KEY (user_id, hevy_id)
    );

    CREATE INDEX IF NOT EXISTS idx_hevy_user_date ON hevy_workouts (user_id, start_date);

    CREATE TABLE IF NOT EXISTS exercise_templates (
      user_id                 BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      template_id             TEXT NOT NULL,
      title                   TEXT,
      primary_muscle_group    TEXT,
      secondary_muscle_groups JSONB,
      type                    TEXT,
      is_custom               BOOLEAN,
      raw                     JSONB,
      fetched_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, template_id)
    );

    CREATE TABLE IF NOT EXISTS activity_streams (
      user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      strava_id  TEXT NOT NULL,
      cached_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      raw        JSONB NOT NULL,
      PRIMARY KEY (user_id, strava_id)
    );

    CREATE INDEX IF NOT EXISTS idx_streams_user_cached ON activity_streams (user_id, cached_at);

    CREATE TABLE IF NOT EXISTS training_prescriptions (
      id                  BIGSERIAL PRIMARY KEY,
      user_id             BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      prescribed_date     DATE NOT NULL,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
      plan_run_id         TEXT NOT NULL,
      session_type        TEXT,
      target_duration_min INTEGER,
      target_tss          REAL,
      target_if           REAL,
      blocks              JSONB,
      mesocycle           JSONB,
      distribution_model  TEXT,
      planner_params      JSONB,
      rationale           TEXT,
      status              TEXT NOT NULL DEFAULT 'active',
      superseded_by       BIGINT
    );
    ALTER TABLE training_prescriptions
      ADD COLUMN IF NOT EXISTS modality TEXT NOT NULL DEFAULT 'cycling';

    CREATE INDEX IF NOT EXISTS idx_presc_user_date   ON training_prescriptions (user_id, prescribed_date);
    CREATE INDEX IF NOT EXISTS idx_presc_user_status ON training_prescriptions (user_id, status);

    -- Eenmalige dedupe van historische dubbele actieve voorschriften.
    -- Idempotent: no-op zodra er per (user, datum, modaliteit) nog maar een actief
    -- voorschrift is. Houdt het nieuwste, superseded de rest. superseded_by blijft
    -- NULL voor deze historische rijen, want de opvolger is niet betrouwbaar te
    -- reconstrueren; alleen nieuwe runs vullen superseded_by wel.
    WITH ranked AS (
      SELECT id, row_number() OVER (
               PARTITION BY user_id, prescribed_date, modality
               ORDER BY created_at DESC, id DESC
             ) AS rn
      FROM training_prescriptions
      WHERE status = 'active'
    )
    UPDATE training_prescriptions t
    SET status = 'superseded'
    FROM ranked r
    WHERE t.id = r.id AND r.rn > 1;

    CREATE UNIQUE INDEX IF NOT EXISTS uniq_presc_active
      ON training_prescriptions (user_id, prescribed_date, modality)
      WHERE status = 'active';

    CREATE TABLE IF NOT EXISTS session_outcomes (
      id                  BIGSERIAL PRIMARY KEY,
      user_id             BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      prescription_id     BIGINT,
      strava_id           BIGINT,
      outcome_date        DATE NOT NULL,
      match_type          TEXT NOT NULL,
      match_confidence    REAL,
      actual_duration_min INTEGER,
      actual_tss          REAL,
      actual_if           REAL,
      actual_avg_power    REAL,
      deltas              JSONB,
      execution_quality   REAL,
      pre_session_state   JSONB,
      response_markers    JSONB,
      reconciled_at       TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_outcome_presc ON session_outcomes (user_id, prescription_id) WHERE prescription_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_outcome_act   ON session_outcomes (user_id, strava_id)       WHERE strava_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS athlete_model_params (
      user_id     BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      params      JSONB NOT NULL DEFAULT '{}'::jsonb,
      sample_size INTEGER NOT NULL DEFAULT 0,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );

${GOALS_SQL}
${AI_USAGE_SQL}
    CREATE TABLE IF NOT EXISTS availability_slots (
      id          BIGSERIAL PRIMARY KEY,
      user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slot_date   DATE NOT NULL,
      minutes     INTEGER NOT NULL,
      modalities  TEXT[] NOT NULL,
      time_of_day TEXT,
      source      TEXT NOT NULL DEFAULT 'concrete'
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_avail_slot
      ON availability_slots (user_id, slot_date, time_of_day);

    CREATE TABLE IF NOT EXISTS plan_mesocycles (
      id             BIGSERIAL PRIMARY KEY,
      user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      macrocycle_id  TEXT NOT NULL,
      week_start     DATE NOT NULL,
      phase          TEXT NOT NULL,
      week_index     INTEGER NOT NULL,
      is_deload      BOOLEAN NOT NULL DEFAULT false,
      endurance_tss_target REAL,
      strength_sessions    SMALLINT,
      running_minutes_cap  INTEGER,
      distribution_model   TEXT,
      dominant_modality    TEXT,
      created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_meso_week
      ON plan_mesocycles (user_id, macrocycle_id, week_start);

    CREATE TABLE IF NOT EXISTS reviews (
      id           BIGSERIAL PRIMARY KEY,
      user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      review_type  TEXT NOT NULL,
      period_start DATE,
      period_end   DATE,
      goal_id      BIGINT REFERENCES goals(id) ON DELETE SET NULL,
      adherence_pct REAL,
      perceived_load SMALLINT,
      life_stress    SMALLINT,
      sleep_quality  SMALLINT,
      motivation     SMALLINT,
      notes        TEXT,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS waitlist (
      id           SERIAL PRIMARY KEY,
      email        TEXT NOT NULL UNIQUE,
      sport        TEXT,
      note         TEXT,
      source       TEXT,
      ip_hash      TEXT,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS projections (
      id           BIGSERIAL PRIMARY KEY,
      user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_run_id  TEXT NOT NULL,
      goal_id      BIGINT REFERENCES goals(id) ON DELETE CASCADE,
      horizon_date DATE NOT NULL,
      metric       TEXT NOT NULL,
      point_value  REAL,
      lower_bound  REAL,
      upper_bound  REAL,
      reliability  TEXT NOT NULL,
      computed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_proj_user_run ON projections (user_id, plan_run_id);

    -- Coachgesprek (M6b). Een bericht van de atleet of de coach, optioneel met
    -- een activiteit als onderwerp. proposal is het door de server gevalideerde
    -- schemavoorstel (coachChat.validateProposal) met status open, toegepast of
    -- afgewezen; toepassen zelf is M6c.
    CREATE TABLE IF NOT EXISTS coach_messages (
      id             BIGSERIAL PRIMARY KEY,
      user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role           TEXT NOT NULL CHECK (role IN ('user','assistant')),
      content        TEXT NOT NULL,
      activity_id    BIGINT,
      activity_label TEXT,
      proposal       JSONB,
      created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_coach_messages_user ON coach_messages (user_id, created_at);
    -- "Reageer op coach": tekst die de atleet op een pagina selecteerde, als
    -- { text, source }. Losse context bij het bericht, geen berekende waarde.
    ALTER TABLE coach_messages ADD COLUMN IF NOT EXISTS quote JSONB;
    -- Tool-rondes van een coachantwoord (tool_use + tool_result, zonder
    -- thinking), zodat een volgende beurt ziet waar de getallen vandaan kwamen.
    ALTER TABLE coach_messages ADD COLUMN IF NOT EXISTS tool_trace JSONB;
${COACH_CONVERSATIONS_SQL}
${COACH_MEMORY_SQL}
${COACH_MEMORY_CATEGORY_SQL}
${FOOD_LOG_MEAL_SQL}
${COACH_DATA_SQL}
${SOURCE_EVENTS_SQL}
${SOURCE_EVENTS_MIGRATE_SQL}
${GARMIN_SQL}
${USER_INTEGRATIONS_SQL}
${GOAL_PLANS_SQL}
${CALENDAR_FEEDS_SQL}
${ACCOUNT_RECOVERY_SQL}
  `);
}

const ALLOWED_USER_FIELDS = new Set([
  'goals', 'patterns', 'settings', 'week_plan',
  'ai_insights', 'week_availability', 'calibration', 'literature', 'plan_skeleton',
  'cp_model', 'progression_levels', 'workout_environment',
]);

async function getUser(username) {
  const { rows } = await query('SELECT * FROM users WHERE username = $1', [username]);
  return rows[0] || null;
}

async function saveUserFields(userId, fields) {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  for (const key of keys) {
    if (!ALLOWED_USER_FIELDS.has(key)) {
      throw new Error(`saveUserFields: onbekende kolom '${key}'`);
    }
  }
  const setClauses = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');
  const values = keys.map(key => JSON.stringify(fields[key]));
  values.push(userId);
  await query(`UPDATE users SET ${setClauses} WHERE id = $${keys.length + 1}`, values);
  _resetUserCache();
}

// M4b: zet users.patterns (PPL-vinkjes en het oude patronenformulier) om naar
// vaste sessies. normalize is planner.normalizeFixedSessions (pure functie, hier
// meegegeven zodat db.js planner niet importeert). Idempotent: alleen rijen
// waarvan de genormaliseerde vorm verschilt worden geschreven, en de originele
// lijst gaat eenmalig naar patterns_legacy zodat niets onomkeerbaar verdwijnt.
async function migrateFixedSessions(normalize) {
  const { rows } = await query('SELECT id, patterns, patterns_legacy FROM users');
  let migrated = 0;
  for (const r of rows) {
    const before = Array.isArray(r.patterns) ? r.patterns : [];
    const after = normalize(before);
    // JSONB slaat sleutels in eigen volgorde op: vergelijk sleutelvolgorde-onafhankelijk.
    const canon = list => JSON.stringify(list.map(o => (o && typeof o === 'object')
      ? Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])) : o));
    if (canon(before) === canon(after)) continue;
    await query(
      'UPDATE users SET patterns = $1, patterns_legacy = COALESCE(patterns_legacy, $2) WHERE id = $3',
      [JSON.stringify(after), JSON.stringify(before), r.id]
    );
    migrated++;
  }
  if (migrated) _resetUserCache();
  return migrated;
}

async function getActivities(userId) {
  const { rows } = await query(
    'SELECT * FROM activities WHERE user_id = $1 ORDER BY start_date ASC',
    [userId]
  );
  return rows.map(row => {
    const base = { ...(row.raw || {}), id: Number(row.strava_id) };
    if (row.tss !== null) base.tss = row.tss;
    if (row.tss_source !== null) base.tss_source = row.tss_source;
    if (row.mmp !== null) base.mmp = row.mmp;
    if (row.threshold_peaks != null) base.thresholdPeaks = row.threshold_peaks;
    if (row.streams !== null) base.streams = row.streams;
    return base;
  });
}

async function getLatestActivityStartDate(userId) {
  const { rows } = await query(
    'SELECT start_date FROM activities WHERE user_id = $1 ORDER BY start_date DESC LIMIT 1',
    [userId]
  );
  return rows.length ? rows[0].start_date : null;
}

// Zelfde vorm als getActivities maar zonder de streams-kolom. streams bevat de
// per-seconde reeksen en is veruit de grootste kolom; analytics-endpoints
// (trends, power-profile, mmp-curve, charts/data) gebruiken die nooit. Door de
// kolom niet te selecteren vervalt het transporteren en deserialiseren van de
// zware JSONB per request. Nooit gebruiken voor activity-detail; dat heeft
// streams wel nodig.
async function getActivitiesLite(userId) {
  const { rows } = await query(
    `SELECT user_id, strava_id, start_date, type, moving_time,
            average_watts, weighted_average_watts, suffer_score,
            device_watts, power_source, tss, tss_source, raw, mmp, threshold_peaks
       FROM activities WHERE user_id = $1 ORDER BY start_date ASC`,
    [userId]
  );
  return rows.map(row => {
    const base = { ...(row.raw || {}), id: Number(row.strava_id) };
    if (row.tss !== null) base.tss = row.tss;
    if (row.tss_source !== null) base.tss_source = row.tss_source;
    if (row.mmp !== null) base.mmp = row.mmp;
    if (row.threshold_peaks != null) base.thresholdPeaks = row.threshold_peaks;
    return base;
  });
}

async function upsertActivity(userId, activity) {
  await query(
    `INSERT INTO activities (
      user_id, strava_id, start_date, type, moving_time,
      average_watts, weighted_average_watts, suffer_score,
      device_watts, power_source, tss, tss_source, raw, mmp, streams
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
    ON CONFLICT (user_id, strava_id) DO UPDATE SET
      start_date             = EXCLUDED.start_date,
      type                   = EXCLUDED.type,
      moving_time            = EXCLUDED.moving_time,
      average_watts          = EXCLUDED.average_watts,
      weighted_average_watts = EXCLUDED.weighted_average_watts,
      suffer_score           = EXCLUDED.suffer_score,
      device_watts           = EXCLUDED.device_watts,
      power_source           = EXCLUDED.power_source,
      tss                    = EXCLUDED.tss,
      tss_source             = EXCLUDED.tss_source,
      raw                    = EXCLUDED.raw,
      mmp                    = EXCLUDED.mmp,
      streams                = EXCLUDED.streams`,
    [
      userId,
      activity.id,
      activity.start_date,
      activity.type,
      activity.moving_time,
      activity.average_watts,
      activity.weighted_average_watts,
      activity.suffer_score,
      activity.device_watts,
      activity.power_source,
      activity.tss,
      activity.tss_source,
      JSON.stringify(activity),
      activity.mmp != null ? JSON.stringify(activity.mmp) : null,
      activity.streams != null ? JSON.stringify(activity.streams) : null,
    ]
  );
}

async function getWeights(userId) {
  const { rows } = await query(
    'SELECT date, weight_kg, source FROM weights WHERE user_id = $1 ORDER BY date ASC',
    [userId]
  );
  return rows.map(row => ({
    date: row.date,
    weight_kg: Number(row.weight_kg),
    source: row.source,
  }));
}

async function upsertWeight(userId, date, kg, source = 'manual') {
  await query(
    `INSERT INTO weights (user_id, date, weight_kg, source)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, date) DO UPDATE SET
       weight_kg = EXCLUDED.weight_kg,
       source    = EXCLUDED.source`,
    [userId, date, kg, source]
  );
}

async function deleteWeight(userId, date) {
  await query('DELETE FROM weights WHERE user_id=$1 AND date=$2', [userId, date]);
}

// Gewicht van één dag, of null (M6j: oude waarde op de bon).
async function getWeightOn(userId, date) {
  const { rows } = await query('SELECT weight_kg, source FROM weights WHERE user_id = $1 AND date = $2', [userId, date]);
  return rows[0] && rows[0].weight_kg !== null ? { kg: Number(rows[0].weight_kg), source: rows[0].source || null } : null;
}

// Slaap van één nacht (datum = ochtend), of null.
async function getSleepOn(userId, date) {
  const { rows } = await query('SELECT hours, quality, source FROM sleep WHERE user_id = $1 AND date = $2', [userId, date]);
  if (!rows[0] || rows[0].hours === null) return null;
  return { hours: Number(rows[0].hours), quality: rows[0].quality !== null ? Number(rows[0].quality) : null, source: rows[0].source || null };
}

async function deleteSleep(userId, date) {
  await query('DELETE FROM sleep WHERE user_id = $1 AND date = $2', [userId, date]);
}

let _defaultUser = null;
// MU2: userrijen per id, zelfde levensduur als _defaultUser (elke schrijfactie
// op users via deze module wist beide).
const _usersById = new Map();
function _resetUserCache() { _defaultUser = null; _usersById.clear(); }

// De userrij van één gebruiker (SELECT *). Routes gebruiken deze met
// req.userId; getDefaultUser is alleen nog voor de eigenaar (bypass-IP,
// webhook en integraties met sleutels uit env, admin).
async function getUserById(id) {
  if (id === null || id === undefined || id === '') throw new Error('getUserById: geen user-id');
  const key = String(id);
  const hit = _usersById.get(key);
  if (hit) return hit;
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [id]);
  if (!rows[0]) throw new Error('getUserById: user ' + key + ' bestaat niet');
  _usersById.set(key, rows[0]);
  return rows[0];
}

async function getDefaultUser() {
  if (_defaultUser) return _defaultUser;
  const username = process.env.AUTH_USERNAME;
  if (username) {
    const { rows } = await query('SELECT * FROM users WHERE username = $1', [username]);
    if (rows[0]) { _defaultUser = rows[0]; return _defaultUser; }
  }
  const { rows } = await query('SELECT * FROM users ORDER BY id ASC LIMIT 1');
  if (!rows[0]) throw new Error('getDefaultUser: geen user in database');
  _defaultUser = rows[0];
  return _defaultUser;
}

async function getSleep(userId) {
  const { rows } = await query(
    'SELECT date, hours, quality, score, source FROM sleep WHERE user_id = $1',
    [userId]
  );
  const result = {};
  for (const row of rows) {
    const key = row.date.toISOString().split('T')[0];
    result[key] = {
      hours: Number(row.hours),
      quality: row.quality !== null ? Number(row.quality) : null,
      score: row.score != null ? Number(row.score) : null,
      source: row.source,
    };
  }
  return result;
}

// Dagtotalen per datum zoals de engine ze leest: historie uit nutrition,
// overschreven door de som van gegeten voedingsregels waar die bestaan.
async function getNutrition(userId) {
  const [history, eaten] = await Promise.all([
    getNutritionHistory(userId),
    getFoodLogEntries(userId, { status: 'gegeten' }),
  ]);
  return require('./engine').nutritionWithFoodLog(history, eaten);
}

async function getNutritionHistory(userId) {
  const { rows } = await query(
    'SELECT date, kcal, protein_g, carbs_g, fat_g, raw FROM nutrition WHERE user_id = $1',
    [userId]
  );
  const result = {};
  for (const row of rows) {
    const key = row.date.toISOString().split('T')[0];
    result[key] = row.raw || {
      kcal: row.kcal !== null ? Number(row.kcal) : null,
      protein: row.protein_g !== null ? Number(row.protein_g) : null,
      carbs: row.carbs_g !== null ? Number(row.carbs_g) : null,
      fat: row.fat_g !== null ? Number(row.fat_g) : null,
    };
  }
  return result;
}

async function getHevyWorkouts(userId) {
  const { rows } = await query(
    'SELECT raw FROM hevy_workouts WHERE user_id = $1 ORDER BY start_date ASC',
    [userId]
  );
  return rows.map(row => row.raw);
}

async function getActivityStream(userId, stravaId) {
  const { rows } = await query(
    'SELECT raw FROM activity_streams WHERE user_id = $1 AND strava_id = $2',
    [userId, String(stravaId)]
  );
  return rows[0] ? rows[0].raw : null;
}

async function upsertActivityStream(userId, stravaId, obj) {
  await query(
    `INSERT INTO activity_streams (user_id, strava_id, cached_at, raw)
     VALUES ($1, $2, now(), $3)
     ON CONFLICT (user_id, strava_id) DO UPDATE SET
       cached_at = now(),
       raw       = EXCLUDED.raw`,
    [userId, String(stravaId), JSON.stringify(obj)]
  );
  await query(
    `DELETE FROM activity_streams
     WHERE user_id = $1
       AND strava_id NOT IN (
         SELECT strava_id FROM activity_streams
         WHERE user_id = $1
         ORDER BY cached_at DESC
         LIMIT 200
       )`,
    [userId]
  );
}

async function upsertHevyWorkout(userId, workout) {
  await query(
    `INSERT INTO hevy_workouts (user_id, hevy_id, start_date, raw)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, hevy_id) DO UPDATE SET
       start_date = EXCLUDED.start_date,
       raw        = EXCLUDED.raw`,
    [userId, workout.id, workout.start_time || null, JSON.stringify(workout)]
  );
}

async function getWeightMap(userId) {
  const { rows } = await query(
    'SELECT date, weight_kg FROM weights WHERE user_id = $1',
    [userId]
  );
  const result = {};
  for (const row of rows) {
    const key = row.date.toISOString().split('T')[0];
    result[key] = Number(row.weight_kg);
  }
  return result;
}

async function upsertNutrition(userId, date, obj) {
  const kcal      = obj.kcal      != null ? parseInt(obj.kcal)      || null : null;
  const protein_g = obj.protein   != null ? parseFloat(obj.protein) || null : null;
  const carbs_g   = obj.carbs     != null ? parseFloat(obj.carbs)   || null : null;
  const fat_g     = obj.fat       != null ? parseFloat(obj.fat)     || null : null;
  await query(
    `INSERT INTO nutrition (user_id, date, kcal, protein_g, carbs_g, fat_g, raw)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, date) DO UPDATE SET
       kcal      = EXCLUDED.kcal,
       protein_g = EXCLUDED.protein_g,
       carbs_g   = EXCLUDED.carbs_g,
       fat_g     = EXCLUDED.fat_g,
       raw       = EXCLUDED.raw`,
    [userId, date, kcal, protein_g, carbs_g, fat_g, JSON.stringify(obj)]
  );
}

async function deleteNutrition(userId, date) {
  await query('DELETE FROM nutrition WHERE user_id=$1 AND date=$2', [userId, date]);
}

// ── Voedingsregels ──────────────────────────────────────────────────────────
const FOOD_LOG_COLS = `id, date::text AS date, meal, status, source, external_id, product_key,
  product_name, product_brand, basis, kcal, protein_g, carbs_g, fat_g, portion_g,
  portion_label, quantity, unit, created_at, updated_at`;

function _n(v) { return v === null || v === undefined ? null : Number(v); }

function mapFoodLogRow(r) {
  return {
    id: Number(r.id),
    date: r.date,
    meal: r.meal,
    status: r.status,
    source: r.source,
    externalId: r.external_id,
    product: {
      key: r.product_key,
      name: r.product_name,
      brand: r.product_brand,
      basis: r.basis,
      kcal: _n(r.kcal),
      protein: _n(r.protein_g),
      carbs: _n(r.carbs_g),
      fat: _n(r.fat_g),
      portionG: _n(r.portion_g),
      portionLabel: r.portion_label,
    },
    quantity: _n(r.quantity),
    unit: r.unit,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// opts: { date, status }. Zonder date alle regels van de gebruiker.
async function getFoodLogEntries(userId, opts = {}) {
  const where = ['user_id = $1'];
  const params = [userId];
  if (opts.date)   { params.push(opts.date);   where.push(`date = $${params.length}`); }
  if (opts.status) { params.push(opts.status); where.push(`status = $${params.length}`); }
  const { rows } = await query(
    `SELECT ${FOOD_LOG_COLS} FROM food_log WHERE ${where.join(' AND ')}
     ORDER BY date, created_at, id`,
    params
  );
  return rows.map(mapFoodLogRow);
}

async function getFoodLogEntry(userId, id) {
  const { rows } = await query(
    `SELECT ${FOOD_LOG_COLS} FROM food_log WHERE user_id = $1 AND id = $2`,
    [userId, id]
  );
  return rows[0] ? mapFoodLogRow(rows[0]) : null;
}

// entry zoals foodLog.validateNewEntry hem teruggeeft.
async function insertFoodLogEntry(userId, entry) {
  const p = entry.product;
  const { rows } = await query(
    `INSERT INTO food_log (user_id, date, meal, status, source, external_id, product_key,
       product_name, product_brand, basis, kcal, protein_g, carbs_g, fat_g, portion_g,
       portion_label, quantity, unit)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     RETURNING ${FOOD_LOG_COLS}`,
    [userId, entry.date, entry.meal, entry.status, entry.source, entry.externalId || null, p.key,
     p.name, p.brand, p.basis, p.kcal, p.protein, p.carbs, p.fat, p.portionG,
     p.portionLabel, entry.quantity, entry.unit]
  );
  return mapFoodLogRow(rows[0]);
}

// Alleen hoeveelheid en status, en alleen voor eigen (peakform-)regels:
// kookboekregels zijn read-only in PeakForm.
async function updateFoodLogEntry(userId, id, patch) {
  const { rows } = await query(
    `UPDATE food_log SET
       quantity   = COALESCE($3, quantity),
       status     = COALESCE($4, status),
       updated_at = now()
     WHERE user_id = $1 AND id = $2 AND source = 'peakform'
     RETURNING ${FOOD_LOG_COLS}`,
    [userId, id, patch.quantity ?? null, patch.status ?? null]
  );
  return rows[0] ? mapFoodLogRow(rows[0]) : null;
}

async function deleteFoodLogEntry(userId, id) {
  const { rowCount } = await query(
    `DELETE FROM food_log WHERE user_id = $1 AND id = $2 AND source = 'peakform'`,
    [userId, id]
  );
  return rowCount > 0;
}

// Kookboekkoppeling (K2): brengt de kopie van de kookboekmaaltijden in
// van..tot gelijk met wat het kookboek nu zegt. plan = kookboek.planSync.
// Schrijft alleen bij verschil, zodat de geheugencache (dataCache) niet bij
// elke paginalading ongeldig wordt.
async function applyKookboekSync(userId, van, tot, desired, plan) {
  const { rows } = await query(
    `SELECT ${FOOD_LOG_COLS} FROM food_log
      WHERE user_id = $1 AND source = 'kookboek' AND date BETWEEN $2 AND $3`,
    [userId, van, tot]
  );
  // Eigen regels met een kookboekproduct: een dagproduct dat je zelf logde, telt niet dubbel.
  const own = await query(
    `SELECT date::text AS date, product_key FROM food_log
      WHERE user_id = $1 AND source = 'peakform' AND product_key LIKE 'kookboek:%' AND date BETWEEN $2 AND $3`,
    [userId, van, tot]
  );
  const manual = own.rows.map(r => ({ date: r.date, productKey: r.product_key }));
  const { insert, update, remove } = plan(rows.map(mapFoodLogRow), desired, manual);
  const changes = { inserted: insert.length, updated: update.length, removed: remove.length };
  if (!insert.length && !update.length && !remove.length) return changes;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const id of remove) {
      await client.query(`DELETE FROM food_log WHERE user_id = $1 AND source = 'kookboek' AND id = $2`, [userId, id]);
    }
    for (const { id, entry: e } of update) {
      const p = e.product;
      await client.query(
        `UPDATE food_log SET date = $3, meal = $4, status = $5, product_key = $6, product_name = $7,
           product_brand = $8, kcal = $9, protein_g = $10, carbs_g = $11, fat_g = $12,
           quantity = $13, updated_at = now()
         WHERE user_id = $1 AND id = $2 AND source = 'kookboek'`,
        [userId, id, e.date, e.meal, e.status, p.key, p.name, p.brand, p.kcal, p.protein, p.carbs, p.fat, e.quantity]
      );
    }
    for (const e of insert) {
      const p = e.product;
      await client.query(
        `INSERT INTO food_log (user_id, date, meal, status, source, external_id, product_key,
           product_name, product_brand, basis, kcal, protein_g, carbs_g, fat_g, portion_g,
           portion_label, quantity, unit)
         VALUES ($1,$2,$3,$4,'kookboek',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [userId, e.date, e.meal, e.status, e.externalId, p.key, p.name, p.brand, p.basis,
         p.kcal, p.protein, p.carbs, p.fat, p.portionG, p.portionLabel, e.quantity, e.unit]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return changes;
}

// Recent gebruikte producten (eigen invoer), meest recent eerst, met de laatst
// gebruikte hoeveelheid en eenheid als voorstel.
async function getRecentFoods(userId, limit = 20) {
  const { rows } = await query(
    `SELECT * FROM (
       SELECT DISTINCT ON (product_key) ${FOOD_LOG_COLS}
       FROM food_log
       WHERE user_id = $1 AND source = 'peakform'
       ORDER BY product_key, created_at DESC, id DESC
     ) t
     ORDER BY created_at DESC, id DESC
     LIMIT $2`,
    [userId, limit]
  );
  return rows.map(r => {
    const e = mapFoodLogRow(r);
    return { product: e.product, lastQuantity: e.quantity, lastUnit: e.unit, lastMeal: e.meal, lastUsedAt: e.createdAt };
  });
}

// Zoeken in eigen producten (alle eerder gelogde peakform- en kookboekregels),
// op naam of merk, meest recent gebruikt eerst. De catalogus zelf woont in het
// kookboek; tot die koppeling er is, zijn dit de producten die PeakForm kent.
async function searchFoods(userId, q, limit = 20) {
  const term = '%' + String(q).replace(/[\\%_]/g, m => '\\' + m) + '%';
  const { rows } = await query(
    `SELECT * FROM (
       SELECT DISTINCT ON (product_key) ${FOOD_LOG_COLS}
       FROM food_log
       WHERE user_id = $1 AND (product_name ILIKE $2 OR product_brand ILIKE $2)
       ORDER BY product_key, created_at DESC, id DESC
     ) t
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [userId, term, limit]
  );
  return rows.map(r => {
    const e = mapFoodLogRow(r);
    return { product: e.product, lastQuantity: e.quantity, lastUnit: e.unit, lastMeal: e.meal, lastUsedAt: e.createdAt, source: e.source };
  });
}

async function upsertSleep(userId, date, obj) {
  const hours   = obj.hours   != null ? parseFloat(obj.hours) || null : null;
  const quality = obj.quality != null ? parseInt(obj.quality) || null : null;
  const source  = obj.source || 'manual';
  await query(
    `INSERT INTO sleep (user_id, date, hours, quality, source)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, date) DO UPDATE SET
       hours   = EXCLUDED.hours,
       quality = EXCLUDED.quality,
       source  = EXCLUDED.source`,
    [userId, date, hours, quality, source]
  );
}

// ── Garmin Personal API (B4) ─────────────────────────────────────────────────
// Schrijft alleen wat nieuw of anders is: een ongewijzigde ophaling raakt
// sleep en weights niet en laat de geheugencache (dataCache) dus heel.
// Voorrang: wat Pieter zelf invoerde (manual, coach) blijft staan. Bij zo'n
// slaaprij vult Garmin alleen de slaapscore aan; een handmatig gewicht wordt
// niet overschreven. Rijen van Garmin, de CSV-import of zonder bron mogen
// Garmin bijwerken. Bij slaap blijft de subjectieve kwaliteit altijd staan.
const OWN_INPUT_SOURCES = new Set(['manual', 'coach']);

async function applyGarminSync(userId, { start, end, sleep = [], weights = [], daily = [] }) {
  const dateKey = v => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
  const [sRows, wRows] = await Promise.all([
    query(`SELECT date, hours, quality, score, source FROM sleep WHERE user_id = $1 AND date BETWEEN $2 AND $3`, [userId, start, end]),
    query(`SELECT date, weight_kg, source FROM weights WHERE user_id = $1 AND date BETWEEN $2 AND $3`, [userId, start, end]),
  ]);
  const sleepNow = new Map(sRows.rows.map(r => [dateKey(r.date), r]));
  const weightNow = new Map(wRows.rows.map(r => [dateKey(r.date), r]));
  let sleepChanged = 0;
  let weightChanged = 0;

  for (const n of sleep) {
    const cur = sleepNow.get(n.date);
    const own = cur && OWN_INPUT_SOURCES.has(cur.source) && cur.hours !== null;
    const hours = own ? Number(cur.hours) : n.hours;
    const source = own ? cur.source : 'garmin';
    const score = n.score ?? (cur && cur.score !== null ? Number(cur.score) : null);
    if (cur && cur.hours !== null && Math.abs(Number(cur.hours) - hours) < 0.005
      && (cur.score === null ? null : Number(cur.score)) === score && cur.source === source) continue;
    await query(
      `INSERT INTO sleep (user_id, date, hours, quality, score, source)
       VALUES ($1, $2, $3, NULL, $4, $5)
       ON CONFLICT (user_id, date) DO UPDATE SET
         hours = EXCLUDED.hours, score = EXCLUDED.score, source = EXCLUDED.source`,
      [userId, n.date, hours, score, source]
    );
    sleepChanged++;
  }

  for (const n of weights) {
    const cur = weightNow.get(n.date);
    if (cur && OWN_INPUT_SOURCES.has(cur.source) && cur.weight_kg !== null) continue;
    if (cur && cur.weight_kg !== null && Math.abs(Number(cur.weight_kg) - n.kg) < 0.05 && cur.source === 'garmin') continue;
    await upsertWeight(userId, n.date, n.kg, 'garmin');
    weightChanged++;
  }

  for (const d of daily) {
    await query(
      `INSERT INTO garmin_daily (user_id, date, hrv_last_night, hrv_weekly_avg, hrv_status, resting_hr, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (user_id, date) DO UPDATE SET
         hrv_last_night = EXCLUDED.hrv_last_night, hrv_weekly_avg = EXCLUDED.hrv_weekly_avg,
         hrv_status = EXCLUDED.hrv_status, resting_hr = EXCLUDED.resting_hr, updated_at = now()`,
      [userId, d.date, d.hrvLastNight, d.hrvWeeklyAvg, d.hrvStatus, d.restingHr]
    );
  }

  return { sleep: sleepChanged, weights: weightChanged, daily: daily.length };
}

async function getGarminDaily(userId, { since = null } = {}) {
  const params = [userId];
  let where = 'user_id = $1';
  if (since) { params.push(since); where += ` AND date >= $${params.length}`; }
  const { rows } = await query(
    `SELECT date, hrv_last_night, hrv_weekly_avg, hrv_status, resting_hr FROM garmin_daily WHERE ${where} ORDER BY date`,
    params
  );
  return rows.map(r => ({
    date: r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10),
    hrvLastNight: r.hrv_last_night !== null ? Number(r.hrv_last_night) : null,
    hrvWeeklyAvg: r.hrv_weekly_avg !== null ? Number(r.hrv_weekly_avg) : null,
    hrvStatus: r.hrv_status,
    restingHr: r.resting_hr !== null ? Number(r.resting_hr) : null,
  }));
}

async function insertPrescription(userId, p) {
  const { rows } = await query(
    `INSERT INTO training_prescriptions
       (user_id, prescribed_date, plan_run_id, session_type, target_duration_min,
        target_tss, target_if, blocks, mesocycle, distribution_model, planner_params, rationale)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [userId, p.prescribed_date, p.plan_run_id, p.session_type || null,
     p.target_duration_min ?? null, p.target_tss ?? null, p.target_if ?? null,
     p.blocks != null ? JSON.stringify(p.blocks) : null,
     p.mesocycle != null ? JSON.stringify(p.mesocycle) : null,
     p.distribution_model || null,
     p.planner_params != null ? JSON.stringify(p.planner_params) : null,
     p.rationale || null]
  );
  return rows[0].id;
}

/**
 * Vervangt alle actieve voorschriften in [windowStart, windowEnd] door de nieuwe set,
 * atomisch. Volgorde is bewust: eerst superseden, dan invoegen, want uniq_presc_active
 * verbiedt twee actieve rijen per (user, datum, modaliteit).
 * Retourneert het aantal ingevoegde en gesupersedede rijen.
 */
async function replaceActivePrescriptions(userId, prescriptions, windowStart, windowEnd, common) {
  if (!pool) throw new Error('replaceActivePrescriptions: geen pool');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // FOR UPDATE voorkomt dat een gelijktijdige generate dezelfde rijen pakt.
    const { rows: oldRows } = await client.query(
      `SELECT id, prescribed_date, modality
         FROM training_prescriptions
        WHERE user_id = $1 AND status = 'active'
          AND prescribed_date BETWEEN $2 AND $3
        FOR UPDATE`,
      [userId, windowStart, windowEnd]
    );

    if (oldRows.length) {
      await client.query(
        `UPDATE training_prescriptions SET status = 'superseded'
          WHERE id = ANY($1::bigint[])`,
        [oldRows.map(r => r.id)]
      );
    }

    const newByKey = new Map();
    for (const p of prescriptions) {
      const modality = p.modality || 'cycling';
      const { rows } = await client.query(
        `INSERT INTO training_prescriptions
           (user_id, prescribed_date, plan_run_id, modality, session_type,
            target_duration_min, target_tss, target_if, blocks, mesocycle,
            distribution_model, planner_params, rationale)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id`,
        [userId, p.prescribed_date, common.plan_run_id, modality, p.session_type || null,
         p.target_duration_min ?? null, p.target_tss ?? null, p.target_if ?? null,
         p.blocks != null ? JSON.stringify(p.blocks) : null,
         p.mesocycle != null ? JSON.stringify(p.mesocycle) : null,
         p.distribution_model || null,
         common.planner_params != null ? JSON.stringify(common.planner_params) : null,
         p.rationale || null]
      );
      newByKey.set(`${p.prescribed_date}|${modality}`, rows[0].id);
    }

    // superseded_by koppelen aan de opvolger op dezelfde datum en modaliteit.
    for (const old of oldRows) {
      const d   = old.prescribed_date instanceof Date
                    ? old.prescribed_date.toISOString().split('T')[0]
                    : String(old.prescribed_date);
      const nid = newByKey.get(`${d}|${old.modality}`);
      if (nid != null) {
        await client.query(
          `UPDATE training_prescriptions SET superseded_by = $2 WHERE id = $1`,
          [old.id, nid]
        );
      }
    }

    await client.query('COMMIT');
    return { inserted: prescriptions.length, superseded: oldRows.length };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function supersedePrescription(oldId, newId) {
  await query(
    `UPDATE training_prescriptions SET status = 'superseded', superseded_by = $2 WHERE id = $1`,
    [oldId, newId]
  );
}

async function getActivePrescriptions(userId, fromDate, toDate) {
  const { rows } = await query(
    `SELECT * FROM training_prescriptions
     WHERE user_id = $1 AND status = 'active' AND prescribed_date BETWEEN $2 AND $3
     ORDER BY prescribed_date ASC`,
    [userId, fromDate, toDate]
  );
  return rows;
}

async function upsertSessionOutcome(userId, o) {
  const vals = [
    userId, o.prescription_id ?? null, o.strava_id ?? null, o.outcome_date,
    o.match_type, o.match_confidence ?? null, o.actual_duration_min ?? null,
    o.actual_tss ?? null, o.actual_if ?? null, o.actual_avg_power ?? null,
    o.deltas != null ? JSON.stringify(o.deltas) : null,
    o.execution_quality ?? null,
    o.pre_session_state != null ? JSON.stringify(o.pre_session_state) : null,
    o.response_markers != null ? JSON.stringify(o.response_markers) : null,
  ];
  const insertCols = `(user_id, prescription_id, strava_id, outcome_date, match_type,
    match_confidence, actual_duration_min, actual_tss, actual_if, actual_avg_power,
    deltas, execution_quality, pre_session_state, response_markers)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`;
  const updateBody = `
    outcome_date = EXCLUDED.outcome_date,
    match_type = EXCLUDED.match_type,
    match_confidence = EXCLUDED.match_confidence,
    actual_duration_min = EXCLUDED.actual_duration_min,
    actual_tss = EXCLUDED.actual_tss,
    actual_if = EXCLUDED.actual_if,
    actual_avg_power = EXCLUDED.actual_avg_power,
    deltas = EXCLUDED.deltas,
    execution_quality = EXCLUDED.execution_quality,
    pre_session_state = EXCLUDED.pre_session_state,
    response_markers = EXCLUDED.response_markers,
    reconciled_at = now()`;
  if (o.prescription_id != null) {
    await query(
      `INSERT INTO session_outcomes ${insertCols}
       ON CONFLICT (user_id, prescription_id) WHERE prescription_id IS NOT NULL
       DO UPDATE SET strava_id = EXCLUDED.strava_id, ${updateBody}`,
      vals
    );
  } else {
    await query(
      `INSERT INTO session_outcomes ${insertCols}
       ON CONFLICT (user_id, strava_id) WHERE strava_id IS NOT NULL
       DO UPDATE SET prescription_id = EXCLUDED.prescription_id, ${updateBody}`,
      vals
    );
  }
}

async function getLearnedParams(userId) {
  const { rows } = await query(
    `SELECT params, sample_size FROM athlete_model_params WHERE user_id = $1`,
    [userId]
  );
  return rows[0] || null;
}

async function getOutcomeHistory(userId, sessionType = null) {
  const { rows } = await query(
    `SELECT o.*, p.session_type AS presc_session_type, p.target_tss AS presc_target_tss,
            p.target_if AS presc_target_if, p.distribution_model, p.mesocycle, p.planner_params
     FROM session_outcomes o
     LEFT JOIN training_prescriptions p ON p.id = o.prescription_id
     WHERE o.user_id = $1 AND ($2::text IS NULL OR p.session_type = $2)
     ORDER BY o.outcome_date ASC`,
    [userId, sessionType]
  );
  return rows;
}

async function upsertActivityMMP(userId, stravaId, mmpEntry) {
  await query(
    'UPDATE activities SET mmp = $3 WHERE user_id = $1 AND strava_id = $2',
    [userId, stravaId, JSON.stringify(mmpEntry)]
  );
}

async function upsertActivityThresholdPeaks(userId, stravaId, peaks) {
  await query(
    'UPDATE activities SET threshold_peaks = $3 WHERE user_id = $1 AND strava_id = $2',
    [userId, stravaId, JSON.stringify(peaks)]
  );
}

async function setPrescriptionStatus(id, status) {
  await query(
    'UPDATE training_prescriptions SET status = $2 WHERE id = $1',
    [id, status]
  );
}

async function upsertExerciseTemplate(userId, tpl) {
  await query(
    `INSERT INTO exercise_templates
       (user_id, template_id, title, primary_muscle_group, secondary_muscle_groups,
        type, is_custom, raw, fetched_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (user_id, template_id) DO UPDATE SET
       title                   = EXCLUDED.title,
       primary_muscle_group    = EXCLUDED.primary_muscle_group,
       secondary_muscle_groups = EXCLUDED.secondary_muscle_groups,
       type                    = EXCLUDED.type,
       is_custom               = EXCLUDED.is_custom,
       raw                     = EXCLUDED.raw,
       fetched_at              = EXCLUDED.fetched_at`,
    [
      userId,
      tpl.id,
      tpl.title || null,
      tpl.primary_muscle_group || null,
      tpl.secondary_muscle_groups != null ? JSON.stringify(tpl.secondary_muscle_groups) : null,
      tpl.type || null,
      tpl.is_custom ?? null,
      JSON.stringify(tpl),
    ]
  );
}

async function getExerciseTemplates(userId) {
  const { rows } = await query(
    `SELECT template_id, title, primary_muscle_group, secondary_muscle_groups, is_custom, type
     FROM exercise_templates WHERE user_id = $1`,
    [userId]
  );
  const map = {};
  for (const row of rows) {
    map[row.template_id] = {
      primary:   row.primary_muscle_group,
      secondary: row.secondary_muscle_groups || [],
      title:     row.title,
      isCustom:  row.is_custom,
      type:      row.type,
    };
  }
  return map;
}

async function insertGoal(userId, g) {
  const { rows } = await query(
    `INSERT INTO goals
       (user_id, goal_type, weight, target_date, target_value, baseline_value,
        metric, status, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING id`,
    [userId, g.goal_type, g.weight ?? 2, g.target_date ?? null,
     g.target_value ?? null, g.baseline_value ?? null, g.metric ?? null,
     g.status || 'active', g.notes ?? null]
  );
  return rows[0].id;
}

async function getActiveGoals(userId) {
  const { rows } = await query(
    `SELECT * FROM goals WHERE user_id = $1 AND status = 'active'
     ORDER BY weight DESC, created_at`,
    [userId]
  );
  return rows;
}

async function setGoalStatus(goalId, status) {
  await query(
    'UPDATE goals SET status = $2 WHERE id = $1',
    [goalId, status]
  );
}

// ── C8: doelen met A/B/C-prioriteit ─────────────────────────────────────────
// Opslag in de goals-tabel: goal_type 'event', prioriteit als weight (A=3,
// B=2, C=1), target_date, name en sport. Datum als 'YYYY-MM-DD'-tekst uit SQL,
// zodat er geen tijdzoneverschuiving via JS-Date in kan sluipen.
const PRIORITY_WEIGHT = { A: 3, B: 2, C: 1 };
const WEIGHT_PRIORITY = { 3: 'A', 2: 'B', 1: 'C' };

const PROFILE_COLS = ['duration_min', 'elevation_m', 'effort_pattern', 'days', 'surface', 'preset'];
const profileArgs = e => PROFILE_COLS.map(c => (e && e[c] != null ? e[c] : null));

async function getGoalEvents(userId) {
  const { rows } = await query(
    `SELECT id, name, to_char(target_date, 'YYYY-MM-DD') AS date, weight, sport,
            duration_min, elevation_m, effort_pattern, days, surface, preset
       FROM goals
      WHERE user_id = $1 AND goal_type = 'event' AND status = 'active' AND target_date IS NOT NULL
      ORDER BY target_date, weight DESC, id`,
    [userId]
  );
  return rows.map(r => ({ id: Number(r.id), name: r.name || '', date: r.date,
    priority: WEIGHT_PRIORITY[r.weight] || 'B', sport: r.sport === 'running' ? 'running' : 'cycling',
    duration_min: r.duration_min ?? null, elevation_m: r.elevation_m ?? null,
    effort_pattern: r.effort_pattern ?? null, days: r.days ?? null,
    surface: r.surface ?? null, preset: r.preset ?? null }));
}

async function insertGoalEvent(userId, e) {
  const { rows } = await query(
    `INSERT INTO goals (user_id, goal_type, weight, target_date, name, sport, status,
                        duration_min, elevation_m, effort_pattern, days, surface, preset)
     VALUES ($1, 'event', $2, $3, $4, $5, 'active', $6, $7, $8, $9, $10, $11) RETURNING id`,
    [userId, PRIORITY_WEIGHT[e.priority], e.date, e.name || '', e.sport || 'cycling', ...profileArgs(e)]
  );
  return Number(rows[0].id);
}

// profileKeys: welke eventprofielvelden de aanroeper meestuurt. Alleen die
// worden gezet (null wist); ontbrekende blijven staan, zodat een oudere client
// die alleen naam, datum, prioriteit en sport stuurt het profiel niet wist.
async function updateGoalEvent(userId, id, e, profileKeys = PROFILE_COLS) {
  const cols = PROFILE_COLS.filter(c => profileKeys.includes(c));
  const sets = cols.map((c, i) => ', ' + c + ' = $' + (7 + i)).join('');
  const { rowCount } = await query(
    `UPDATE goals SET weight = $3, target_date = $4, name = $5, sport = $6${sets}
      WHERE id = $2 AND user_id = $1 AND goal_type = 'event' AND status = 'active'`,
    [userId, id, PRIORITY_WEIGHT[e.priority], e.date, e.name || '', e.sport || 'cycling',
     ...cols.map(c => (e && e[c] != null ? e[c] : null))]
  );
  return rowCount > 0;
}

async function deleteGoalEvent(userId, id) {
  const { rowCount } = await query(
    `DELETE FROM goals WHERE id = $2 AND user_id = $1 AND goal_type = 'event'`,
    [userId, id]
  );
  return rowCount > 0;
}

// Eenmalig: het legacy-event (users.goals.eventDate/eventName) wordt een
// A-doel. users.goals.eventsMigrated voorkomt dat een later verwijderd doel bij
// de volgende start terugkomt; eventDate zelf blijft staan als terugval.
async function migrateGoalEvents() {
  const { rows } = await query(
    `SELECT id, goals FROM users
      WHERE COALESCE((goals->>'eventsMigrated')::boolean, false) = false`
  );
  let migrated = 0;
  for (const r of rows) {
    const g = r.goals || {};
    const date = typeof g.eventDate === 'string' ? g.eventDate.slice(0, 10) : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const { rows: existing } = await query(
        `SELECT 1 FROM goals WHERE user_id = $1 AND goal_type = 'event' LIMIT 1`, [r.id]);
      if (!existing.length) {
        await insertGoalEvent(r.id, { priority: 'A', date, name: g.eventName || '', sport: 'cycling' });
        migrated++;
      }
    }
    await query(
      `UPDATE users SET goals = COALESCE(goals, '{}'::jsonb) || '{"eventsMigrated": true}'::jsonb WHERE id = $1`,
      [r.id]
    );
  }
  _resetUserCache();
  return migrated;
}

async function upsertAvailabilitySlot(userId, slot) {
  await query(
    `INSERT INTO availability_slots
       (user_id, slot_date, minutes, modalities, time_of_day, source)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (user_id, slot_date, time_of_day) DO UPDATE SET
       minutes    = EXCLUDED.minutes,
       modalities = EXCLUDED.modalities,
       source     = EXCLUDED.source`,
    [userId, slot.slot_date, slot.minutes, slot.modalities,
     slot.time_of_day ?? null, slot.source || 'concrete']
  );
}

async function getAvailabilitySlots(userId, fromDate, toDate) {
  const { rows } = await query(
    `SELECT id, user_id, slot_date::text AS slot_date, minutes, modalities, time_of_day, source
     FROM availability_slots
     WHERE user_id = $1 AND slot_date BETWEEN $2 AND $3
     ORDER BY slot_date`,
    [userId, fromDate, toDate]
  );
  return rows;
}

async function deleteAvailabilitySlot(userId, slotDate, timeOfDay) {
  await query(
    `DELETE FROM availability_slots
     WHERE user_id = $1 AND slot_date = $2 AND time_of_day IS NOT DISTINCT FROM $3`,
    [userId, slotDate, timeOfDay ?? null]
  );
}

// Per-dag replace i.p.v. per-slot-upsert: de uniq-index (user_id, slot_date,
// time_of_day) triggert ON CONFLICT niet bij NULL time_of_day (NULL is in
// Postgres nooit gelijk aan NULL), dus een upsert per slot zou dubbele rijen
// stapelen zodra time_of_day leeg is. Replace de hele dag transactioneel.
async function replaceAvailabilitySlotsForDate(userId, slotDate, slots) {
  if (!pool) throw new Error('replaceAvailabilitySlotsForDate: geen pool');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM availability_slots WHERE user_id = $1 AND slot_date = $2`,
      [userId, slotDate]
    );
    for (const slot of slots) {
      await client.query(
        `INSERT INTO availability_slots
           (user_id, slot_date, minutes, modalities, time_of_day, source)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [userId, slotDate, slot.minutes, slot.modalities,
         slot.time_of_day ?? null, slot.source || 'concrete']
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function upsertMesocycle(userId, m) {
  await query(
    `INSERT INTO plan_mesocycles
       (user_id, macrocycle_id, week_start, phase, week_index, is_deload,
        endurance_tss_target, strength_sessions, running_minutes_cap,
        distribution_model, dominant_modality)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (user_id, macrocycle_id, week_start) DO UPDATE SET
       phase                = EXCLUDED.phase,
       week_index           = EXCLUDED.week_index,
       is_deload            = EXCLUDED.is_deload,
       endurance_tss_target = EXCLUDED.endurance_tss_target,
       strength_sessions    = EXCLUDED.strength_sessions,
       running_minutes_cap  = EXCLUDED.running_minutes_cap,
       distribution_model   = EXCLUDED.distribution_model,
       dominant_modality    = EXCLUDED.dominant_modality`,
    [userId, m.macrocycle_id, m.week_start, m.phase, m.week_index,
     m.is_deload ?? false, m.endurance_tss_target ?? null,
     m.strength_sessions ?? null, m.running_minutes_cap ?? null,
     m.distribution_model ?? null, m.dominant_modality ?? null]
  );
}

async function getMesocycles(userId, macrocycleId) {
  const { rows } = await query(
    `SELECT * FROM plan_mesocycles
     WHERE user_id = $1 AND macrocycle_id = $2
     ORDER BY week_start`,
    [userId, macrocycleId]
  );
  return rows;
}

async function getMesocycleForWeek(userId, weekStart) {
  const { rows } = await query(
    `SELECT * FROM plan_mesocycles WHERE user_id = $1 AND week_start = $2`,
    [userId, weekStart]
  );
  return rows[0] || null;
}

async function insertReview(userId, r) {
  const { rows } = await query(
    `INSERT INTO reviews
       (user_id, review_type, period_start, period_end, goal_id, adherence_pct,
        perceived_load, life_stress, sleep_quality, motivation, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id`,
    [userId, r.review_type, r.period_start ?? null, r.period_end ?? null,
     r.goal_id ?? null, r.adherence_pct ?? null, r.perceived_load ?? null,
     r.life_stress ?? null, r.sleep_quality ?? null, r.motivation ?? null,
     r.notes ?? null]
  );
  return rows[0].id;
}

async function getReviews(userId, reviewType = null) {
  const { rows } = await query(
    `SELECT * FROM reviews
     WHERE user_id = $1 AND ($2::text IS NULL OR review_type = $2)
     ORDER BY created_at DESC`,
    [userId, reviewType]
  );
  return rows;
}

async function replaceProjections(userId, planRunId, rows) {
  if (!pool) throw new Error('replaceProjections: geen pool');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM projections WHERE user_id = $1 AND plan_run_id = $2`,
      [userId, planRunId]
    );
    for (const p of rows) {
      await client.query(
        `INSERT INTO projections
           (user_id, plan_run_id, goal_id, horizon_date, metric, point_value,
            lower_bound, upper_bound, reliability)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [userId, planRunId, p.goal_id ?? null, p.horizon_date, p.metric,
         p.point_value ?? null, p.lower_bound ?? null, p.upper_bound ?? null,
         p.reliability]
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function getProjections(userId, planRunId) {
  const { rows } = await query(
    `SELECT * FROM projections WHERE user_id = $1 AND plan_run_id = $2`,
    [userId, planRunId]
  );
  return rows;
}

async function addToWaitlist({ email, sport, note, source, ipHash }) {
  const { rows } = await query(
    `INSERT INTO waitlist (email, sport, note, source, ip_hash)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [email, sport ?? null, note ?? null, source ?? null, ipHash ?? null]
  );
  return { created: rows.length > 0 };
}

// ── Coachgesprek (M6b) ──────────────────────────────────────────────────────
function mapCoachMessage(r) {
  return {
    id: Number(r.id), role: r.role, content: r.content,
    conversation_id: r.conversation_id == null ? null : Number(r.conversation_id),
    activity_id: r.activity_id === null ? null : Number(r.activity_id),
    activity_label: r.activity_label || null,
    proposal: r.proposal || null,
    quote: r.quote || null,
    memory_notes: r.memory_notes ?? null,
    data_log: r.data_log ?? null,
    settings_proposal: r.settings_proposal ?? null,
    profile_question: r.profile_question ?? null,
    ...(r.tool_trace !== undefined ? { tool_trace: r.tool_trace || null } : {}),
    created_at: r.created_at,
  };
}
const COACH_MSG_COLS = 'id, role, content, conversation_id, activity_id, activity_label, proposal, quote, memory_notes, data_log, settings_proposal, profile_question, created_at';

// De laatste `limit` berichten, oudste eerst. Met conversationId alleen dat
// gesprek (M6h); zonder alle berichten van de gebruiker.
// withTrace: ook de bewaarde tool-rondes (alleen voor de modelaanroep, niet voor de frontend).
async function getCoachMessages(userId, { conversationId = null, limit = 60, withTrace = false } = {}) {
  const params = [userId, Math.min(200, Math.max(1, limit))];
  let where = 'user_id = $1';
  if (conversationId != null) { params.push(conversationId); where += ' AND conversation_id = $3'; }
  const { rows } = await query(
    `SELECT * FROM (SELECT ${COACH_MSG_COLS}${withTrace ? ', tool_trace' : ''} FROM coach_messages WHERE ${where}
       ORDER BY created_at DESC, id DESC LIMIT $2) t ORDER BY created_at ASC, id ASC`,
    params
  );
  return rows.map(mapCoachMessage);
}

// Slaat een bericht op en zet laatst actief van zijn gesprek op nu.
async function insertCoachMessage(userId, m) {
  const { rows } = await query(
    `INSERT INTO coach_messages (user_id, conversation_id, role, content, activity_id, activity_label, proposal, quote, tool_trace, data_log, settings_proposal, profile_question)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING ${COACH_MSG_COLS}`,
    [userId, m.conversation_id ?? null, m.role, m.content, m.activity_id ?? null, m.activity_label ?? null, m.proposal ? JSON.stringify(m.proposal) : null, m.quote ? JSON.stringify(m.quote) : null, m.tool_trace ? JSON.stringify(m.tool_trace) : null,
     m.data_log && m.data_log.length ? JSON.stringify(m.data_log) : null, m.settings_proposal ? JSON.stringify(m.settings_proposal) : null, m.profile_question ?? null]
  );
  if (m.conversation_id != null) {
    await query('UPDATE coach_conversations SET last_active_at = now() WHERE user_id = $1 AND id = $2', [userId, m.conversation_id]);
  }
  return mapCoachMessage(rows[0]);
}

// Profielknopen waarnaar de coach ooit vroeg (P5), over alle gesprekken.
async function getAskedProfileNodes(userId) {
  const { rows } = await query(
    'SELECT DISTINCT profile_question FROM coach_messages WHERE user_id = $1 AND profile_question IS NOT NULL', [userId]
  );
  return rows.map(r => r.profile_question);
}

function mapCoachConversation(r) {
  return {
    id: Number(r.id), title: r.title || null,
    started_at: r.started_at, last_active_at: r.last_active_at,
    ...(r.message_count !== undefined ? { message_count: Number(r.message_count) } : {}),
  };
}
const COACH_CONV_COLS = 'id, title, started_at, last_active_at';

async function createCoachConversation(userId, title) {
  const { rows } = await query(
    `INSERT INTO coach_conversations (user_id, title) VALUES ($1, $2) RETURNING ${COACH_CONV_COLS}`,
    [userId, title || null]
  );
  return mapCoachConversation(rows[0]);
}

async function getCoachConversation(userId, id) {
  const { rows } = await query(`SELECT ${COACH_CONV_COLS} FROM coach_conversations WHERE user_id = $1 AND id = $2`, [userId, id]);
  return rows[0] ? mapCoachConversation(rows[0]) : null;
}

// Gesprekken met minstens één bericht, laatst actief eerst.
async function listCoachConversations(userId, { limit = 100 } = {}) {
  const { rows } = await query(
    `SELECT c.id, c.title, c.started_at, c.last_active_at, COUNT(m.id) AS message_count
       FROM coach_conversations c JOIN coach_messages m ON m.conversation_id = c.id
      WHERE c.user_id = $1
      GROUP BY c.id, c.title, c.started_at, c.last_active_at
      ORDER BY c.last_active_at DESC, c.id DESC LIMIT $2`,
    [userId, Math.min(500, Math.max(1, limit))]
  );
  return rows.map(mapCoachConversation);
}

// Eenmalig per bericht: berichten zonder gesprek (van vóór M6h, toen het
// gesprek per week getoond werd) krijgen per gebruiker per week één gesprek.
// groupByWeek is coachChat.groupLegacyByWeek; die levert per groep de grenzen
// [from, to), titel en tijdstippen. Geeft het aantal nieuwe gesprekken.
async function migrateCoachConversations(groupByWeek) {
  if (!pool) return 0;
  const { rows } = await query(
    'SELECT id, user_id, role, content, created_at FROM coach_messages WHERE conversation_id IS NULL', []
  );
  if (!rows.length) return 0;
  let made = 0;
  for (const g of groupByWeek(rows)) {
    const { rows: c } = await query(
      'INSERT INTO coach_conversations (user_id, title, started_at, last_active_at) VALUES ($1, $2, $3, $4) RETURNING id',
      [g.user_id, g.title, g.started_at, g.last_active_at]
    );
    await query(
      `UPDATE coach_messages SET conversation_id = $1
        WHERE user_id = $2 AND conversation_id IS NULL AND created_at >= $3 AND created_at < $4`,
      [c[0].id, g.user_id, g.from, g.to]
    );
    made++;
  }
  return made;
}

async function getCoachMessage(userId, id) {
  const { rows } = await query(`SELECT ${COACH_MSG_COLS} FROM coach_messages WHERE user_id = $1 AND id = $2`, [userId, id]);
  return rows[0] ? mapCoachMessage(rows[0]) : null;
}

// Zet de status van een open voorstel; geeft null als het bericht geen open voorstel had.
async function setCoachProposalStatus(userId, id, status) {
  const { rows } = await query(
    `UPDATE coach_messages
        SET proposal = jsonb_set(proposal, '{status}', to_jsonb($3::text))
      WHERE user_id = $1 AND id = $2 AND proposal IS NOT NULL AND proposal->>'status' = 'open'
      RETURNING ${COACH_MSG_COLS}`,
    [userId, id, status]
  );
  return rows[0] ? mapCoachMessage(rows[0]) : null;
}

// Vervangt het hele voorstel (M6c: status plus toepassingsrecord), alleen als
// de huidige status nog expectedStatus is. Geeft null als iemand voor was.
async function updateCoachProposal(userId, id, expectedStatus, proposal) {
  const { rows } = await query(
    `UPDATE coach_messages SET proposal = $4::jsonb
      WHERE user_id = $1 AND id = $2 AND proposal IS NOT NULL AND proposal->>'status' = $3
      RETURNING ${COACH_MSG_COLS}`,
    [userId, id, expectedStatus, JSON.stringify(proposal)]
  );
  return rows[0] ? mapCoachMessage(rows[0]) : null;
}

// Bon van een coachbericht vervangen (M6j, Ongedaan maken).
async function updateCoachDataLog(userId, id, dataLog) {
  const { rows } = await query(
    `UPDATE coach_messages SET data_log = $3::jsonb WHERE user_id = $1 AND id = $2 RETURNING ${COACH_MSG_COLS}`,
    [userId, id, JSON.stringify(dataLog)]
  );
  return rows[0] ? mapCoachMessage(rows[0]) : null;
}

// Gegevensvoorstel vervangen, alleen als de status nog expectedStatus is.
async function updateCoachSettingsProposal(userId, id, expectedStatus, proposal) {
  const { rows } = await query(
    `UPDATE coach_messages SET settings_proposal = $4::jsonb
      WHERE user_id = $1 AND id = $2 AND settings_proposal IS NOT NULL AND settings_proposal->>'status' = $3
      RETURNING ${COACH_MSG_COLS}`,
    [userId, id, expectedStatus, JSON.stringify(proposal)]
  );
  return rows[0] ? mapCoachMessage(rows[0]) : null;
}

// ── Geheugen van de coach (M6i) ─────────────────────────────────────────────
function mapCoachMemory(r) {
  return {
    id: Number(r.id), fact: r.fact, category: r.category,
    source_conversation_id: r.source_conversation_id == null ? null : Number(r.source_conversation_id),
    added_by: r.added_by || 'coach',
    expires_at: r.expires_at ?? null,
    created_at: r.created_at, updated_at: r.updated_at,
  };
}
const COACH_MEM_COLS = "id, fact, category, source_conversation_id, added_by, to_char(expires_at, 'YYYY-MM-DD') AS expires_at, created_at, updated_at";

// Alle feiten, oudste eerst (stabiele volgorde in prompt en lijst), elk met
// zijn koppelingen ({ kind, target }; labels zet coachMemory erbij).
async function listCoachMemory(userId) {
  const { rows } = await query(`SELECT ${COACH_MEM_COLS} FROM coach_memory WHERE user_id = $1 ORDER BY created_at ASC, id ASC`, [userId]);
  const links = await listCoachMemoryLinks(userId);
  return rows.map(r => ({ ...mapCoachMemory(r), links: links.get(Number(r.id)) || [] }));
}

// ── Koppelingen en vervaldatum (M6k) ────────────────────────────────────────
const LINK_FK_COLUMN = { doel: 'target_goal_id', gesprek: 'target_conversation_id', punt: 'target_memory_id' };

// Map memory_id -> [{ kind, target }] in invoegvolgorde.
async function listCoachMemoryLinks(userId) {
  const { rows } = await query(
    `SELECT memory_id, kind, target_key, target_goal_id, target_conversation_id, target_memory_id
       FROM coach_memory_links WHERE user_id = $1 ORDER BY id ASC`, [userId]);
  const out = new Map();
  for (const r of rows) {
    const col = LINK_FK_COLUMN[r.kind];
    const target = col ? r[col] : r.target_key;
    if (target == null) continue;
    const id = Number(r.memory_id);
    if (!out.has(id)) out.set(id, []);
    out.get(id).push({ kind: r.kind, target: String(target) });
  }
  return out;
}

// Vervangt alle koppelingen van één feit door links (al getoetst door
// coachMemory.validateLinks). Geeft null als het feit niet bestaat.
async function setCoachMemoryLinks(userId, memoryId, links) {
  const { rows } = await query('SELECT id FROM coach_memory WHERE user_id = $1 AND id = $2', [userId, memoryId]);
  if (!rows.length) return null;
  await query('DELETE FROM coach_memory_links WHERE user_id = $1 AND memory_id = $2', [userId, memoryId]);
  for (const l of links) {
    const col = LINK_FK_COLUMN[l.kind];
    await query(
      `INSERT INTO coach_memory_links (user_id, memory_id, kind, target_key, target_goal_id, target_conversation_id, target_memory_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, memoryId, l.kind, col ? null : l.target,
        l.kind === 'doel' ? Number(l.target) : null,
        l.kind === 'gesprek' ? Number(l.target) : null,
        l.kind === 'punt' ? Number(l.target) : null]
    );
  }
  return (await listCoachMemoryLinks(userId)).get(Number(memoryId)) || [];
}

// Zet of wist (null) de vervaldatum. Geeft null als het feit niet bestaat.
async function setCoachMemoryExpiry(userId, id, expiresAt) {
  const { rows } = await query(
    `UPDATE coach_memory SET expires_at = $3::date, updated_at = now() WHERE user_id = $1 AND id = $2 RETURNING ${COACH_MEM_COLS}`,
    [userId, id, expiresAt]
  );
  return rows[0] ? mapCoachMemory(rows[0]) : null;
}

// addedBy: 'coach' (extractie, standaard) of 'atleet' (zelf toegevoegd, P3).
async function addCoachMemory(userId, { fact, category, conversationId = null, addedBy = 'coach' }) {
  const { rows } = await query(
    `INSERT INTO coach_memory (user_id, fact, category, source_conversation_id, added_by) VALUES ($1, $2, $3, $4, $5) RETURNING ${COACH_MEM_COLS}`,
    [userId, fact, category, conversationId, addedBy === 'atleet' ? 'atleet' : 'coach']
  );
  return mapCoachMemory(rows[0]);
}

// Geeft null als het feit niet (meer) bestaat.
async function updateCoachMemory(userId, id, { fact, category, conversationId }) {
  const { rows } = await query(
    `UPDATE coach_memory SET fact = $3, category = $4, updated_at = now()${conversationId !== undefined ? ', source_conversation_id = $5' : ''}
      WHERE user_id = $1 AND id = $2 RETURNING ${COACH_MEM_COLS}`,
    conversationId !== undefined ? [userId, id, fact, category, conversationId] : [userId, id, fact, category]
  );
  return rows[0] ? mapCoachMemory(rows[0]) : null;
}

async function deleteCoachMemory(userId, id) {
  const { rows } = await query('DELETE FROM coach_memory WHERE user_id = $1 AND id = $2 RETURNING id', [userId, id]);
  return rows.length > 0;
}

// Voert gevalideerde operaties uit (coachMemory.validateOps, ook koppelingen
// en vervaldatum) en zet de
// melding op het coachbericht. Een feit dat intussen verdween wordt overgeslagen.
async function applyCoachMemoryOps(userId, ops, { conversationId = null, messageId, notesFrom, appendNotes = false }) {
  const done = [];
  for (const o of ops) {
    let id = null;
    if (o.op === 'toevoegen') { id = (await addCoachMemory(userId, { fact: o.fact, category: o.category, conversationId })).id; done.push(o); }
    else if (o.op === 'bijwerken') { if (await updateCoachMemory(userId, o.id, { fact: o.fact, category: o.category, conversationId })) { id = o.id; done.push(o); } }
    else if (o.op === 'schrappen') { if (await deleteCoachMemory(userId, o.id)) done.push(o); }
    // M6l: koppelingen en vervaldatum uit de extractie (al getoetst);
    // ontbreken = ongewijzigd.
    if (id != null && Array.isArray(o.links)) await setCoachMemoryLinks(userId, id, o.links);
    if (id != null && o.expires_at !== undefined) await setCoachMemoryExpiry(userId, id, o.expires_at);
  }
  const notes = notesFrom(done);
  if (messageId != null) {
    // appendNotes (P4 nalopen): bestaande meldingen op het bericht blijven staan.
    const set = appendNotes ? "COALESCE(memory_notes, '[]'::jsonb) || $3::jsonb" : '$3::jsonb';
    await query(`UPDATE coach_messages SET memory_notes = ${set} WHERE user_id = $1 AND id = $2`, [userId, messageId, JSON.stringify(notes)]);
  }
  return notes;
}

async function countWaitlist() {
  const { rows } = await query('SELECT COUNT(*) FROM waitlist', []);
  return parseInt(rows[0].count, 10);
}

async function listWaitlist({ limit = 500, offset = 0 } = {}) {
  const clampedLimit = Math.min(2000, Math.max(1, limit));
  const { rows } = await query(
    `SELECT id, email, sport, note, source, created_at FROM waitlist
     ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
    [clampedLimit, offset]
  );
  return rows;
}

async function waitlistStats() {
  const { rows: totals } = await query(
    `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE created_at > now() - interval '7 days') AS last7,
            COUNT(*) FILTER (WHERE created_at > now() - interval '30 days') AS last30
     FROM waitlist`,
    []
  );
  const { rows: perSportRows } = await query(
    // Vrije tekst achter "anders:" telt als één groep; "Alle drie" is de keuze van vóór de aanvinklijst
    `SELECT CASE WHEN sport IS NULL THEN 'onbekend'
                 WHEN sport = 'Alle drie' THEN 'Fietsen, hardlopen en kracht'
                 ELSE regexp_replace(sport, '([Aa]nders): .*$', '\\1') END AS sport,
            COUNT(*) AS count
     FROM waitlist GROUP BY 1`,
    []
  );
  const perSport = {};
  for (const row of perSportRows) {
    perSport[row.sport] = parseInt(row.count, 10);
  }
  return {
    total: parseInt(totals[0].total, 10),
    last7: parseInt(totals[0].last7, 10),
    last30: parseInt(totals[0].last30, 10),
    perSport,
  };
}

async function integrationStats(userId) {
  const { rows: actRows } = await query(
    `SELECT COUNT(*) AS totaal, MAX(start_date) AS laatste_start_date
     FROM activities WHERE user_id = $1`,
    [userId]
  );
  const { rows: hevyRows } = await query(
    `SELECT COUNT(*) AS totaal, MAX(start_date) AS laatste_start_date
     FROM hevy_workouts WHERE user_id = $1`,
    [userId]
  );
  const { rows: streamRows } = await query(
    `SELECT COUNT(*) AS gecachet, MIN(cached_at) AS oudste_cached_at
     FROM activity_streams WHERE user_id = $1`,
    [userId]
  );
  return {
    activiteiten: {
      totaal: parseInt(actRows[0].totaal, 10),
      laatsteStartDate: actRows[0].laatste_start_date,
    },
    hevy: {
      totaal: parseInt(hevyRows[0].totaal, 10),
      laatsteStartDate: hevyRows[0].laatste_start_date,
    },
    streams: {
      gecachet: parseInt(streamRows[0].gecachet, 10),
      oudsteCachedAt: streamRows[0].oudste_cached_at,
    },
  };
}

// ── Synclog bronnen (B1) ─────────────────────────────────────────────────────
// Foutreden wordt ingekort; er gaan alleen foutmeldingen in, nooit tokens of
// request-headers. Regels ouder dan SOURCE_EVENTS_RETENTION_DAYS gaan weg.
async function recordSourceEvent(userId, { source, kind, ok, count = null, error = null }, now = new Date()) {
  if (!SOURCE_EVENT_SOURCES.includes(source)) throw new Error(`onbekende bron: ${source}`);
  if (!SOURCE_EVENT_KINDS.includes(kind)) throw new Error(`onbekende soort: ${kind}`);
  const n = Number.isInteger(count) && count >= 0 ? count : null;
  const reason = ok ? null : String(error || 'onbekende fout').slice(0, 300);
  const { rows } = await query(
    `INSERT INTO source_events (user_id, source, kind, occurred_at, ok, item_count, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, source, kind, occurred_at, ok, item_count, error`,
    [userId, source, kind, now.toISOString(), !!ok, n, reason]
  );
  const cutoff = new Date(now.getTime() - SOURCE_EVENTS_RETENTION_DAYS * 86400000).toISOString();
  await query(`DELETE FROM source_events WHERE user_id = $1 AND occurred_at < $2`, [userId, cutoff]);
  return rows[0];
}

async function listSourceEvents(userId, { since = null, limit = 500 } = {}) {
  const params = [userId];
  let where = 'user_id = $1';
  if (since) { params.push(since); where += ` AND occurred_at >= $${params.length}`; }
  params.push(Math.min(Math.max(1, limit | 0), 5000));
  const { rows } = await query(
    `SELECT id, source, kind, occurred_at, ok, item_count, error
     FROM source_events WHERE ${where}
     ORDER BY occurred_at DESC, id DESC LIMIT $${params.length}`,
    params
  );
  return rows;
}

// Nieuwste data per bron voor het bronnenoverzicht (B2). today = lokale datum
// (Europe/Amsterdam); voeding telt alleen gegeten regels van vandaag.
async function getSourceLatest(userId, today) {
  const one = async (sql, params = [userId]) => (await query(sql, params)).rows[0] || {};
  const [act, hevy, w, sl, fv, fl] = await Promise.all([
    one('SELECT MAX(start_date) AS v FROM activities WHERE user_id = $1'),
    one('SELECT MAX(start_date) AS v FROM hevy_workouts WHERE user_id = $1'),
    one('SELECT MAX(date) AS v FROM weights WHERE user_id = $1 AND weight_kg IS NOT NULL'),
    one('SELECT MAX(date) AS v FROM sleep WHERE user_id = $1 AND hours IS NOT NULL'),
    one(`SELECT COUNT(*) AS n FROM food_log WHERE user_id = $1 AND date = $2 AND status = 'gegeten'`, [userId, today]),
    one('SELECT MAX(created_at) AS v FROM food_log WHERE user_id = $1'),
  ]);
  return {
    strava: act.v || null,
    hevy: hevy.v || null,
    gewicht: w.v || null,
    slaap: sl.v || null,
    voedingVandaag: Number(fv.n) || 0,
    voedingLaatst: fl.v || null,
  };
}

// Goedkope vingerafdruk van alle tabellen die computeFullState en de
// AI-coachkaarten lezen (activiteiten zonder streams, Hevy, gewicht, voeding,
// voedingsregels, beschikbaarheid, geleerde parameters, oefeningen, doelen,
// slaap, streamcache). De geheugencache (dataCache.js) gebruikt dezelfde
// stempel om schrijfacties van buiten dit proces te zien.
// Postgres rekent de hash zelf: één round-trip en een paar bytes terug, in
// plaats van megabytes rijen over de lijn. Verandert er iets in de inhoud,
// dan verandert de hash. Een nieuwe invoertabel voor de engine hoort hier
// ook bij (en in INPUT_TABLES bovenaan), anders ziet de cache die wijziging niet.
const INPUT_FINGERPRINT_PARTS = [
  `SELECT string_agg(md5(concat_ws('|', strava_id, start_date, type, moving_time, average_watts,
          weighted_average_watts, suffer_score, device_watts, power_source, tss, tss_source,
          raw::text, mmp::text, threshold_peaks::text)), '' ORDER BY strava_id)
     FROM activities WHERE user_id = $1`,
  `SELECT string_agg(md5(concat_ws('|', hevy_id, start_date, raw::text)), '' ORDER BY hevy_id)
     FROM hevy_workouts WHERE user_id = $1`,
  `SELECT string_agg(t::text, '' ORDER BY t.date) FROM weights t WHERE user_id = $1`,
  `SELECT string_agg(md5(t::text), '' ORDER BY t.date) FROM nutrition t WHERE user_id = $1`,
  `SELECT string_agg(md5(t::text), '' ORDER BY t.id) FROM food_log t WHERE user_id = $1`,
  `SELECT string_agg(t::text, '' ORDER BY t.id) FROM availability_slots t WHERE user_id = $1`,
  `SELECT params::text || '|' || sample_size FROM athlete_model_params WHERE user_id = $1`,
  `SELECT string_agg(md5(concat_ws('|', template_id, title, primary_muscle_group,
          secondary_muscle_groups::text, type, is_custom, raw::text)), '' ORDER BY template_id)
     FROM exercise_templates WHERE user_id = $1`,
  `SELECT string_agg(md5(t::text), '' ORDER BY t.id) FROM goals t WHERE user_id = $1`,
  `SELECT string_agg(t::text, '' ORDER BY t.date) FROM sleep t WHERE user_id = $1`,
  // Streamcache (werkblokken vorige keer): alleen sleutel en tijdstip, de
  // reeksen zelf zijn te groot om per lading te hashen.
  `SELECT string_agg(strava_id || '@' || cached_at::text, '' ORDER BY strava_id) FROM activity_streams WHERE user_id = $1`,
];
const INPUT_FINGERPRINT_SQL = 'SELECT md5('
  + INPUT_FINGERPRINT_PARTS.map(q => `coalesce((${q}), '')`).join(" || '#' || ")
  + ') AS v';

async function getInputFingerprint(userId) {
  const { rows } = await query(INPUT_FINGERPRINT_SQL, [userId]);
  return rows[0]?.v || null;
}

// Eén sleutel in users.settings zetten of weghalen (value null) zonder de rest te
// herschrijven, zodat een gelijktijdige wijziging van een andere instelling blijft staan.
async function saveUserSetting(userId, key, value) {
  if (value == null) await query(`UPDATE users SET settings = COALESCE(settings, '{}'::jsonb) - $1::text WHERE id = $2`, [key, userId]);
  else await query(`UPDATE users SET settings = COALESCE(settings, '{}'::jsonb) || jsonb_build_object($1::text, $2::jsonb) WHERE id = $3`, [key, JSON.stringify(value), userId]);
  _resetUserCache();
}

async function getIntegrationToken(provider) {
  const { rows } = await query(`SELECT refresh_token FROM integration_tokens WHERE provider = $1`, [provider]);
  return rows[0]?.refresh_token || null;
}

async function saveIntegrationToken(provider, refreshToken) {
  if (!refreshToken) return;
  await query(
    `INSERT INTO integration_tokens (provider, refresh_token, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (provider) DO UPDATE SET refresh_token = EXCLUDED.refresh_token, updated_at = now()`,
    [provider, refreshToken]
  );
}

// ── Koppelingen per gebruiker (MU3) ──────────────────────────────────────────

async function getUserIntegration(userId, provider) {
  const { rows } = await query(
    `SELECT provider, secret_enc, meta, updated_at FROM user_integrations WHERE user_id = $1 AND provider = $2`,
    [userId, provider]
  );
  return rows[0] || null;
}

async function listUserIntegrations(userId) {
  const { rows } = await query(
    `SELECT provider, secret_enc IS NOT NULL AS has_secret, meta, updated_at FROM user_integrations WHERE user_id = $1`,
    [userId]
  );
  return rows;
}

// secretEnc undefined = bestaand geheim laten staan; meta wordt samengevoegd.
async function saveUserIntegration(userId, provider, { secretEnc, meta } = {}) {
  const keepSecret = secretEnc === undefined;
  await query(
    `INSERT INTO user_integrations (user_id, provider, secret_enc, meta, updated_at)
     VALUES ($1, $2, $3, COALESCE($4::jsonb, '{}'::jsonb), now())
     ON CONFLICT (user_id, provider) DO UPDATE SET
       secret_enc = CASE WHEN $5::boolean THEN user_integrations.secret_enc ELSE EXCLUDED.secret_enc END,
       meta = user_integrations.meta || COALESCE($4::jsonb, '{}'::jsonb),
       updated_at = now()`,
    [userId, provider, keepSecret ? null : secretEnc, meta ? JSON.stringify(meta) : null, keepSecret]
  );
}

async function deleteUserIntegration(userId, provider) {
  const { rowCount } = await query(`DELETE FROM user_integrations WHERE user_id = $1 AND provider = $2`, [userId, provider]);
  return rowCount > 0;
}

// Strava-webhook: owner_id (atleet-id) → user_id, of null.
async function findUserIdByStravaAthlete(athleteId) {
  if (athleteId === null || athleteId === undefined) return null;
  const { rows } = await query(
    `SELECT user_id FROM user_integrations WHERE provider = 'strava' AND meta->>'athleteId' = $1`,
    [String(athleteId)]
  );
  return rows[0]?.user_id ?? null;
}

async function listUserIdsWithIntegration(provider) {
  const { rows } = await query(
    `SELECT user_id FROM user_integrations WHERE provider = $1 AND secret_enc IS NOT NULL`, [provider]
  );
  return rows.map(r => r.user_id);
}

// PM2: gebruikers met een vast weekpatroon, voor de automatische plannerrun.
async function listUserIdsWithWeekPattern() {
  const { rows } = await query(`SELECT id FROM users WHERE settings ? 'weekPattern' ORDER BY id`);
  return rows.map(r => r.id);
}

// PLA3: het plan tot het doel, een rij per gebruiker (vorm: zie goalPlan.js). Een eigen
// tabel, geen kolom op users: het is groot en niet nodig bij elk verzoek.
async function getGoalPlan(userId) {
  const { rows } = await query('SELECT plan FROM goal_plans WHERE user_id = $1', [userId]);
  return rows[0] ? rows[0].plan : null;
}
async function saveGoalPlan(userId, plan) {
  await query(`INSERT INTO goal_plans (user_id, plan) VALUES ($1, $2)
    ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan, updated_at = now()`, [userId, JSON.stringify(plan)]);
}

// AGN2: agendalink per gebruiker.
async function getCalendarFeed(userId) {
  const { rows } = await query('SELECT token, created_at, fetched_at, served FROM calendar_feeds WHERE user_id = $1', [userId]);
  return rows[0] || null;
}
async function findCalendarFeedUser(token) {
  const { rows } = await query('SELECT user_id FROM calendar_feeds WHERE token = $1', [token]);
  return rows[0]?.user_id ?? null;
}
// Met replace vervangt de nieuwe link een bestaande; anders blijft die staan.
async function saveCalendarFeed(userId, token, { replace = false } = {}) {
  await query(`INSERT INTO calendar_feeds (user_id, token) VALUES ($1, $2) ON CONFLICT (user_id) DO ${replace
    ? 'UPDATE SET token = EXCLUDED.token, created_at = now(), fetched_at = NULL, served = NULL' : 'NOTHING'}`, [userId, token]);
}
async function touchCalendarFeed(token, served) {
  await query('UPDATE calendar_feeds SET fetched_at = now(), served = $2 WHERE token = $1', [token, JSON.stringify(served)]);
}
async function deleteCalendarFeed(userId) {
  await query('DELETE FROM calendar_feeds WHERE user_id = $1', [userId]);
}

// ── Agendaproef (AGN4a) ──
const caldavProef = {
  init: () => query(CALDAV_PROEF_SQL),
  // Nieuwste eerst.
  lees: async (userId, kind, max = 100) => (await query('SELECT id, key, data FROM caldav_proef WHERE user_id = $1 AND kind = $2 ORDER BY id DESC LIMIT $3', [userId, kind, max])).rows,
  vindToestel: async key => (await query("SELECT user_id, data FROM caldav_proef WHERE kind = 'toestel' AND key = $1", [key])).rows[0] || null,
  // Zonder key (het logboek) komt er altijd een rij bij.
  bewaar: (userId, kind, key, data) => query('INSERT INTO caldav_proef (user_id, kind, key, data) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, kind, key) DO UPDATE SET data = EXCLUDED.data', [userId, kind, key, JSON.stringify(data)]),
  wis: (userId, kind, key = null) => (key === null
    ? query('DELETE FROM caldav_proef WHERE user_id = $1 AND kind = $2', [userId, kind])
    : query('DELETE FROM caldav_proef WHERE user_id = $1 AND kind = $2 AND key = $3', [userId, kind, key])),
};

// Gecachete leesfuncties (LT3). Alleen tabellen die in INPUT_FINGERPRINT_PARTS
// staan, zodat ook een schrijfactie van buiten dit proces opvalt. Binnen db.js
// roepen functies de ongecachete versie aan.
const cachedReaders = {
  getActivities: cachedReader('activities', getActivities),
  getActivitiesLite: cachedReader('activitiesLite', getActivitiesLite),
  getHevyWorkouts: cachedReader('hevy', getHevyWorkouts),
  getWeightMap: cachedReader('weightMap', getWeightMap),
  getNutrition: cachedReader('nutrition', getNutrition),
  getSleep: cachedReader('sleep', getSleep),
  getExerciseTemplates: cachedReader('templates', getExerciseTemplates),
  getGoalEvents: cachedReader('goalEvents', getGoalEvents),
  getAvailabilitySlots: cachedReader('availability', getAvailabilitySlots),
};

module.exports = {
  migrateFixedSessions,
  pool, query, initSchema,
  getUser, saveUserFields, saveUserSetting,
  getActivities, getActivitiesLite, getLatestActivityStartDate, upsertActivity, upsertActivityMMP, upsertActivityThresholdPeaks,
  getWeights, upsertWeight, deleteWeight, getWeightOn, getSleepOn, deleteSleep,
  updateCoachDataLog, updateCoachSettingsProposal, COACH_DATA_SQL,
  getDefaultUser, getUserById, resetUserCache: _resetUserCache, getSleep, getNutrition, getHevyWorkouts, getWeightMap,
  upsertNutrition, deleteNutrition, upsertSleep, upsertHevyWorkout,
  getNutritionHistory, getFoodLogEntries, getFoodLogEntry, insertFoodLogEntry,
  updateFoodLogEntry, deleteFoodLogEntry, applyKookboekSync, getRecentFoods, searchFoods,
  getActivityStream, upsertActivityStream,
  insertPrescription, replaceActivePrescriptions, supersedePrescription, getActivePrescriptions,
  upsertSessionOutcome, getLearnedParams, getOutcomeHistory,
  setPrescriptionStatus,
  upsertExerciseTemplate, getExerciseTemplates,
  insertGoal, getActiveGoals, setGoalStatus,
  getGoalEvents, insertGoalEvent, updateGoalEvent, deleteGoalEvent, migrateGoalEvents,
  upsertAvailabilitySlot, getAvailabilitySlots, deleteAvailabilitySlot, replaceAvailabilitySlotsForDate,
  upsertMesocycle, getMesocycles, getMesocycleForWeek,
  insertReview, getReviews,
  replaceProjections, getProjections,
  getCoachMessages, insertCoachMessage, getCoachMessage, getAskedProfileNodes, setCoachProposalStatus, updateCoachProposal,
  createCoachConversation, getCoachConversation, listCoachConversations, migrateCoachConversations,
  listCoachMemory, addCoachMemory, updateCoachMemory, deleteCoachMemory, applyCoachMemoryOps, COACH_MEMORY_SQL, COACH_MEMORY_CATEGORY_SQL,
  listCoachMemoryLinks, setCoachMemoryLinks, setCoachMemoryExpiry,
  COACH_CONVERSATIONS_SQL, GOALS_SQL, _setPoolForTest,
  addToWaitlist, countWaitlist, listWaitlist, waitlistStats, integrationStats,
  recordSourceEvent, listSourceEvents, getSourceLatest, getInputFingerprint, getIntegrationToken, saveIntegrationToken,
  getUserIntegration, listUserIntegrations, saveUserIntegration, deleteUserIntegration,
  findUserIdByStravaAthlete, listUserIdsWithIntegration, listUserIdsWithWeekPattern, getGoalPlan, saveGoalPlan, USER_INTEGRATIONS_SQL,
  CALDAV_PROEF_SQL, caldavProef,
  ACCOUNT_RECOVERY_SQL, CALENDAR_FEEDS_SQL, getCalendarFeed, findCalendarFeedUser, saveCalendarFeed, touchCalendarFeed, deleteCalendarFeed,
  SOURCE_EVENTS_SQL, SOURCE_EVENTS_MIGRATE_SQL, SOURCE_EVENT_SOURCES, SOURCE_EVENT_KINDS, GARMIN_SQL,
  applyGarminSync, getGarminDaily,
  ...cachedReaders, dataCache, INPUT_TABLES,
};
