'use strict';
// GEGENEREERD door canonRegister.js uit docs/canon/. Niet met de hand wijzigen:
// pas het register aan en draai `npm run canon:gen`. De testsuite faalt als dit
// bestand afwijkt van het register.
//
// Exporteert elke registerparameter met een constante als eigen naam, plus
// CANON_REGELS met per regel-ID de sterkte, parameters (met band voor de
// leerlaag), toepassingsgebied, modifier en atleetmelding.

const CONSTANTEN = {
  "BASE_ACCENTS": {
    "fiets": [
      "sweetspot",
      "threshold"
    ],
    "loop": [
      "threshold"
    ]
  },
  "BUILD_MAX_WEEKS_TO_EVENT": 8,
  "CYCLING_KCAL_PER_KJ": 1,
  "DEFAULT_BUDGET_MARGIN": 1.1,
  "DEFAULT_BUDGET_WEEKS": 8,
  "DIST_BASE": {
    "polarized": {
      "low": 0.8,
      "mid": 0.05,
      "high": 0.15
    },
    "pyramidal": {
      "low": 0.75,
      "mid": 0.2,
      "high": 0.05
    },
    "sweetspot": {
      "low": 0.55,
      "mid": 0.35,
      "high": 0.1
    }
  },
  "E1RM_MAX_REPS": 10,
  "E1RM_NOISE_FRACTION": 0.042,
  "ECCENTRIC_DESCENT_M": 250,
  "ECCENTRIC_HIGH_FRACTION": 0.25,
  "EIMD_RECOVERY_HOURS": 48,
  "EXEC_COMPLETE_FRAC": 0.9,
  "EXEC_PARTIAL_FRAC": 0.5,
  "EXEC_REP_TOLERANCE": 0.03,
  "EXPECTED_RPE": {
    "herstel": 2,
    "duur": 3,
    "tempo": 5,
    "sweetspot": 6,
    "drempel": 7,
    "vo2max": 8,
    "anaeroob": 9
  },
  "FATLOSS_TRIGGER_KG": 1,
  "FIXED_HARD_MIN_IF": 0.76,
  "FIXED_HARD_MIN_IF_RUNNING": 0.83,
  "FIXED_LONG_MIN_CYCLING": 120,
  "FIXED_LONG_MIN_RUNNING": 75,
  "FIXED_ROLE_MIN_DURATION_FRAC": 0.5,
  "FIXED_ROLE_MIN_RIDES": 2,
  "FIXED_ROLE_WINDOW_DAYS": 42,
  "FUEL_BEDTIME_CASEIN_G": 40,
  "FUEL_DAY_CARB_G_PER_KG": {
    "licht": [
      3,
      5
    ],
    "matig": [
      5,
      7
    ],
    "zwaar": [
      6,
      10
    ]
  },
  "FUEL_DAY_HEAVY_MIN": 90,
  "FUEL_DAY_MODERATE_MIN": 45,
  "FUEL_DURING_BANDS": [
    {
      "maxMin": 45,
      "gPerH": [
        0,
        0
      ]
    },
    {
      "maxMin": 75,
      "gPerH": [
        0,
        30
      ],
      "alleenKwaliteit": true
    },
    {
      "maxMin": 150,
      "gPerH": [
        30,
        60
      ]
    },
    {
      "maxMin": null,
      "gPerH": [
        60,
        90
      ]
    }
  ],
  "FUEL_DURING_MOMENT_MIN": 75,
  "FUEL_DURING_START_MIN": 30,
  "FUEL_FLUID_ML_PER_H": [
    400,
    800
  ],
  "FUEL_LIGHT_MAX_MIN": 90,
  "FUEL_LONG_MIN": 150,
  "FUEL_POST_MOMENT_MAX_H": 2,
  "FUEL_POST_PROTEIN_G_PER_KG": 0.3,
  "FUEL_POST_PROTEIN_STRENGTH_G_PER_KG": 0.4,
  "FUEL_PRE_G_PER_KG_PER_H": 1,
  "FUEL_PRE_MIN_DURATION": 60,
  "FUEL_PRE_SNACK_G_PER_KG": 0.75,
  "FUEL_PRE_WINDOW_H": {
    "min": 1,
    "max": 4
  },
  "FUEL_REFUEL_G_PER_KG_PER_H": 1,
  "FUEL_REFUEL_HOURS": 4,
  "FUEL_REFUEL_WINDOW_H": 8,
  "GOAL_ACCENTS": {
    "base": [],
    "ftp": [
      "sweetspot",
      "threshold"
    ],
    "vo2max": [
      "vo2max"
    ],
    "maintenance": [
      "sweetspot"
    ],
    "fatloss": []
  },
  "GOAL_DIST_SHIFT": {
    "event": {
      "low": 0,
      "mid": 0,
      "high": 0
    },
    "base": {
      "low": 0.05,
      "mid": 0,
      "high": -0.05
    },
    "ftp": {
      "low": -0.1,
      "mid": 0.15,
      "high": -0.05
    },
    "vo2max": {
      "low": -0.05,
      "mid": -0.05,
      "high": 0.1
    },
    "fatloss": {
      "low": 0.08,
      "mid": -0.05,
      "high": -0.03
    },
    "maintenance": {
      "low": 0,
      "mid": 0,
      "high": 0
    },
    "strength": {
      "low": 0,
      "mid": 0,
      "high": 0
    },
    "hypertrophy": {
      "low": 0,
      "mid": 0,
      "high": 0
    }
  },
  "GOAL_PRIORITY_WINDOW_DAYS": 28,
  "GOAL_RAMP_MULTIPLIER": {
    "event": 1,
    "base": 1,
    "ftp": 0.9,
    "vo2max": 0.85,
    "fatloss": 0.8,
    "maintenance": 0,
    "strength": 0,
    "hypertrophy": 0
  },
  "HARD_SESSIONS_MAX_WEEK_SHARE": 0.5,
  "HIT_SESSION_TSS": 70,
  "HYPERTROPHY_REP_RANGE": [
    6,
    12
  ],
  "HYPERTROPHY_TARGET_RPE": 8.5,
  "INTENSITY_HARD_HIT_SESSIONS": 2,
  "INTENSITY_HARD_MIN_RIDES": 4,
  "INTENSITY_NORMAL_HIT_SESSIONS": 1,
  "LEGS_BEFORE_LONG_HOURS": 48,
  "LEGS_PRE_SEPARATION_HOURS": 6,
  "LEG_DEFAULT_RPE": 8,
  "LEG_EXERCISE_FACTOR": {
    "A": 1.5,
    "B": 1,
    "C": 0.6,
    "D": 0.4
  },
  "LEG_LOAD_LIMITS": {
    "light": {
      "minScore": 0,
      "z2Hours": 0,
      "freeHours": 0
    },
    "moderate": {
      "minScore": 4,
      "z2Hours": 24,
      "freeHours": 48
    },
    "heavy": {
      "minScore": 10,
      "z2Hours": 48,
      "freeHours": 72
    },
    "very_heavy": {
      "minScore": 18,
      "z2Hours": 48,
      "freeHours": 96
    }
  },
  "LEG_MUSCLE_WEIGHT": {
    "quadriceps": 1,
    "hamstrings": 1,
    "glutes": 1,
    "adductors": 0.5,
    "abductors": 0.5,
    "calves": 0.5
  },
  "LEG_RPE_COVERAGE_MIN": 0.5,
  "LEG_SESSIONS_BUILD": 2,
  "LEG_SESSIONS_RACE": 1,
  "LEVEL_CTL_BOUNDS": {
    "cycling": {
      "novice": 40,
      "intermediate": 70,
      "advanced": 100
    },
    "running": {
      "novice": 20,
      "intermediate": 40,
      "advanced": 60
    }
  },
  "LEVEL_MIN_HISTORY_DAYS": 84,
  "LIGHT_LOAD_REP_RANGE": [
    12,
    30
  ],
  "LIGHT_LOAD_RPE": 9,
  "LOAD_STEP_KG": {
    "light": 1,
    "heavy": 2.5,
    "heavyFromKg": 20
  },
  "LOAD_WEEKS_BEFORE_RECOVERY": 3,
  "LONG_RIDE_GROWTH": 0.1,
  "LONG_RIDE_GROWTH_MIN_MINUTES": 10,
  "MAINTENANCE_HIT_SESSIONS": 2,
  "MAINTENANCE_MAX_SESSIONS": 3,
  "MAINTENANCE_MIN_SESSIONS": 2,
  "MAIN_SPORT_WEEKS": 12,
  "MAX_HIT_SESSIONS_PER_WEEK": 3,
  "MIN_HOURS_BETWEEN_HIT": 48,
  "MIN_HOURS_RUN_TO_LEGS": 6,
  "MIN_LOAD_WEEKS_BETWEEN_RECOVERY": 2,
  "MISSED_SESSION_MAX_DAYS_CHANGED": 2,
  "MISSED_WEEK_LONG_FACTOR": 0.75,
  "MISSED_WEEK_MIN_DAYS": 7,
  "MISSED_WEEK_STEPS_BACK": 1,
  "MUSCLE_SETS_NOVICE_GROWTH_WEEK": 13,
  "MUSCLE_SETS_WEEK_FLOOR": 4,
  "MUSCLE_SETS_WEEK_NOVICE": 6,
  "MUSCLE_SETS_WEEK_NOVICE_FIRST": 4,
  "MUSCLE_SETS_WEEK_STRENGTH": 6,
  "MUSCLE_SETS_WEEK_SUPPORT": 4,
  "MUSCLE_SETS_WEEK_SUPPORT_FLOOR": 2,
  "MUSCLE_SETS_WEEK_TARGET": 10,
  "NOVICE_RAMP_CAP_CTL_PER_WEEK": 4,
  "PEAK_MAX_WEEKS_TO_EVENT": 4,
  "PHASE_RAMP_CTL": {
    "base": 6,
    "build": 7,
    "peak": 4
  },
  "PLANNED_LEGS_DEFAULT_SCORE": {
    "legs": 14,
    "full": 7
  },
  "PLAN_FIXED_WEEKS": 2,
  "PLAN_RESTART_STEPS_BACK": 1,
  "PLAN_STEP_MAX_PER_WEEK": 1,
  "POOR_RECOVERY_DAYS": 3,
  "POOR_RECOVERY_WINDOW_DAYS": 7,
  "PREFERRED_HOURS_RUN_TO_LEGS": 24,
  "PRIMARY_WEIGHT": 1,
  "PROGRESSION_CONFIRM_SESSIONS": {
    "novice": 1,
    "intermediate": 2,
    "advanced": 2,
    "elite": 2
  },
  "PROGRESSION_DETRAIN_DAYS": 14,
  "PYRAMIDAL_PHASE_DIST": {
    "base": {
      "low": 0.8,
      "mid": 0.15,
      "high": 0.05
    },
    "build": {
      "low": 0.75,
      "mid": 0.2,
      "high": 0.05
    },
    "peak": {
      "low": 0.65,
      "mid": 0.2,
      "high": 0.15
    }
  },
  "RAMP_CAP_CTL_PER_WEEK": 6,
  "READINESS_LIGHTER_BELOW": 50,
  "RECOVERY_BANDS": {
    "running": [
      {
        "maxMin": 30,
        "noRunDays": 0,
        "easyDays": 2
      },
      {
        "maxMin": 75,
        "noRunDays": 1,
        "easyDays": 3
      },
      {
        "maxMin": 150,
        "noRunDays": 2,
        "easyDays": 4
      },
      {
        "maxMin": null,
        "noRunDays": 3,
        "easyDays": 7
      }
    ],
    "cycling": [
      {
        "maxMin": 150,
        "noRunDays": 0,
        "easyDays": 1
      },
      {
        "maxMin": null,
        "noRunDays": 0,
        "easyDays": 2
      }
    ],
    "downhillExtraDays": 1,
    "multiDayExtraEasyDays": 1,
    "fallbackEasyDays": 1,
    "presetMinutes": {
      "5k": 25,
      "10k": 50,
      "half_marathon": 110,
      "marathon": 240,
      "trail": 180
    }
  },
  "RECOVERY_HIT_SESSIONS": 1,
  "RECOVERY_HIT_WORK_MAX_SHARE": 0.5,
  "RECOVERY_LOAD_FACTOR": 0.6,
  "RECOVERY_MINUTES_MAX_SHARE": 0.67,
  "REP_CEILING_FOR_LOAD_STEP": 12,
  "RIDE_DAYS_ADVISED": 3,
  "RIDE_DEFAULT_SPEED_KMH": 22,
  "RIDE_EASY_RPE_MAX": 4,
  "RIDE_EXTRA_DAYS_LOW_VOLUME": 2,
  "RIDE_EXTRA_DAY_FRACTION": 0.5,
  "RIDE_EXTRA_DAY_HOLD_WEEKS": 1,
  "RIDE_EXTRA_DAY_MIN_MINUTES": 30,
  "RIDE_FEW_DAYS_LONG_SHARE": 0.5,
  "RIDE_FEW_DAYS_MAX": 3,
  "RIDE_FIRST_INTERVAL": {
    "herhalingen": 3,
    "maxHerhalingen": 5,
    "werkMin": 5,
    "herstelMin": 5,
    "warmupMin": 10,
    "cooldownMin": 5
  },
  "RIDE_FIRST_INTERVAL_AFTER_WEEKS": 4,
  "RIDE_FIRST_INTERVAL_RPE": 6,
  "RIDE_FIRST_INTERVAL_STEP_WEEKS": 2,
  "RIDE_FTP_20MIN_FACTOR": 0.95,
  "RIDE_FTP_MAX_AGE_DAYS": 84,
  "RIDE_FTP_RAMP_FACTOR": 0.75,
  "RIDE_FTP_WINDOW_DAYS": 60,
  "RIDE_GOAL_LONG_FRACTION": 0.75,
  "RIDE_GOAL_MIN_WEEKS": {
    "gran_fondo_75": 8,
    "gran_fondo_100": 10,
    "gran_fondo_150": 12,
    "time_trial": 12,
    "criterium": 12,
    "road_race": 12
  },
  "RIDE_GROWTH_REFERENCE_WEEKS": 4,
  "RIDE_INDOOR_FTP_REDUCTION": 0.05,
  "RIDE_LONG_MAX_STEP_FRACTION": 0.5,
  "RIDE_LONG_MAX_STEP_MINUTES": 30,
  "RIDE_LONG_WINDOW_DAYS": 30,
  "RIDE_LOW_VOLUME_MINUTES": 150,
  "RIDE_NOVICE_FIT_MINUTES": 120,
  "RIDE_NOVICE_FIT_START_WEEK": 5,
  "RIDE_NOVICE_MAX_MISSED": 1,
  "RIDE_NOVICE_MAX_RIDES": 12,
  "RIDE_NOVICE_MIN_RIDE_MINUTES": 20,
  "RIDE_NOVICE_PROGRAM": [
    [
      30,
      30,
      30
    ],
    [
      30,
      30,
      40
    ],
    [
      35,
      35,
      45
    ],
    [
      35,
      35,
      55
    ],
    [
      40,
      40,
      60
    ],
    [
      40,
      40,
      70
    ],
    [
      45,
      45,
      75
    ],
    [
      45,
      45,
      90
    ]
  ],
  "RIDE_NOVICE_WINDOW_DAYS": 365,
  "RIDE_QUALITY_KEEP_WEEKS": 2,
  "RIDE_QUALITY_KEEP_WEEK_MINUTES": 90,
  "RIDE_QUALITY_MIN_RIDES": 2,
  "RIDE_QUALITY_MIN_WEEK_MINUTES": 120,
  "RIDE_QUALITY_WINDOW_WEEKS": 4,
  "RIDE_RESTART_EASY_WEEKS": 2,
  "RIDE_RESTART_FRACTION": 0.7,
  "RIDE_RESTART_FTP_FACTOR": 0.9,
  "RIDE_RESTART_GAP_DAYS": 28,
  "RIDE_RESTART_HOLD_WEEKS": 1,
  "RIDE_RESTART_LONG_FRACTION": 0.5,
  "RIDE_RESTART_LONG_GAP_DAYS": 84,
  "RIDE_RESTART_MAX_MINUTES": 90,
  "RIDE_WEEK_GROWTH": 1.15,
  "RIDE_WEEK_GROWTH_MIN_MINUTES": 30,
  "RIEGEL_EXPONENT": 1.07,
  "ROLLING_BLOCK_WEEKS": 12,
  "RPE_HIGH_MARGIN": 1,
  "RUNNING_SESSION_MIN": 45,
  "RUN_ACWR_BAND": {
    "low": 0.8,
    "high": 1.3,
    "crit": 1.5
  },
  "RUN_ACWR_MIN_CTL": 5,
  "RUN_CONTINUOUS_MIN": 20,
  "RUN_DAYS_ADVISED": 3,
  "RUN_DECOUPLING_GOOD": 0.05,
  "RUN_DECOUPLING_MIN_S": 1800,
  "RUN_DEFAULT_EASY_PACE": 450,
  "RUN_EASY_MAX_SHARE_OF_LONG": 0.8,
  "RUN_EASY_RPE_MAX": 4,
  "RUN_EF_TREND": {
    "windowDays": 180,
    "minMovingS": 1200,
    "maxClimbMPerKm": 15,
    "maxLthrFrac": 0.9,
    "maxHrMaxFrac": 0.83,
    "rollingDays": 28,
    "trendDays": 56,
    "trendMinN": 5,
    "minN": 3
  },
  "RUN_EXTRA_DAY_FRACTION": 0.5,
  "RUN_EXTRA_DAY_HOLD_WEEKS": 2,
  "RUN_EXTRA_DAY_MIN_MINUTES": 10,
  "RUN_FALLBACK_LOAD_PER_HOUR": 75,
  "RUN_FIRST_INTERVAL": {
    "kort": {
      "totMin": 30,
      "herhalingen": 4,
      "werkS": 30,
      "herstelS": 60
    },
    "lang": {
      "herhalingen": 6,
      "werkS": 60,
      "herstelS": 60
    }
  },
  "RUN_FIRST_INTERVAL_AFTER_WEEKS": 4,
  "RUN_FIRST_INTERVAL_MIN_DAYS": 2,
  "RUN_GOAL_LONG_RUN_KM": {
    "5k": 5,
    "10k": 8,
    "half_marathon": 15,
    "marathon": 25
  },
  "RUN_GOAL_MIN_WEEKS": {
    "5k": 8,
    "10k": 8,
    "half_marathon": 12,
    "marathon": 16
  },
  "RUN_GROWTH_REFERENCE_WEEKS": 4,
  "RUN_GROWTH_STOP_KM": 64,
  "RUN_INJURY_EASY_WEEKS": 4,
  "RUN_INJURY_WEEK_GROWTH": 1.05,
  "RUN_INJURY_WINDOW_DAYS": 365,
  "RUN_INTENSITY_HOLD_WEEKS": 1,
  "RUN_INTERFERENCE_WEIGHT": 1.75,
  "RUN_KCAL_PER_KG_KM": 1,
  "RUN_LOW_VOLUME_MINUTES": 60,
  "RUN_NOVICE_MAX_KM": 10,
  "RUN_NOVICE_WINDOW_DAYS": 365,
  "RUN_OWN_DAYS_MAX": 6,
  "RUN_QUALITY_KEEP_WEEKS": 2,
  "RUN_QUALITY_LONG_GAP_DAYS": 2,
  "RUN_QUALITY_MIN_RUNS": 3,
  "RUN_QUALITY_MIN_WEEK_MINUTES": 90,
  "RUN_QUALITY_WINDOW_WEEKS": 4,
  "RUN_RACE_MAX_AGE_DAYS": 84,
  "RUN_RACE_MAX_KM": 21.1,
  "RUN_RACE_MIN_KM": 5,
  "RUN_RESTART_FRACTION": 0.5,
  "RUN_RESTART_GAP_DAYS": 30,
  "RUN_RESTART_HOLD_WEEKS": 2,
  "RUN_RESTART_MAX_MINUTES": 30,
  "RUN_SPIKE_BAND": {
    "small": 0.1,
    "moderate": 0.3,
    "large": 1
  },
  "RUN_SPIKE_MIN_RUNS": 3,
  "RUN_SPIKE_WINDOW_DAYS": 30,
  "RUN_TRIMP_FACTOR": 1.2,
  "RUN_WALK_ADVANCE_SESSIONS": 2,
  "RUN_WALK_DAYS": 3,
  "RUN_WALK_PROGRAM": [
    {
      "herhalingen": 8,
      "lopen_min": 1,
      "wandelen_min": 1.5
    },
    {
      "herhalingen": 6,
      "lopen_min": 1.5,
      "wandelen_min": 2
    },
    {
      "herhalingen": 5,
      "lopen_min": 2,
      "wandelen_min": 1.5
    },
    {
      "herhalingen": 4,
      "lopen_min": 3,
      "wandelen_min": 1.5
    },
    {
      "herhalingen": 3,
      "lopen_min": 5,
      "wandelen_min": 2.5
    },
    {
      "herhalingen": 2,
      "lopen_min": 8,
      "wandelen_min": 3
    },
    {
      "herhalingen": 2,
      "lopen_min": 10,
      "wandelen_min": 3
    },
    {
      "herhalingen": 1,
      "lopen_min": 20,
      "wandelen_min": 0
    },
    {
      "herhalingen": 1,
      "lopen_min": 25,
      "wandelen_min": 0
    },
    {
      "herhalingen": 1,
      "lopen_min": 30,
      "wandelen_min": 0
    }
  ],
  "RUN_WALK_REST_DAYS": 1,
  "RUN_WALK_WARMUP_MIN": 5,
  "RUN_WEEK_GROWTH_CAP": 1.1,
  "SAME_DAY_MIN_HOURS": 6,
  "SECONDARY_WEIGHT": 0.5,
  "STALL_SESSIONS": 3,
  "STRENGTH_ACCESSORY_REP_RANGE": [
    8,
    12
  ],
  "STRENGTH_DEFAULT_RPE": 7.5,
  "STRENGTH_DELOAD_RPE_DROP": 1,
  "STRENGTH_DELOAD_SET_FRACTION": 0.5,
  "STRENGTH_GOAL_DELOAD_RPE_DROP": 1,
  "STRENGTH_GOAL_DELOAD_SET_FRACTION": 0.5,
  "STRENGTH_GOAL_ENDURANCE_SESSIONS": 2,
  "STRENGTH_GOAL_HARD_SESSIONS_MAX": 1,
  "STRENGTH_GOAL_RANGE": [
    2,
    4
  ],
  "STRENGTH_GOAL_SESSIONS": {
    "novice": 2,
    "intermediate": 3,
    "advanced": 4,
    "elite": 4
  },
  "STRENGTH_LEVEL_MONTHS": {
    "intermediate": 6,
    "advanced": 24
  },
  "STRENGTH_LOAD_WEEKS": 5,
  "STRENGTH_MAINTENANCE_AGE": 60,
  "STRENGTH_MAINTENANCE_MIN_SETS": 1,
  "STRENGTH_MAINTENANCE_SESSIONS_60": 2,
  "STRENGTH_MAINTENANCE_SET_FRACTION": 0.3333333333333333,
  "STRENGTH_MONTH_MIN_SESSIONS": 4,
  "STRENGTH_NOVICE_BUILD_RPE": 7,
  "STRENGTH_NOVICE_BUILD_WEEKS": 2,
  "STRENGTH_NOVICE_NO_DELOAD_WEEKS": 12,
  "STRENGTH_NOVICE_RESET_MONTHS": 8,
  "STRENGTH_NOVICE_SESSIONS": 2,
  "STRENGTH_NOVICE_START_LEG_EXERCISES": 2,
  "STRENGTH_NOVICE_START_REPS": 10,
  "STRENGTH_NOVICE_START_RPE": 6,
  "STRENGTH_NOVICE_START_SETS": 2,
  "STRENGTH_NOVICE_START_WEEKS": 2,
  "STRENGTH_REP_RANGE": [
    3,
    6
  ],
  "STRENGTH_RESTART": {
    "short": {
      "weeks": 1,
      "loadFraction": 0.9,
      "setFraction": 0.5
    },
    "long": {
      "weeks": 2,
      "loadFraction": 0.8,
      "setFraction": 0.5
    }
  },
  "STRENGTH_RESTART_GAP_DAYS": 21,
  "STRENGTH_RESTART_LONG_GAP_DAYS": 56,
  "STRENGTH_SESSION_CONTENT": {
    "30": {
      "exercises": 4,
      "sets": 2
    },
    "45": {
      "exercises": 5,
      "sets": 2
    },
    "60": {
      "exercises": 6,
      "sets": 3
    }
  },
  "STRENGTH_SESSION_MIN": 60,
  "STRENGTH_SPLIT_GOAL": {
    "2": [
      "full",
      "full"
    ],
    "3": [
      "full",
      "full",
      "full"
    ],
    "4": [
      "upper",
      "lower",
      "upper",
      "lower"
    ]
  },
  "STRENGTH_SPLIT_SUPPORT": {
    "1": [
      "full"
    ],
    "2": [
      "full",
      "full"
    ],
    "3": [
      "full",
      "full",
      "upper"
    ]
  },
  "STRENGTH_SUPPORT_RANGE": [
    1,
    3
  ],
  "STRENGTH_SUPPORT_SESSIONS": {
    "base": 2,
    "build": 2,
    "peak": 1,
    "taper": 1,
    "race_week": 1
  },
  "STRENGTH_TARGET_RPE": 8,
  "SUPPORT_LEG_SETS_MAX": 6,
  "TIME_BUDGET_HIGH_MIN_HOURS": 12,
  "TIME_BUDGET_MODERATE_MIN_HOURS": 6,
  "TRAINING_DAY_EXTRA_KCAL_FRACTION": 0.5,
  "WEEK_TARGET_FLOOR_TSS": 50
};

const CANON_REGELS = {
  "FIE-01": {
    "parameters": {
      "rideNoviceMaxRides": {
        "band": [
          6,
          24
        ],
        "constante": "RIDE_NOVICE_MAX_RIDES",
        "eenheid": "ritten in de laatste 12 maanden",
        "waarde": 12
      },
      "rideNoviceMinRideMinutes": {
        "band": [
          15,
          30
        ],
        "constante": "RIDE_NOVICE_MIN_RIDE_MINUTES",
        "eenheid": "minuten vanaf wanneer een rit telt",
        "waarde": 20
      },
      "rideNoviceWindowDays": {
        "band": [
          180,
          365
        ],
        "constante": "RIDE_NOVICE_WINDOW_DAYS",
        "eenheid": "dagen terug",
        "waarde": 365
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "keuze"
  },
  "FIE-02": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Begin rustig. Heb je pijn op de borst, ben je snel buiten adem of duizelig bij inspanning, of heb je een hart-, nier- of stofwisselingsziekte, overleg dan eerst met je huisarts."
    },
    "parameters": {
      "rideNoviceFitMinutes": {
        "band": [
          90,
          180
        ],
        "constante": "RIDE_NOVICE_FIT_MINUTES",
        "eenheid": "minuten andere duursport per week",
        "waarde": 120
      },
      "rideNoviceFitStartWeek": {
        "band": [
          3,
          6
        ],
        "constante": "RIDE_NOVICE_FIT_START_WEEK",
        "eenheid": "startweek in het schema bij een goede conditie",
        "waarde": 5
      },
      "rideNoviceMaxMissed": {
        "band": [
          0,
          1
        ],
        "constante": "RIDE_NOVICE_MAX_MISSED",
        "eenheid": "gemiste korte ritten waarmee een week nog telt",
        "waarde": 1
      },
      "rideNoviceProgram": {
        "constante": "RIDE_NOVICE_PROGRAM",
        "eenheid": "minuten per rit per week, de lange rit als laatste",
        "waarde": [
          [
            30,
            30,
            30
          ],
          [
            30,
            30,
            40
          ],
          [
            35,
            35,
            45
          ],
          [
            35,
            35,
            55
          ],
          [
            40,
            40,
            60
          ],
          [
            40,
            40,
            70
          ],
          [
            45,
            45,
            75
          ],
          [
            45,
            45,
            90
          ]
        ]
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "afleiding"
  },
  "FIE-03": {
    "parameters": {
      "rideEasyRpeMax": {
        "band": [
          3,
          5
        ],
        "constante": "RIDE_EASY_RPE_MAX",
        "eenheid": "RPE op een schaal van 0 tot 10",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "bewijs"
  },
  "FIE-04": {
    "parameters": {
      "rideFtp20minFactor": {
        "band": [
          0.9,
          0.95
        ],
        "constante": "RIDE_FTP_20MIN_FACTOR",
        "eenheid": "fractie van het gemiddelde vermogen over 20 minuten",
        "waarde": 0.95
      },
      "rideFtpMaxAgeDays": {
        "band": [
          42,
          120
        ],
        "constante": "RIDE_FTP_MAX_AGE_DAYS",
        "eenheid": "dagen dat een testwaarde zonder nieuwe test geldt",
        "waarde": 84
      },
      "rideFtpRampFactor": {
        "band": [
          0.72,
          0.77
        ],
        "constante": "RIDE_FTP_RAMP_FACTOR",
        "eenheid": "fractie van de beste minuut in een ramptest",
        "waarde": 0.75
      },
      "rideFtpWindowDays": {
        "band": [
          42,
          90
        ],
        "constante": "RIDE_FTP_WINDOW_DAYS",
        "eenheid": "dagen terug voor FTP uit ritten",
        "waarde": 60
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "bewijs"
  },
  "FIE-05": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Deze week is een stuk langer dan je gewend bent. Dat kan, maar rijd alles rustig en let op je knieën, nek en zitvlak."
    },
    "parameters": {
      "rideGrowthReferenceWeeks": {
        "band": [
          3,
          6
        ],
        "constante": "RIDE_GROWTH_REFERENCE_WEEKS",
        "eenheid": "volle weken terug",
        "waarde": 4
      },
      "rideWeekGrowth": {
        "band": [
          1.1,
          1.3
        ],
        "constante": "RIDE_WEEK_GROWTH",
        "eenheid": "factor op de fietsminuten van de referentieweek",
        "waarde": 1.15
      },
      "rideWeekGrowthMinMinutes": {
        "band": [
          15,
          45
        ],
        "constante": "RIDE_WEEK_GROWTH_MIN_MINUTES",
        "eenheid": "minuten die er altijd bij mogen",
        "waarde": 30
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ],
      "niveau": [
        "novice"
      ]
    },
    "type": "keuze"
  },
  "FIE-06": {
    "parameters": {
      "rideLongMaxStepFraction": {
        "band": [
          0.25,
          0.5
        ],
        "constante": "RIDE_LONG_MAX_STEP_FRACTION",
        "eenheid": "fractie boven de langste rit",
        "waarde": 0.5
      },
      "rideLongMaxStepMinutes": {
        "band": [
          20,
          45
        ],
        "constante": "RIDE_LONG_MAX_STEP_MINUTES",
        "eenheid": "minuten boven de langste rit",
        "waarde": 30
      },
      "rideLongWindowDays": {
        "band": [
          21,
          42
        ],
        "constante": "RIDE_LONG_WINDOW_DAYS",
        "eenheid": "dagen terug",
        "waarde": 30
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ],
      "niveau": [
        "novice"
      ]
    },
    "type": "keuze"
  },
  "FIE-07": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Sla de eerste weken een zware spinningles of felle groepsrit over. Krijg je na een harde rit hevige spierpijn, zwakke benen of donkere urine, bel dan direct een arts."
    },
    "parameters": {
      "rideFirstInterval": {
        "constante": "RIDE_FIRST_INTERVAL",
        "eenheid": "format",
        "waarde": {
          "herhalingen": 3,
          "maxHerhalingen": 5,
          "werkMin": 5,
          "herstelMin": 5,
          "warmupMin": 10,
          "cooldownMin": 5
        }
      },
      "rideFirstIntervalAfterWeeks": {
        "band": [
          2,
          6
        ],
        "constante": "RIDE_FIRST_INTERVAL_AFTER_WEEKS",
        "eenheid": "weken fietsen",
        "waarde": 4
      },
      "rideFirstIntervalRpe": {
        "band": [
          5,
          7
        ],
        "constante": "RIDE_FIRST_INTERVAL_RPE",
        "eenheid": "RPE op een schaal van 0 tot 10",
        "waarde": 6
      },
      "rideFirstIntervalStepWeeks": {
        "band": [
          1,
          3
        ],
        "constante": "RIDE_FIRST_INTERVAL_STEP_WEEKS",
        "eenheid": "weken per extra herhaling",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "keuze"
  },
  "FIE-08": {
    "parameters": {
      "rideQualityKeepWeekMinutes": {
        "band": [
          60,
          120
        ],
        "constante": "RIDE_QUALITY_KEEP_WEEK_MINUTES",
        "eenheid": "fietsminuten per week",
        "waarde": 90
      },
      "rideQualityKeepWeeks": {
        "band": [
          1,
          3
        ],
        "constante": "RIDE_QUALITY_KEEP_WEEKS",
        "eenheid": "zwaarste weken",
        "waarde": 2
      },
      "rideQualityMinRides": {
        "band": [
          1,
          3
        ],
        "constante": "RIDE_QUALITY_MIN_RIDES",
        "eenheid": "ritten per week",
        "waarde": 2
      },
      "rideQualityMinWeekMinutes": {
        "band": [
          90,
          180
        ],
        "constante": "RIDE_QUALITY_MIN_WEEK_MINUTES",
        "eenheid": "fietsminuten per week",
        "waarde": 120
      },
      "rideQualityWindowWeeks": {
        "band": [
          3,
          8
        ],
        "constante": "RIDE_QUALITY_WINDOW_WEEKS",
        "eenheid": "weken terug",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "keuze"
  },
  "FIE-09": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Met één rit per week blijf je bezig, maar ga je weinig vooruit. Twee of drie ritten werken beter. Eén mag gewoon."
    },
    "parameters": {
      "rideDaysAdvised": {
        "band": [
          2,
          4
        ],
        "constante": "RIDE_DAYS_ADVISED",
        "eenheid": "ritten per week",
        "waarde": 3
      },
      "rideFewDaysLongShare": {
        "band": [
          0.35,
          0.6
        ],
        "constante": "RIDE_FEW_DAYS_LONG_SHARE",
        "eenheid": "fractie van de fietsminuten van de week",
        "waarde": 0.5
      },
      "rideFewDaysMax": {
        "band": [
          2,
          3
        ],
        "constante": "RIDE_FEW_DAYS_MAX",
        "eenheid": "ritten per week waarbij de ruimere lange rit geldt",
        "waarde": 3
      }
    },
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "bewijs"
  },
  "FIE-10": {
    "parameters": {
      "rideExtraDayFraction": {
        "band": [
          0.3,
          1
        ],
        "constante": "RIDE_EXTRA_DAY_FRACTION",
        "eenheid": "fractie van de gewone ritduur",
        "waarde": 0.5
      },
      "rideExtraDayHoldWeeks": {
        "band": [
          1,
          2
        ],
        "constante": "RIDE_EXTRA_DAY_HOLD_WEEKS",
        "eenheid": "weken op hetzelfde weektotaal",
        "waarde": 1
      },
      "rideExtraDayMinMinutes": {
        "band": [
          20,
          45
        ],
        "constante": "RIDE_EXTRA_DAY_MIN_MINUTES",
        "eenheid": "minuten",
        "waarde": 30
      },
      "rideExtraDaysLowVolume": {
        "band": [
          1,
          2
        ],
        "constante": "RIDE_EXTRA_DAYS_LOW_VOLUME",
        "eenheid": "extra dagen tegelijk onder de grens",
        "waarde": 2
      },
      "rideLowVolumeMinutes": {
        "band": [
          90,
          180
        ],
        "constante": "RIDE_LOW_VOLUME_MINUTES",
        "eenheid": "fietsminuten per week",
        "waarde": 150
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "keuze"
  },
  "FIE-11": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Je hebt een maand of langer niet gefietst. Je conditie is wat gezakt, dus we beginnen korter. Doe een nieuwe FTP-test zodra je weer in je ritme zit."
    },
    "parameters": {
      "rideRestartEasyWeeks": {
        "band": [
          1,
          4
        ],
        "constante": "RIDE_RESTART_EASY_WEEKS",
        "eenheid": "weken zonder intervallen",
        "waarde": 2
      },
      "rideRestartFraction": {
        "band": [
          0.5,
          0.9
        ],
        "constante": "RIDE_RESTART_FRACTION",
        "eenheid": "fractie van de gewone ritduur van voor de pauze",
        "waarde": 0.7
      },
      "rideRestartFtpFactor": {
        "band": [
          0.8,
          1
        ],
        "constante": "RIDE_RESTART_FTP_FACTOR",
        "eenheid": "factor op de FTP van voor de pauze",
        "waarde": 0.9
      },
      "rideRestartGapDays": {
        "band": [
          21,
          42
        ],
        "constante": "RIDE_RESTART_GAP_DAYS",
        "eenheid": "dagen zonder rit",
        "waarde": 28
      },
      "rideRestartHoldWeeks": {
        "band": [
          1,
          2
        ],
        "constante": "RIDE_RESTART_HOLD_WEEKS",
        "eenheid": "weken gelijk houden",
        "waarde": 1
      },
      "rideRestartLongFraction": {
        "band": [
          0.3,
          0.7
        ],
        "constante": "RIDE_RESTART_LONG_FRACTION",
        "eenheid": "fractie van de gewone ritduur na een lange pauze",
        "waarde": 0.5
      },
      "rideRestartLongGapDays": {
        "band": [
          56,
          120
        ],
        "constante": "RIDE_RESTART_LONG_GAP_DAYS",
        "eenheid": "dagen zonder rit",
        "waarde": 84
      },
      "rideRestartMaxMinutes": {
        "band": [
          60,
          120
        ],
        "constante": "RIDE_RESTART_MAX_MINUTES",
        "eenheid": "minuten per rit",
        "waarde": 90
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "keuze"
  },
  "FIE-12": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Deze datum is krap voor je huidige langste rit. Meedoen kan, maar rijd rustig, eet onderweg en plan pauzes, of kies een kortere afstand."
    },
    "parameters": {
      "rideDefaultSpeedKmh": {
        "band": [
          18,
          28
        ],
        "constante": "RIDE_DEFAULT_SPEED_KMH",
        "eenheid": "km per uur zolang de eigen snelheid onbekend is",
        "waarde": 22
      },
      "rideGoalLongFraction": {
        "band": [
          0.6,
          0.9
        ],
        "constante": "RIDE_GOAL_LONG_FRACTION",
        "eenheid": "fractie van de verwachte duur van de tocht",
        "waarde": 0.75
      },
      "rideGoalMinWeeks": {
        "constante": "RIDE_GOAL_MIN_WEEKS",
        "eenheid": "weken tot het doel",
        "waarde": {
          "gran_fondo_75": 8,
          "gran_fondo_100": 10,
          "gran_fondo_150": 12,
          "time_trial": 12,
          "criterium": 12,
          "road_race": 12
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "afleiding"
  },
  "FIE-13": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Binnen voelt hetzelfde vermogen vaak zwaarder. Zet een ventilator neer en verlaag het doel gerust 5 procent."
    },
    "parameters": {
      "rideIndoorFtpReduction": {
        "band": [
          0,
          0.15
        ],
        "constante": "RIDE_INDOOR_FTP_REDUCTION",
        "eenheid": "fractie lager wattdoel binnen",
        "waarde": 0.05
      }
    },
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "bewijs"
  },
  "FIE-14": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Pijn die terugkomt is geen kwestie van doorbijten. Bouw deze week niet op en controleer zadelhoogte en reikwijdte. Houdt het aan, ga dan naar een fysiotherapeut."
    },
    "parameters": {},
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "bewijs"
  },
  "INT-01": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Kracht en duur gaan goed samen. Doe ze niet direct na elkaar, dan verlies je er het minst mee."
    },
    "parameters": {},
    "sterkte": "advies",
    "type": "bewijs"
  },
  "INT-02": {
    "parameters": {
      "runInterferenceWeight": {
        "band": [
          1.5,
          2
        ],
        "constante": "RUN_INTERFERENCE_WEIGHT",
        "eenheid": "gewicht ten opzichte van fietsen",
        "waarde": 1.75
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "INT-03": {
    "parameters": {
      "minHoursRunToLegs": {
        "band": [
          6,
          12
        ],
        "constante": "MIN_HOURS_RUN_TO_LEGS",
        "eenheid": "uur",
        "waarde": 6
      },
      "preferredHoursRunToLegs": {
        "band": [
          6,
          48
        ],
        "constante": "PREFERRED_HOURS_RUN_TO_LEGS",
        "eenheid": "uur",
        "waarde": 24
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop",
        "kracht"
      ]
    },
    "type": "bewijs"
  },
  "INT-04": {
    "parameters": {
      "legsPreSeparationHours": {
        "band": [
          3,
          12
        ],
        "constante": "LEGS_PRE_SEPARATION_HOURS",
        "eenheid": "uur",
        "waarde": 6
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "INT-05": {
    "parameters": {
      "sameDayMinHours": {
        "band": [
          3,
          12
        ],
        "constante": "SAME_DAY_MIN_HOURS",
        "eenheid": "uur tussen kracht en duur op dezelfde dag",
        "waarde": 6
      }
    },
    "sterkte": "standaard",
    "type": "bewijs"
  },
  "INT-06": {
    "parameters": {
      "legExerciseFactor": {
        "constante": "LEG_EXERCISE_FACTOR",
        "eenheid": "factor per klasse: A vrij meergewrichts op lange spierlengte, B geleid meergewrichts, C eengewrichts, D kuiten",
        "waarde": {
          "A": 1.5,
          "B": 1,
          "C": 0.6,
          "D": 0.4
        }
      },
      "legMuscleWeight": {
        "constante": "LEG_MUSCLE_WEIGHT",
        "eenheid": "gewicht als primaire spier; secundair telt de helft",
        "waarde": {
          "quadriceps": 1,
          "hamstrings": 1,
          "glutes": 1,
          "adductors": 0.5,
          "abductors": 0.5,
          "calves": 0.5
        }
      },
      "legRpeFactor": {
        "eenheid": "factor per RPE, ertussen lineair",
        "waarde": {
          "6": 0.5,
          "7": 0.8,
          "8": 1,
          "9": 1.2,
          "10": 1.4
        }
      },
      "plannedLegsDefaultScore": {
        "constante": "PLANNED_LEGS_DEFAULT_SCORE",
        "eenheid": "score van een geplande sessie zonder eigen historie",
        "waarde": {
          "legs": 14,
          "full": 7
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "INT-07": {
    "parameters": {
      "legLoadLimits": {
        "constante": "LEG_LOAD_LIMITS",
        "eenheid": "ondergrens score, uren alleen Z2, uren hoogstens Z3, vanaf de start van de krachtsessie",
        "waarde": {
          "light": {
            "minScore": 0,
            "z2Hours": 0,
            "freeHours": 0
          },
          "moderate": {
            "minScore": 4,
            "z2Hours": 24,
            "freeHours": 48
          },
          "heavy": {
            "minScore": 10,
            "z2Hours": 48,
            "freeHours": 72
          },
          "very_heavy": {
            "minScore": 18,
            "z2Hours": 48,
            "freeHours": 96
          }
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "INT-08": {
    "parameters": {},
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop",
        "kracht"
      ]
    },
    "type": "bewijs"
  },
  "INT-09": {
    "parameters": {
      "legsBeforeLongHours": {
        "band": [
          24,
          72
        ],
        "constante": "LEGS_BEFORE_LONG_HOURS",
        "eenheid": "uur",
        "waarde": 48
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop",
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "INT-10": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Veel afdalen geeft spierschade die pas na een paar dagen weg is. Voelen je benen nog zwaar, schuif de beentraining dan een dag op."
    },
    "parameters": {
      "eccentricDescentM": {
        "band": [
          150,
          500
        ],
        "constante": "ECCENTRIC_DESCENT_M",
        "eenheid": "dalingsmeters",
        "waarde": 250
      },
      "eccentricHighFraction": {
        "band": [
          0.15,
          0.4
        ],
        "constante": "ECCENTRIC_HIGH_FRACTION",
        "eenheid": "fractie van de tijd in Z4 en Z5",
        "waarde": 0.25
      },
      "eimdRecoveryHours": {
        "band": [
          48,
          96
        ],
        "constante": "EIMD_RECOVERY_HOURS",
        "eenheid": "uur",
        "waarde": 48
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop",
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "INT-11": {
    "parameters": {
      "legSessionsBuild": {
        "band": [
          1,
          2
        ],
        "constante": "LEG_SESSIONS_BUILD",
        "eenheid": "beensessies per week in base en build",
        "waarde": 2
      },
      "legSessionsRace": {
        "band": [
          1,
          2
        ],
        "constante": "LEG_SESSIONS_RACE",
        "eenheid": "beensessies per week vanaf de piek",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "bewijs"
  },
  "INT-12": {
    "parameters": {
      "supportLegSetsMax": {
        "band": [
          3,
          8
        ],
        "constante": "SUPPORT_LEG_SETS_MAX",
        "eenheid": "werksets zware beenoefeningen per training",
        "waarde": 6
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "keuze"
  },
  "INT-13": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Deze week past niet alles. Eén krachttraining op je gewone gewicht is genoeg om je kracht vast te houden."
    },
    "parameters": {},
    "sterkte": "standaard",
    "type": "keuze"
  },
  "INT-14": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Krachttraining maakt je waarschijnlijk een zuinigere loper. Dat het blessures voorkomt is niet aangetoond."
    },
    "parameters": {},
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "bewijs"
  },
  "INT-15": {
    "parameters": {
      "strengthGoalEnduranceSessions": {
        "band": [
          0,
          4
        ],
        "constante": "STRENGTH_GOAL_ENDURANCE_SESSIONS",
        "eenheid": "duursessies per week, fietsen en lopen samen",
        "waarde": 2
      },
      "strengthGoalHardSessionsMax": {
        "band": [
          0,
          1
        ],
        "constante": "STRENGTH_GOAL_HARD_SESSIONS_MAX",
        "eenheid": "harde duursessies per week",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ],
      "doeltype": [
        "strength",
        "hypertrophy"
      ]
    },
    "type": "afleiding"
  },
  "KRA-01": {
    "engine_volgt": "CAN08a",
    "parameters": {
      "e1rmMaxReps": {
        "band": [
          8,
          12
        ],
        "constante": "E1RM_MAX_REPS",
        "eenheid": "herhalingen",
        "waarde": 10
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "bewijs"
  },
  "KRA-02": {
    "parameters": {
      "e1rmNoiseFraction": {
        "band": [
          0.03,
          0.12
        ],
        "constante": "E1RM_NOISE_FRACTION",
        "eenheid": "fractie van de eerdere e1RM",
        "waarde": 0.042
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "bewijs"
  },
  "KRA-03": {
    "engine_volgt": "CAN08a",
    "parameters": {
      "strengthPlateauMonths": {
        "band": [
          2,
          6
        ],
        "eenheid": "maanden",
        "waarde": 3
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "KRA-04": {
    "parameters": {
      "primaryWeight": {
        "constante": "PRIMARY_WEIGHT",
        "eenheid": "set per werkset",
        "waarde": 1
      },
      "secondaryWeight": {
        "band": [
          0,
          1
        ],
        "constante": "SECONDARY_WEIGHT",
        "eenheid": "set per werkset",
        "waarde": 0.5
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "bewijs"
  },
  "KRA-05": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Dit schema maakt je sterker voor je sport. Voor duidelijk meer spiermassa zijn ongeveer 10 sets per spiergroep per week nodig."
    },
    "engine_volgt": "CAN08a",
    "parameters": {
      "muscleSetsWeek": {
        "band": [
          2,
          10
        ],
        "constante": "MUSCLE_SETS_WEEK_SUPPORT",
        "eenheid": "werksets per spiergroep per week",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "bewijs"
  },
  "KRA-06": {
    "engine_volgt": "CAN08a",
    "parameters": {
      "muscleSetsWeek": {
        "band": [
          4,
          12
        ],
        "constante": "MUSCLE_SETS_WEEK_STRENGTH",
        "eenheid": "werksets per spiergroep per week",
        "waarde": 6
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "strength"
      ]
    },
    "type": "afleiding"
  },
  "KRA-07": {
    "engine_volgt": "CAN08a",
    "parameters": {
      "muscleSetsWeek": {
        "band": [
          6,
          20
        ],
        "constante": "MUSCLE_SETS_WEEK_TARGET",
        "eenheid": "werksets per spiergroep per week",
        "waarde": 10
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "niveau": [
        "intermediate",
        "advanced",
        "elite"
      ],
      "doeltype": [
        "hypertrophy"
      ]
    },
    "type": "bewijs"
  },
  "KRA-08": {
    "parameters": {
      "accessoryRepRange": {
        "constante": "STRENGTH_ACCESSORY_REP_RANGE",
        "eenheid": "herhalingen per werkset, bijoefeningen",
        "waarde": [
          8,
          12
        ]
      },
      "repRange": {
        "constante": "STRENGTH_REP_RANGE",
        "eenheid": "herhalingen per werkset, hoofdoefeningen",
        "waarde": [
          3,
          6
        ]
      },
      "targetRpe": {
        "band": [
          7,
          9
        ],
        "constante": "STRENGTH_TARGET_RPE",
        "eenheid": "RPE",
        "waarde": 8
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long",
        "strength"
      ]
    },
    "type": "bewijs"
  },
  "KRA-09": {
    "parameters": {
      "repRange": {
        "constante": "HYPERTROPHY_REP_RANGE",
        "eenheid": "herhalingen per werkset",
        "waarde": [
          6,
          12
        ]
      },
      "targetRpe": {
        "band": [
          8,
          10
        ],
        "constante": "HYPERTROPHY_TARGET_RPE",
        "eenheid": "RPE",
        "waarde": 8.5
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "hypertrophy"
      ]
    },
    "type": "bewijs"
  },
  "KRA-10": {
    "parameters": {
      "loadStepKg": {
        "constante": "LOAD_STEP_KG",
        "eenheid": "kilo per stap; de zware stap geldt vanaf heavyFromKg",
        "waarde": {
          "light": 1,
          "heavy": 2.5,
          "heavyFromKg": 20
        }
      },
      "repCeilingForLoadStep": {
        "band": [
          6,
          15
        ],
        "constante": "REP_CEILING_FOR_LOAD_STEP",
        "eenheid": "herhalingen, als het schema geen bereik heeft",
        "waarde": 12
      },
      "stallSessions": {
        "band": [
          2,
          5
        ],
        "constante": "STALL_SESSIONS",
        "eenheid": "trainingen met dezelfde topset",
        "waarde": 3
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "bewijs"
  },
  "KRA-11": {
    "parameters": {
      "progressionConfirmSessions": {
        "constante": "PROGRESSION_CONFIRM_SESSIONS",
        "eenheid": "trainingen op rij aan de bovenkant van het bereik",
        "waarde": {
          "novice": 1,
          "intermediate": 2,
          "advanced": 2,
          "elite": 2
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "KRA-12": {
    "parameters": {
      "strengthLevelMonths": {
        "constante": "STRENGTH_LEVEL_MONTHS",
        "eenheid": "maanden regelmatige krachttraining, ondergrens per niveau",
        "waarde": {
          "intermediate": 6,
          "advanced": 24
        }
      },
      "strengthMonthMinSessions": {
        "band": [
          2,
          8
        ],
        "constante": "STRENGTH_MONTH_MIN_SESSIONS",
        "eenheid": "krachttrainingen in een maand die meetelt",
        "waarde": 4
      },
      "strengthNoviceResetMonths": {
        "band": [
          6,
          12
        ],
        "constante": "STRENGTH_NOVICE_RESET_MONTHS",
        "eenheid": "maanden zonder krachttraining",
        "waarde": 8
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "keuze"
  },
  "KRA-13": {
    "parameters": {
      "strengthSplitPlan": {
        "constante": "STRENGTH_SPLIT_SUPPORT",
        "eenheid": "soort training per aantal per week",
        "waarde": {
          "1": [
            "full"
          ],
          "2": [
            "full",
            "full"
          ],
          "3": [
            "full",
            "full",
            "upper"
          ]
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "bewijs"
  },
  "KRA-14": {
    "parameters": {
      "strengthSplitPlan": {
        "constante": "STRENGTH_SPLIT_GOAL",
        "eenheid": "soort training per aantal per week",
        "waarde": {
          "2": [
            "full",
            "full"
          ],
          "3": [
            "full",
            "full",
            "full"
          ],
          "4": [
            "upper",
            "lower",
            "upper",
            "lower"
          ]
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "strength",
        "hypertrophy"
      ]
    },
    "type": "afleiding"
  },
  "KRA-15": {
    "parameters": {
      "strengthSupportRange": {
        "constante": "STRENGTH_SUPPORT_RANGE",
        "eenheid": "minimum en maximum per week bij eigen keuze",
        "waarde": [
          1,
          3
        ]
      },
      "strengthSupportSessions": {
        "constante": "STRENGTH_SUPPORT_SESSIONS",
        "eenheid": "krachttrainingen per week per fase",
        "waarde": {
          "base": 2,
          "build": 2,
          "peak": 1,
          "taper": 1,
          "race_week": 1
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "bewijs"
  },
  "KRA-16": {
    "parameters": {
      "maintenanceAge": {
        "band": [
          55,
          70
        ],
        "constante": "STRENGTH_MAINTENANCE_AGE",
        "eenheid": "jaar, vanaf deze leeftijd",
        "waarde": 60
      },
      "maintenanceMinSetsPerExercise": {
        "band": [
          1,
          3
        ],
        "constante": "STRENGTH_MAINTENANCE_MIN_SETS",
        "eenheid": "werksets per oefening",
        "waarde": 1
      },
      "maintenanceSessionsFrom60": {
        "band": [
          1,
          3
        ],
        "constante": "STRENGTH_MAINTENANCE_SESSIONS_60",
        "eenheid": "trainingen per week vanaf 60 jaar",
        "waarde": 2
      },
      "maintenanceSetFraction": {
        "band": [
          0.2,
          0.6
        ],
        "constante": "STRENGTH_MAINTENANCE_SET_FRACTION",
        "eenheid": "fractie van de gewone sets",
        "waarde": 0.3333333333333333
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "bewijs"
  },
  "KRA-17": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Twee trainingen per week is al genoeg om sterker te worden. Vaker trainen helpt vooral omdat je dan meer sets kwijt kunt."
    },
    "parameters": {
      "strengthGoalRange": {
        "constante": "STRENGTH_GOAL_RANGE",
        "eenheid": "minimum en maximum per week bij eigen keuze",
        "waarde": [
          2,
          4
        ]
      },
      "strengthGoalSessions": {
        "constante": "STRENGTH_GOAL_SESSIONS",
        "eenheid": "krachttrainingen per week per niveau",
        "waarde": {
          "novice": 2,
          "intermediate": 3,
          "advanced": 4,
          "elite": 4
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "strength",
        "hypertrophy"
      ]
    },
    "type": "afleiding"
  },
  "KRA-18": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Kies een gewicht waarmee je na 10 herhalingen nog 4 zou kunnen. De eerste weken voelen bewust licht: je leert de beweging en voorkomt dagen spierpijn."
    },
    "parameters": {
      "noviceBuildRpe": {
        "band": [
          6,
          8
        ],
        "constante": "STRENGTH_NOVICE_BUILD_RPE",
        "eenheid": "RPE in de weken na de start",
        "waarde": 7
      },
      "noviceBuildWeeks": {
        "band": [
          1,
          6
        ],
        "constante": "STRENGTH_NOVICE_BUILD_WEEKS",
        "eenheid": "weken op RPE 7",
        "waarde": 2
      },
      "noviceSessions": {
        "band": [
          1,
          3
        ],
        "constante": "STRENGTH_NOVICE_SESSIONS",
        "eenheid": "trainingen per week in de eerste 4 weken",
        "waarde": 2
      },
      "noviceStartLegExercises": {
        "band": [
          1,
          2
        ],
        "constante": "STRENGTH_NOVICE_START_LEG_EXERCISES",
        "eenheid": "beenoefeningen per training",
        "waarde": 2
      },
      "noviceStartReps": {
        "band": [
          8,
          15
        ],
        "constante": "STRENGTH_NOVICE_START_REPS",
        "eenheid": "herhalingen",
        "waarde": 10
      },
      "noviceStartRpe": {
        "band": [
          5,
          7
        ],
        "constante": "STRENGTH_NOVICE_START_RPE",
        "eenheid": "RPE",
        "waarde": 6
      },
      "noviceStartSets": {
        "band": [
          1,
          3
        ],
        "constante": "STRENGTH_NOVICE_START_SETS",
        "eenheid": "werksets per oefening",
        "waarde": 2
      },
      "noviceStartWeeks": {
        "band": [
          1,
          4
        ],
        "constante": "STRENGTH_NOVICE_START_WEEKS",
        "eenheid": "weken op RPE 6",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "KRA-19": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Je bent een tijd weggeweest. We beginnen lichter; je oude kracht komt sneller terug dan je hem hebt opgebouwd."
    },
    "parameters": {
      "strengthRestart": {
        "constante": "STRENGTH_RESTART",
        "eenheid": "weken, fractie van het oude gewicht en van de sets",
        "waarde": {
          "short": {
            "weeks": 1,
            "loadFraction": 0.9,
            "setFraction": 0.5
          },
          "long": {
            "weeks": 2,
            "loadFraction": 0.8,
            "setFraction": 0.5
          }
        }
      },
      "strengthRestartGapDays": {
        "band": [
          14,
          28
        ],
        "constante": "STRENGTH_RESTART_GAP_DAYS",
        "eenheid": "dagen zonder kracht",
        "waarde": 21
      },
      "strengthRestartLongGapDays": {
        "band": [
          42,
          84
        ],
        "constante": "STRENGTH_RESTART_LONG_GAP_DAYS",
        "eenheid": "dagen zonder kracht",
        "waarde": 56
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "afleiding"
  },
  "KRA-20": {
    "parameters": {
      "strengthDeloadRpeDrop": {
        "band": [
          0,
          2
        ],
        "constante": "STRENGTH_DELOAD_RPE_DROP",
        "eenheid": "RPE lager",
        "waarde": 1
      },
      "strengthDeloadSetFraction": {
        "band": [
          0.4,
          0.7
        ],
        "constante": "STRENGTH_DELOAD_SET_FRACTION",
        "eenheid": "fractie van de gewone sets",
        "waarde": 0.5
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "afleiding"
  },
  "KRA-21": {
    "parameters": {
      "noviceNoDeloadWeeks": {
        "band": [
          8,
          16
        ],
        "constante": "STRENGTH_NOVICE_NO_DELOAD_WEEKS",
        "eenheid": "eerste weken zonder lichtere week",
        "waarde": 12
      },
      "strengthDeloadRpeDrop": {
        "band": [
          0,
          2
        ],
        "constante": "STRENGTH_GOAL_DELOAD_RPE_DROP",
        "eenheid": "RPE lager",
        "waarde": 1
      },
      "strengthDeloadSetFraction": {
        "band": [
          0.4,
          0.7
        ],
        "constante": "STRENGTH_GOAL_DELOAD_SET_FRACTION",
        "eenheid": "fractie van de gewone sets",
        "waarde": 0.5
      },
      "strengthLoadWeeks": {
        "band": [
          3,
          8
        ],
        "constante": "STRENGTH_LOAD_WEEKS",
        "eenheid": "zware weken voor een lichtere week",
        "waarde": 5
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "strength",
        "hypertrophy"
      ]
    },
    "type": "afleiding"
  },
  "KRA-22": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Log de RPE van je beensets. Dan weet PeakForm beter wanneer je weer hard kunt fietsen of lopen."
    },
    "parameters": {
      "legDefaultRpe": {
        "band": [
          7,
          9
        ],
        "constante": "LEG_DEFAULT_RPE",
        "eenheid": "RPE",
        "waarde": 8
      },
      "legRpeCoverageMin": {
        "band": [
          0.25,
          0.75
        ],
        "constante": "LEG_RPE_COVERAGE_MIN",
        "eenheid": "fractie van de beensets met een RPE",
        "waarde": 0.5
      },
      "strengthDefaultRpe": {
        "band": [
          6,
          9
        ],
        "constante": "STRENGTH_DEFAULT_RPE",
        "eenheid": "RPE",
        "waarde": 7.5
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "keuze"
  },
  "KRA-23": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Zonder zware gewichten win je minder maximale kracht. Voor spiermassa maakt het weinig uit, als je de laatste sets echt zwaar maakt."
    },
    "parameters": {
      "lightLoadRepRange": {
        "constante": "LIGHT_LOAD_REP_RANGE",
        "eenheid": "herhalingen per werkset",
        "waarde": [
          12,
          30
        ]
      },
      "lightLoadRpe": {
        "band": [
          8,
          10
        ],
        "constante": "LIGHT_LOAD_RPE",
        "eenheid": "RPE",
        "waarde": 9
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "bewijs"
  },
  "KRA-24": {
    "parameters": {
      "strengthSessionContent": {
        "constante": "STRENGTH_SESSION_CONTENT",
        "eenheid": "oefeningen en werksets per oefening bij het aantal minuten",
        "waarde": {
          "30": {
            "exercises": 4,
            "sets": 2
          },
          "45": {
            "exercises": 5,
            "sets": 2
          },
          "60": {
            "exercises": 6,
            "sets": 3
          }
        }
      },
      "strengthSessionMin": {
        "band": [
          20,
          90
        ],
        "constante": "STRENGTH_SESSION_MIN",
        "eenheid": "minuten, als het tijdvak niets anders zegt",
        "waarde": 60
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ]
    },
    "type": "keuze"
  },
  "KRA-25": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Kracht is goed voor je spieren en botten. Voor hart en bloedvaten helpt daarnaast 150 minuten per week fietsen, wandelen of iets anders waar je licht van gaat hijgen."
    },
    "parameters": {},
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "strength",
        "hypertrophy"
      ]
    },
    "type": "bewijs"
  },
  "KRA-26": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Als beginner groei je al met weinig sets. We beginnen daarom met minder en bouwen op naar ongeveer 10 per spiergroep per week."
    },
    "engine_volgt": "CAN08a",
    "parameters": {
      "muscleSetsWeek": {
        "band": [
          4,
          10
        ],
        "constante": "MUSCLE_SETS_WEEK_NOVICE",
        "eenheid": "werksets per spiergroep per week",
        "waarde": 6
      },
      "muscleSetsWeekNoviceFirst": {
        "band": [
          3,
          6
        ],
        "constante": "MUSCLE_SETS_WEEK_NOVICE_FIRST",
        "eenheid": "werksets per spiergroep per week, na de beginnersstart tot noviceGrowthWeek",
        "waarde": 4
      },
      "noviceGrowthWeek": {
        "band": [
          5,
          17
        ],
        "constante": "MUSCLE_SETS_NOVICE_GROWTH_WEEK",
        "eenheid": "week waarin het hogere setdoel begint",
        "waarde": 13
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "niveau": [
        "novice"
      ],
      "doeltype": [
        "hypertrophy"
      ]
    },
    "type": "afleiding"
  },
  "KRA-27": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "In deze tijd passen minder sets dan ideaal is voor je doel. Je gaat wel vooruit. Met een extra training of langere trainingen gaat het sneller."
    },
    "parameters": {
      "muscleSetsWeekFloor": {
        "band": [
          3,
          6
        ],
        "constante": "MUSCLE_SETS_WEEK_FLOOR",
        "eenheid": "werksets per spiergroep per week",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "strength",
        "hypertrophy"
      ]
    },
    "type": "afleiding"
  },
  "KRA-28": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Met één krachttraining per week houd je je kracht vast, en als beginner word je er ook sterker van. Past er een tweede bij, dan ga je sneller vooruit."
    },
    "parameters": {
      "muscleSetsWeekFloor": {
        "band": [
          1,
          4
        ],
        "constante": "MUSCLE_SETS_WEEK_SUPPORT_FLOOR",
        "eenheid": "werksets per spiergroep per week",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "kracht"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "bewijs"
  },
  "LOP-01": {
    "parameters": {
      "runFallbackLoadPerHour": {
        "band": [
          50,
          90
        ],
        "constante": "RUN_FALLBACK_LOAD_PER_HOUR",
        "eenheid": "belasting per uur zonder hartslag en drempeltempo, voor de factor",
        "waarde": 75
      },
      "runTrimpFactor": {
        "band": [
          1,
          1.5
        ],
        "constante": "RUN_TRIMP_FACTOR",
        "eenheid": "factor op TRIMP of de vaste uurwaarde zonder drempels",
        "waarde": 1.2
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "LOP-02": {
    "parameters": {
      "runWeekGrowthCap": {
        "band": [
          1.05,
          1.3
        ],
        "constante": "RUN_WEEK_GROWTH_CAP",
        "eenheid": "factor op de loopminuten van de referentieweek",
        "waarde": 1.1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-03": {
    "parameters": {
      "runGrowthReferenceWeeks": {
        "band": [
          3,
          6
        ],
        "constante": "RUN_GROWTH_REFERENCE_WEEKS",
        "eenheid": "volle weken terug",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-04": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Deze loop is veel langer dan je langste van de afgelopen maand. Zulke sprongen gaan samen met meer blessures; houd hem korter."
    },
    "parameters": {
      "runSpikeBand": {
        "constante": "RUN_SPIKE_BAND",
        "eenheid": "fractie boven de langste loop, ondergrens per klasse",
        "waarde": {
          "small": 0.1,
          "moderate": 0.3,
          "large": 1
        }
      },
      "runSpikeMinRuns": {
        "band": [
          1,
          5
        ],
        "constante": "RUN_SPIKE_MIN_RUNS",
        "eenheid": "lopen in het venster",
        "waarde": 3
      },
      "runSpikeWindowDays": {
        "band": [
          21,
          42
        ],
        "constante": "RUN_SPIKE_WINDOW_DAYS",
        "eenheid": "dagen terug",
        "waarde": 30
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "LOP-05": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Je loopt deze week duidelijk meer dan je gewend bent. Let op pijntjes en houd de volgende lopen rustig."
    },
    "parameters": {
      "runAcwrBand": {
        "constante": "RUN_ACWR_BAND",
        "eenheid": "verhouding acuut tot chronisch",
        "waarde": {
          "low": 0.8,
          "high": 1.3,
          "crit": 1.5
        }
      },
      "runAcwrMinCtl": {
        "band": [
          3,
          15
        ],
        "constante": "RUN_ACWR_MIN_CTL",
        "eenheid": "loop-CTL waaronder de verhouding niets zegt",
        "waarde": 5
      }
    },
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "LOP-06": {
    "parameters": {
      "runSessionMin": {
        "band": [
          20,
          60
        ],
        "constante": "RUNNING_SESSION_MIN",
        "eenheid": "minuten per loopsessie in het weekbudget",
        "waarde": 45
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-07": {
    "parameters": {
      "runEasyRpeMax": {
        "band": [
          3,
          5
        ],
        "constante": "RUN_EASY_RPE_MAX",
        "eenheid": "RPE op een schaal van 0 tot 10",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "LOP-08": {
    "parameters": {
      "riegelExponent": {
        "band": [
          1.06,
          1.08
        ],
        "constante": "RIEGEL_EXPONENT",
        "eenheid": "exponent in T2 = T1 x (D2 / D1) ^ k",
        "waarde": 1.07
      },
      "runRaceMaxAgeDays": {
        "band": [
          42,
          120
        ],
        "constante": "RUN_RACE_MAX_AGE_DAYS",
        "eenheid": "dagen",
        "waarde": 84
      },
      "runRaceMaxKm": {
        "band": [
          10,
          21.1
        ],
        "constante": "RUN_RACE_MAX_KM",
        "eenheid": "km",
        "waarde": 21.1
      },
      "runRaceMinKm": {
        "band": [
          3,
          10
        ],
        "constante": "RUN_RACE_MIN_KM",
        "eenheid": "km",
        "waarde": 5
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "LOP-09": {
    "parameters": {
      "runEasyMaxShareOfLong": {
        "band": [
          0.6,
          0.95
        ],
        "constante": "RUN_EASY_MAX_SHARE_OF_LONG",
        "eenheid": "fractie van de lange loop, als bovengrens voor de rustige lopen",
        "waarde": 0.8
      },
      "runQualityLongGapDays": {
        "band": [
          1,
          3
        ],
        "constante": "RUN_QUALITY_LONG_GAP_DAYS",
        "eenheid": "dagen tussen kwaliteitsloop en lange loop",
        "waarde": 2
      },
      "runQualityMaxPerWeek": {
        "band": [
          1,
          2
        ],
        "eenheid": "kwaliteitslopen per week",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-10": {
    "parameters": {
      "runDecouplingGood": {
        "band": [
          0.03,
          0.1
        ],
        "constante": "RUN_DECOUPLING_GOOD",
        "eenheid": "fractie efficiëntieverlies tweede tegenover eerste helft",
        "waarde": 0.05
      },
      "runDecouplingMinS": {
        "band": [
          1200,
          3600
        ],
        "constante": "RUN_DECOUPLING_MIN_S",
        "eenheid": "seconden",
        "waarde": 1800
      },
      "runEfTrend": {
        "constante": "RUN_EF_TREND",
        "eenheid": "selectie en vensters van de efficiëntietrend",
        "waarde": {
          "windowDays": 180,
          "minMovingS": 1200,
          "maxClimbMPerKm": 15,
          "maxLthrFrac": 0.9,
          "maxHrMaxFrac": 0.83,
          "rollingDays": 28,
          "trendDays": 56,
          "trendMinN": 5,
          "minN": 3
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-11": {
    "parameters": {
      "runNoviceMaxKm": {
        "band": [
          5,
          50
        ],
        "constante": "RUN_NOVICE_MAX_KM",
        "eenheid": "km in de laatste 12 maanden",
        "waarde": 10
      },
      "runNoviceWindowDays": {
        "band": [
          180,
          365
        ],
        "constante": "RUN_NOVICE_WINDOW_DAYS",
        "eenheid": "dagen terug",
        "waarde": 365
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "definitie"
  },
  "LOP-12": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Lukt een training niet of voel je pijn, herhaal dan deze week. Dat is normaal en kost je niets."
    },
    "parameters": {
      "runWalkAdvanceSessions": {
        "band": [
          2,
          3
        ],
        "constante": "RUN_WALK_ADVANCE_SESSIONS",
        "eenheid": "afgeronde trainingen voor de volgende stap",
        "waarde": 2
      },
      "runWalkDays": {
        "band": [
          1,
          3
        ],
        "constante": "RUN_WALK_DAYS",
        "eenheid": "trainingen per week",
        "waarde": 3
      },
      "runWalkProgram": {
        "constante": "RUN_WALK_PROGRAM",
        "eenheid": "per stap: herhalingen, minuten lopen, minuten wandelen tussen de herhalingen",
        "waarde": [
          {
            "herhalingen": 8,
            "lopen_min": 1,
            "wandelen_min": 1.5
          },
          {
            "herhalingen": 6,
            "lopen_min": 1.5,
            "wandelen_min": 2
          },
          {
            "herhalingen": 5,
            "lopen_min": 2,
            "wandelen_min": 1.5
          },
          {
            "herhalingen": 4,
            "lopen_min": 3,
            "wandelen_min": 1.5
          },
          {
            "herhalingen": 3,
            "lopen_min": 5,
            "wandelen_min": 2.5
          },
          {
            "herhalingen": 2,
            "lopen_min": 8,
            "wandelen_min": 3
          },
          {
            "herhalingen": 2,
            "lopen_min": 10,
            "wandelen_min": 3
          },
          {
            "herhalingen": 1,
            "lopen_min": 20,
            "wandelen_min": 0
          },
          {
            "herhalingen": 1,
            "lopen_min": 25,
            "wandelen_min": 0
          },
          {
            "herhalingen": 1,
            "lopen_min": 30,
            "wandelen_min": 0
          }
        ]
      },
      "runWalkRestDays": {
        "band": [
          1,
          2
        ],
        "constante": "RUN_WALK_REST_DAYS",
        "eenheid": "rustdagen tussen twee trainingen",
        "waarde": 1
      },
      "runWalkWarmupMin": {
        "band": [
          5,
          15
        ],
        "constante": "RUN_WALK_WARMUP_MIN",
        "eenheid": "minuten wandelen voor en na",
        "waarde": 5
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "LOP-13": {
    "parameters": {
      "runContinuousMin": {
        "band": [
          15,
          30
        ],
        "constante": "RUN_CONTINUOUS_MIN",
        "eenheid": "minuten aaneengesloten lopen",
        "waarde": 20
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-14": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Met één loop per week ga je langzaam vooruit. Twee of drie rustige lopen werken beter, maar één mag."
    },
    "parameters": {
      "runDaysAdvised": {
        "band": [
          2,
          4
        ],
        "constante": "RUN_DAYS_ADVISED",
        "eenheid": "loopdagen per week",
        "waarde": 3
      }
    },
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "LOP-15": {
    "parameters": {
      "runExtraDayFraction": {
        "band": [
          0.3,
          1
        ],
        "constante": "RUN_EXTRA_DAY_FRACTION",
        "eenheid": "fractie van de gewone loopduur",
        "waarde": 0.5
      },
      "runExtraDayHoldWeeks": {
        "band": [
          1,
          4
        ],
        "constante": "RUN_EXTRA_DAY_HOLD_WEEKS",
        "eenheid": "weken op hetzelfde weektotaal",
        "waarde": 2
      },
      "runExtraDayMinMinutes": {
        "band": [
          10,
          20
        ],
        "constante": "RUN_EXTRA_DAY_MIN_MINUTES",
        "eenheid": "minuten",
        "waarde": 10
      },
      "runLowVolumeMinutes": {
        "band": [
          30,
          90
        ],
        "constante": "RUN_LOW_VOLUME_MINUTES",
        "eenheid": "loopminuten per week",
        "waarde": 60
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-16": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Je hebt een maand of langer niet gelopen. Je conditie komt sneller terug dan de belastbaarheid van je pezen, dus we beginnen korter dan je gewend was."
    },
    "parameters": {
      "runRestartFraction": {
        "band": [
          0.3,
          0.8
        ],
        "constante": "RUN_RESTART_FRACTION",
        "eenheid": "fractie van de gewone loopduur van voor de pauze",
        "waarde": 0.5
      },
      "runRestartGapDays": {
        "band": [
          21,
          60
        ],
        "constante": "RUN_RESTART_GAP_DAYS",
        "eenheid": "dagen zonder loop",
        "waarde": 30
      },
      "runRestartHoldWeeks": {
        "band": [
          1,
          4
        ],
        "constante": "RUN_RESTART_HOLD_WEEKS",
        "eenheid": "weken gelijk houden",
        "waarde": 2
      },
      "runRestartMaxMinutes": {
        "band": [
          20,
          45
        ],
        "constante": "RUN_RESTART_MAX_MINUTES",
        "eenheid": "minuten",
        "waarde": 30
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-17": {
    "parameters": {
      "runIntensityHoldWeeks": {
        "band": [
          1,
          2
        ],
        "constante": "RUN_INTENSITY_HOLD_WEEKS",
        "eenheid": "weken met gelijke loopminuten bij nieuwe intensiteit",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-18": {
    "parameters": {
      "runFirstInterval": {
        "constante": "RUN_FIRST_INTERVAL",
        "eenheid": "format naar duur van de loop",
        "waarde": {
          "kort": {
            "totMin": 30,
            "herhalingen": 4,
            "werkS": 30,
            "herstelS": 60
          },
          "lang": {
            "herhalingen": 6,
            "werkS": 60,
            "herstelS": 60
          }
        }
      },
      "runFirstIntervalAfterWeeks": {
        "band": [
          3,
          8
        ],
        "constante": "RUN_FIRST_INTERVAL_AFTER_WEEKS",
        "eenheid": "weken aaneengesloten lopen",
        "waarde": 4
      },
      "runFirstIntervalMinDays": {
        "band": [
          2,
          3
        ],
        "constante": "RUN_FIRST_INTERVAL_MIN_DAYS",
        "eenheid": "loopdagen per week",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-19": {
    "parameters": {
      "runQualityKeepWeeks": {
        "band": [
          1,
          3
        ],
        "constante": "RUN_QUALITY_KEEP_WEEKS",
        "eenheid": "zwaarste weken",
        "waarde": 2
      },
      "runQualityMinRuns": {
        "band": [
          2,
          4
        ],
        "constante": "RUN_QUALITY_MIN_RUNS",
        "eenheid": "lopen per week",
        "waarde": 3
      },
      "runQualityMinWeekMinutes": {
        "band": [
          60,
          150
        ],
        "constante": "RUN_QUALITY_MIN_WEEK_MINUTES",
        "eenheid": "loopminuten per week",
        "waarde": 90
      },
      "runQualityWindowWeeks": {
        "band": [
          3,
          8
        ],
        "constante": "RUN_QUALITY_WINDOW_WEEKS",
        "eenheid": "weken terug",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "keuze"
  },
  "LOP-20": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Deze datum is krap voor je huidige langste loop. Je kunt meedoen, maar reken op een rustig tempo of kies een latere datum."
    },
    "parameters": {
      "runDefaultEasyPace": {
        "band": [
          360,
          540
        ],
        "constante": "RUN_DEFAULT_EASY_PACE",
        "eenheid": "seconden per km zolang het rustige tempo onbekend is",
        "waarde": 450
      },
      "runGoalLongRunKm": {
        "constante": "RUN_GOAL_LONG_RUN_KM",
        "eenheid": "km van de langste loop voor de taper",
        "waarde": {
          "5k": 5,
          "10k": 8,
          "half_marathon": 15,
          "marathon": 25
        }
      },
      "runGoalMinWeeks": {
        "constante": "RUN_GOAL_MIN_WEEKS",
        "eenheid": "weken tot het doel",
        "waarde": {
          "5k": 8,
          "10k": 8,
          "half_marathon": 12,
          "marathon": 16
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "LOP-21": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Je had het afgelopen jaar een loopblessure. Dat is de sterkste voorspeller van een nieuwe, dus bouw langzamer op dan het plan toelaat en stop bij pijn."
    },
    "parameters": {
      "runInjuryEasyWeeks": {
        "band": [
          2,
          8
        ],
        "constante": "RUN_INJURY_EASY_WEEKS",
        "eenheid": "weken zonder nieuwe intensiteit",
        "waarde": 4
      },
      "runInjuryWeekGrowth": {
        "band": [
          1,
          1.1
        ],
        "constante": "RUN_INJURY_WEEK_GROWTH",
        "eenheid": "factor op de loopminuten van de referentieweek",
        "waarde": 1.05
      },
      "runInjuryWindowDays": {
        "band": [
          180,
          365
        ],
        "constante": "RUN_INJURY_WINDOW_DAYS",
        "eenheid": "dagen terug",
        "waarde": 365
      }
    },
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "LOP-22": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Je loopt al ongeveer 64 km per week of meer. Het plan houdt dat vast en laat het niet verder groeien, omdat blessures in oudere studies vaker voorkwamen bij lopers met zoveel kilometers. Een harde grens is het niet."
    },
    "parameters": {
      "runGrowthStopKm": {
        "band": [
          50,
          80
        ],
        "constante": "RUN_GROWTH_STOP_KM",
        "eenheid": "km per week waarboven het plan niet meer laat groeien",
        "waarde": 64
      },
      "runOwnDaysMax": {
        "band": [
          5,
          7
        ],
        "constante": "RUN_OWN_DAYS_MAX",
        "eenheid": "loopdagen per week",
        "waarde": 6
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "PER-01": {
    "parameters": {
      "buildMaxWeeksToEvent": {
        "band": [
          6,
          12
        ],
        "constante": "BUILD_MAX_WEEKS_TO_EVENT",
        "eenheid": "weken tot het event",
        "waarde": 8
      },
      "peakMaxWeeksToEvent": {
        "band": [
          3,
          6
        ],
        "constante": "PEAK_MAX_WEEKS_TO_EVENT",
        "eenheid": "weken tot het event",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ],
      "doeltype": [
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "keuze"
  },
  "PER-02": {
    "parameters": {
      "loadWeeksBeforeRecovery": {
        "band": [
          2,
          4
        ],
        "constante": "LOAD_WEEKS_BEFORE_RECOVERY",
        "eenheid": "belastingsweken",
        "waarde": 3
      },
      "minLoadWeeksBetweenRecovery": {
        "band": [
          1,
          3
        ],
        "constante": "MIN_LOAD_WEEKS_BETWEEN_RECOVERY",
        "eenheid": "belastingsweken tussen twee herstelweken",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "type": "afleiding"
  },
  "PER-03": {
    "modifier": {
      "factor": "leeftijd",
      "waarden": [
        "masters_50_59",
        "masters_60_plus"
      ],
      "doel": "PER-02.loadWeeksBeforeRecovery"
    },
    "parameters": {
      "loadWeeksBeforeRecovery": {
        "eenheid": "belastingsweken",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "type": "afleiding"
  },
  "PER-04": {
    "parameters": {
      "recoveryLoadFactor": {
        "band": [
          0.4,
          0.7
        ],
        "constante": "RECOVERY_LOAD_FACTOR",
        "eenheid": "fractie van CTL maal 7",
        "waarde": 0.6
      },
      "recoveryMinutesMaxShare": {
        "band": [
          0.5,
          0.75
        ],
        "constante": "RECOVERY_MINUTES_MAX_SHARE",
        "eenheid": "fractie van de duurminuten van de laatste belastingsweek",
        "waarde": 0.67
      }
    },
    "sterkte": "standaard",
    "type": "afleiding"
  },
  "PER-05": {
    "parameters": {
      "recoveryHitSessions": {
        "band": [
          0,
          1
        ],
        "constante": "RECOVERY_HIT_SESSIONS",
        "eenheid": "korte harde sessies in een herstelweek",
        "waarde": 1
      },
      "recoveryHitWorkMaxShare": {
        "band": [
          0.3,
          0.6
        ],
        "constante": "RECOVERY_HIT_WORK_MAX_SHARE",
        "eenheid": "fractie van de tijd in de doelzone van de laatste harde sessie uit het blok",
        "waarde": 0.5
      }
    },
    "sterkte": "standaard",
    "type": "afleiding"
  },
  "PER-06": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Je belasting stijgt sneller dan 6 CTL-punten per week. Dat is een ervaringsgrens, geen harde wet, maar houd een stijging daarboven niet langer dan een paar weken vol."
    },
    "parameters": {
      "phaseRampCtl": {
        "constante": "PHASE_RAMP_CTL",
        "eenheid": "CTL-punten per week per fase",
        "waarde": {
          "base": 6,
          "build": 7,
          "peak": 4
        }
      },
      "rampCapCtlPerWeek": {
        "band": [
          3,
          8
        ],
        "constante": "RAMP_CAP_CTL_PER_WEEK",
        "eenheid": "CTL-punten per week",
        "waarde": 6
      },
      "weekTargetFloorTss": {
        "band": [
          0,
          100
        ],
        "constante": "WEEK_TARGET_FLOOR_TSS",
        "eenheid": "TSS per week",
        "waarde": 50
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ]
    },
    "type": "afleiding"
  },
  "PER-07": {
    "parameters": {
      "rampCapCtlPerWeek": {
        "band": [
          3,
          8
        ],
        "constante": "NOVICE_RAMP_CAP_CTL_PER_WEEK",
        "eenheid": "CTL-punten per week",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ],
      "niveau": [
        "novice"
      ]
    },
    "type": "keuze"
  },
  "PER-08": {
    "modifier": {
      "factor": "leeftijd",
      "waarden": [
        "masters_50_59",
        "masters_60_plus"
      ],
      "doel": "PER-06.rampCapCtlPerWeek"
    },
    "parameters": {
      "rampCapCtlPerWeek": {
        "eenheid": "CTL-punten per week",
        "waarde": 4
      }
    },
    "sterkte": "standaard",
    "type": "afleiding"
  },
  "PER-09": {
    "parameters": {
      "goalRampMultiplier": {
        "constante": "GOAL_RAMP_MULTIPLIER",
        "eenheid": "vermenigvuldiger op het opbouwtempo per doeltype",
        "waarde": {
          "event": 1,
          "base": 1,
          "ftp": 0.9,
          "vo2max": 0.85,
          "fatloss": 0.8,
          "maintenance": 0,
          "strength": 0,
          "hypertrophy": 0
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance"
      ]
    },
    "type": "keuze"
  },
  "PER-10": {
    "parameters": {
      "rollingBlockWeeks": {
        "band": [
          8,
          16
        ],
        "constante": "ROLLING_BLOCK_WEEKS",
        "eenheid": "weken",
        "waarde": 12
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance"
      ]
    },
    "type": "keuze"
  },
  "PER-11": {
    "parameters": {},
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "PER-12": {
    "parameters": {
      "levelCtlBounds": {
        "constante": "LEVEL_CTL_BOUNDS",
        "eenheid": "CTL-grenzen per discipline",
        "waarde": {
          "cycling": {
            "novice": 40,
            "intermediate": 70,
            "advanced": 100
          },
          "running": {
            "novice": 20,
            "intermediate": 40,
            "advanced": 60
          }
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PER-13": {
    "parameters": {
      "levelMinHistoryDays": {
        "band": [
          42,
          126
        ],
        "constante": "LEVEL_MIN_HISTORY_DAYS",
        "eenheid": "dagen",
        "waarde": 84
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "PER-14": {
    "parameters": {
      "timeBudgetHighMinHours": {
        "band": [
          10,
          15
        ],
        "constante": "TIME_BUDGET_HIGH_MIN_HOURS",
        "eenheid": "uur per week",
        "waarde": 12
      },
      "timeBudgetModerateMinHours": {
        "band": [
          4,
          8
        ],
        "constante": "TIME_BUDGET_MODERATE_MIN_HOURS",
        "eenheid": "uur per week",
        "waarde": 6
      }
    },
    "sterkte": "standaard",
    "type": "keuze"
  },
  "PER-15": {
    "parameters": {},
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "PER-16": {
    "parameters": {
      "distBase": {
        "constante": "DIST_BASE",
        "eenheid": "aandeel van de weekbelasting per band",
        "waarde": {
          "polarized": {
            "low": 0.8,
            "mid": 0.05,
            "high": 0.15
          },
          "pyramidal": {
            "low": 0.75,
            "mid": 0.2,
            "high": 0.05
          },
          "sweetspot": {
            "low": 0.55,
            "mid": 0.35,
            "high": 0.1
          }
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "PER-17": {
    "parameters": {
      "pyramidalPhaseDist": {
        "constante": "PYRAMIDAL_PHASE_DIST",
        "eenheid": "aandeel van de weekbelasting per band per fase",
        "waarde": {
          "base": {
            "low": 0.8,
            "mid": 0.15,
            "high": 0.05
          },
          "build": {
            "low": 0.75,
            "mid": 0.2,
            "high": 0.05
          },
          "peak": {
            "low": 0.65,
            "mid": 0.2,
            "high": 0.15
          }
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PER-18": {
    "parameters": {
      "goalDistShift": {
        "constante": "GOAL_DIST_SHIFT",
        "eenheid": "verschuiving van het aandeel per band per doeltype",
        "waarde": {
          "event": {
            "low": 0,
            "mid": 0,
            "high": 0
          },
          "base": {
            "low": 0.05,
            "mid": 0,
            "high": -0.05
          },
          "ftp": {
            "low": -0.1,
            "mid": 0.15,
            "high": -0.05
          },
          "vo2max": {
            "low": -0.05,
            "mid": -0.05,
            "high": 0.1
          },
          "fatloss": {
            "low": 0.08,
            "mid": -0.05,
            "high": -0.03
          },
          "maintenance": {
            "low": 0,
            "mid": 0,
            "high": 0
          },
          "strength": {
            "low": 0,
            "mid": 0,
            "high": 0
          },
          "hypertrophy": {
            "low": 0,
            "mid": 0,
            "high": 0
          }
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance"
      ]
    },
    "type": "keuze"
  },
  "PER-19": {
    "parameters": {
      "fatlossTriggerKg": {
        "band": [
          0.5,
          3
        ],
        "constante": "FATLOSS_TRIGGER_KG",
        "eenheid": "kg boven het streefgewicht",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "type": "keuze"
  },
  "PER-20": {
    "parameters": {
      "maintenanceMaxSessions": {
        "band": [
          2,
          4
        ],
        "constante": "MAINTENANCE_MAX_SESSIONS",
        "eenheid": "sessies per week",
        "waarde": 3
      },
      "maintenanceMinSessions": {
        "band": [
          2,
          3
        ],
        "constante": "MAINTENANCE_MIN_SESSIONS",
        "eenheid": "sessies per week",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets"
      ],
      "doeltype": [
        "maintenance"
      ]
    },
    "type": "bewijs"
  },
  "PER-21": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "In een onderhoudsperiode houd je kracht vast met één sessie per week en lopen met twee, zolang je de zwaarte en het tempo niet verlaagt. Vanaf ongeveer 60 jaar zijn twee krachtsessies nodig."
    },
    "parameters": {},
    "sterkte": "advies",
    "toepassing": {
      "discipline": [
        "loop",
        "kracht"
      ],
      "doeltype": [
        "maintenance"
      ]
    },
    "type": "bewijs"
  },
  "PER-22": {
    "parameters": {
      "baseAccents": {
        "constante": "BASE_ACCENTS",
        "eenheid": "accent per blok in de basisfase van een wedstrijddoel, teruggeteld vanaf de opbouwfase; eerdere blokken houden het eerste accent",
        "waarde": {
          "fiets": [
            "sweetspot",
            "threshold"
          ],
          "loop": [
            "threshold"
          ]
        }
      },
      "goalAccents": {
        "constante": "GOAL_ACCENTS",
        "eenheid": "accent per opeenvolgend blok bij een doel zonder wedstrijd; na het laatste begint de reeks opnieuw",
        "waarde": {
          "base": [],
          "ftp": [
            "sweetspot",
            "threshold"
          ],
          "vo2max": [
            "vo2max"
          ],
          "maintenance": [
            "sweetspot"
          ],
          "fatloss": []
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ],
      "doeltype": [
        "base",
        "ftp",
        "vo2max",
        "fatloss",
        "maintenance",
        "short_steady",
        "threshold_steady",
        "variable",
        "long_steady",
        "run_short",
        "run_threshold",
        "run_long"
      ]
    },
    "type": "keuze"
  },
  "PER-23": {
    "parameters": {
      "hitSessionTss": {
        "band": [
          50,
          100
        ],
        "constante": "HIT_SESSION_TSS",
        "eenheid": "TSS per harde sessie",
        "waarde": 70
      },
      "maintenanceHitSessions": {
        "band": [
          1,
          2
        ],
        "constante": "MAINTENANCE_HIT_SESSIONS",
        "eenheid": "sessies per week",
        "waarde": 2
      },
      "maxHitSessionsPerWeek": {
        "band": [
          1,
          3
        ],
        "constante": "MAX_HIT_SESSIONS_PER_WEEK",
        "eenheid": "sessies per week",
        "waarde": 3
      },
      "minHoursBetweenHit": {
        "band": [
          24,
          72
        ],
        "constante": "MIN_HOURS_BETWEEN_HIT",
        "eenheid": "uur",
        "waarde": 48
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "PER-24": {
    "parameters": {
      "mainSportWeeks": {
        "band": [
          6,
          26
        ],
        "constante": "MAIN_SPORT_WEEKS",
        "eenheid": "weken terug",
        "waarde": 12
      }
    },
    "sterkte": "standaard",
    "type": "keuze"
  },
  "PER-25": {
    "parameters": {
      "goalPriorityWindowDays": {
        "band": [
          14,
          56
        ],
        "constante": "GOAL_PRIORITY_WINDOW_DAYS",
        "eenheid": "dagen",
        "waarde": 28
      }
    },
    "sterkte": "standaard",
    "type": "keuze"
  },
  "PER-26": {
    "parameters": {
      "longRideGrowth": {
        "band": [
          0.05,
          0.2
        ],
        "constante": "LONG_RIDE_GROWTH",
        "eenheid": "fractie per belastingsweek boven de langste rit van de laatste 30 dagen, boven niveau novice",
        "waarde": 0.1
      },
      "longRideGrowthMinMinutes": {
        "band": [
          5,
          20
        ],
        "constante": "LONG_RIDE_GROWTH_MIN_MINUTES",
        "eenheid": "minuten per belastingsweek die de lange rit minstens mag groeien",
        "waarde": 10
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PER-27": {
    "parameters": {
      "fixedHardMinIF": {
        "band": [
          0.7,
          0.85
        ],
        "constante": "FIXED_HARD_MIN_IF",
        "eenheid": "IF (NP/FTP, uit de belasting per uur)",
        "waarde": 0.76
      },
      "fixedHardMinIFRunning": {
        "band": [
          0.78,
          0.9
        ],
        "constante": "FIXED_HARD_MIN_IF_RUNNING",
        "eenheid": "IF (NGP/drempeltempo, uit de belasting per uur)",
        "waarde": 0.83
      },
      "fixedLongMinCycling": {
        "band": [
          90,
          180
        ],
        "constante": "FIXED_LONG_MIN_CYCLING",
        "eenheid": "minuten",
        "waarde": 120
      },
      "fixedLongMinRunning": {
        "band": [
          60,
          120
        ],
        "constante": "FIXED_LONG_MIN_RUNNING",
        "eenheid": "minuten",
        "waarde": 75
      },
      "fixedRoleMinDurationFrac": {
        "band": [
          0.4,
          0.8
        ],
        "constante": "FIXED_ROLE_MIN_DURATION_FRAC",
        "eenheid": "fractie van de geplande duur",
        "waarde": 0.5
      },
      "fixedRoleMinRides": {
        "band": [
          2,
          4
        ],
        "constante": "FIXED_ROLE_MIN_RIDES",
        "eenheid": "ritten",
        "waarde": 2
      },
      "fixedRoleWindowDays": {
        "band": [
          28,
          84
        ],
        "constante": "FIXED_ROLE_WINDOW_DAYS",
        "eenheid": "dagen",
        "waarde": 42
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PER-28": {
    "parameters": {
      "execCompleteFrac": {
        "band": [
          0.8,
          1
        ],
        "constante": "EXEC_COMPLETE_FRAC",
        "eenheid": "fractie herhalingen binnen bereik",
        "waarde": 0.9
      },
      "execPartialFrac": {
        "band": [
          0.3,
          0.7
        ],
        "constante": "EXEC_PARTIAL_FRAC",
        "eenheid": "fractie herhalingen binnen bereik",
        "waarde": 0.5
      },
      "execRepTolerance": {
        "band": [
          0.01,
          0.06
        ],
        "constante": "EXEC_REP_TOLERANCE",
        "eenheid": "fractie onder de ondergrens van het doelbereik",
        "waarde": 0.03
      },
      "expectedRpe": {
        "constante": "EXPECTED_RPE",
        "eenheid": "verwachte sessie-RPE (1-10) per energiesysteem",
        "waarde": {
          "herstel": 2,
          "duur": 3,
          "tempo": 5,
          "sweetspot": 6,
          "drempel": 7,
          "vo2max": 8,
          "anaeroob": 9
        }
      },
      "progressionDetrainDays": {
        "band": [
          10,
          28
        ],
        "constante": "PROGRESSION_DETRAIN_DAYS",
        "eenheid": "dagen zonder sessie in het energiesysteem",
        "waarde": 14
      },
      "readinessLighterBelow": {
        "band": [
          40,
          60
        ],
        "constante": "READINESS_LIGHTER_BELOW",
        "eenheid": "readinessscore (0-100)",
        "waarde": 50
      },
      "rpeHighMargin": {
        "band": [
          1,
          3
        ],
        "constante": "RPE_HIGH_MARGIN",
        "eenheid": "RPE-punten boven de verwachte RPE",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PER-29": {
    "parameters": {
      "defaultBudgetMargin": {
        "band": [
          1,
          1.2
        ],
        "constante": "DEFAULT_BUDGET_MARGIN",
        "eenheid": "factor op het gemiddelde aantal duururen",
        "waarde": 1.1
      },
      "defaultBudgetWeeks": {
        "band": [
          4,
          12
        ],
        "constante": "DEFAULT_BUDGET_WEEKS",
        "eenheid": "volle weken terug",
        "waarde": 8
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PER-30": {
    "atleetmelding": {
      "niveau": "waarschuwing",
      "tekst": "Een marathon als B- of C-doel geeft zeven rustige dagen en onderbreekt in de praktijk het blok."
    },
    "parameters": {
      "recoveryBands": {
        "constante": "RECOVERY_BANDS",
        "eenheid": "dagen na de (laatste) wedstrijddag; maxMin = bovengrens verwachte duur per dag in minuten, null = open",
        "waarde": {
          "running": [
            {
              "maxMin": 30,
              "noRunDays": 0,
              "easyDays": 2
            },
            {
              "maxMin": 75,
              "noRunDays": 1,
              "easyDays": 3
            },
            {
              "maxMin": 150,
              "noRunDays": 2,
              "easyDays": 4
            },
            {
              "maxMin": null,
              "noRunDays": 3,
              "easyDays": 7
            }
          ],
          "cycling": [
            {
              "maxMin": 150,
              "noRunDays": 0,
              "easyDays": 1
            },
            {
              "maxMin": null,
              "noRunDays": 0,
              "easyDays": 2
            }
          ],
          "downhillExtraDays": 1,
          "multiDayExtraEasyDays": 1,
          "fallbackEasyDays": 1,
          "presetMinutes": {
            "5k": 25,
            "10k": 50,
            "half_marathon": 110,
            "marathon": 240,
            "trail": 180
          }
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "PER-31": {
    "parameters": {
      "intensityHardHitSessions": {
        "band": [
          2,
          3
        ],
        "constante": "INTENSITY_HARD_HIT_SESSIONS",
        "eenheid": "harde sessies per week",
        "waarde": 2
      },
      "intensityHardMinRides": {
        "band": [
          3,
          5
        ],
        "constante": "INTENSITY_HARD_MIN_RIDES",
        "eenheid": "ritten per week",
        "waarde": 4
      },
      "intensityNormalHitSessions": {
        "band": [
          1,
          1
        ],
        "constante": "INTENSITY_NORMAL_HIT_SESSIONS",
        "eenheid": "harde sessies per week",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PER-32": {
    "parameters": {},
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PLA-01": {
    "parameters": {},
    "sterkte": "standaard",
    "type": "keuze"
  },
  "PLA-02": {
    "parameters": {
      "planRestartStepsBack": {
        "band": [
          0,
          2
        ],
        "constante": "PLAN_RESTART_STEPS_BACK",
        "eenheid": "stappen onder de laatst gehaalde stap",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "type": "keuze"
  },
  "PLA-03": {
    "parameters": {
      "hardSessionsMaxWeekShare": {
        "band": [
          0.4,
          0.6
        ],
        "constante": "HARD_SESSIONS_MAX_WEEK_SHARE",
        "eenheid": "fractie van het fietsweekdoel dat de harde ritten samen hoogstens innemen, bij twee of meer ritten",
        "waarde": 0.5
      },
      "planStepMaxPerWeek": {
        "constante": "PLAN_STEP_MAX_PER_WEEK",
        "eenheid": "stappen per belastingsweek",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PLA-04": {
    "engine_volgt": "PLA3",
    "parameters": {
      "missedSessionMaxDaysChanged": {
        "band": [
          1,
          3
        ],
        "constante": "MISSED_SESSION_MAX_DAYS_CHANGED",
        "eenheid": "dagen die door één gemiste training veranderen",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PLA-05": {
    "engine_volgt": "PLA3",
    "parameters": {
      "missedWeekLongFactor": {
        "band": [
          0.6,
          0.9
        ],
        "constante": "MISSED_WEEK_LONG_FACTOR",
        "eenheid": "fractie van de laatste lange sessie",
        "waarde": 0.75
      },
      "missedWeekMinDays": {
        "band": [
          5,
          10
        ],
        "constante": "MISSED_WEEK_MIN_DAYS",
        "eenheid": "dagen zonder training",
        "waarde": 7
      },
      "missedWeekStepsBack": {
        "band": [
          1,
          2
        ],
        "constante": "MISSED_WEEK_STEPS_BACK",
        "eenheid": "stappen terug",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "afleiding"
  },
  "PLA-06": {
    "engine_volgt": "PLA3",
    "parameters": {
      "poorRecoveryDays": {
        "band": [
          2,
          5
        ],
        "constante": "POOR_RECOVERY_DAYS",
        "eenheid": "dagen met slecht herstel",
        "waarde": 3
      },
      "poorRecoveryWindowDays": {
        "band": [
          5,
          10
        ],
        "constante": "POOR_RECOVERY_WINDOW_DAYS",
        "eenheid": "dagen terug",
        "waarde": 7
      }
    },
    "sterkte": "standaard",
    "type": "afleiding"
  },
  "PLA-07": {
    "engine_volgt": "PLA3",
    "parameters": {
      "planFixedWeeks": {
        "band": [
          1,
          3
        ],
        "constante": "PLAN_FIXED_WEEKS",
        "eenheid": "weken, inclusief de lopende",
        "waarde": 2
      }
    },
    "sterkte": "standaard",
    "type": "keuze"
  },
  "PLA-08": {
    "engine_volgt": "PLA3",
    "parameters": {},
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "PLA-09": {
    "engine_volgt": "PLA3",
    "parameters": {},
    "sterkte": "standaard",
    "type": "keuze"
  },
  "VOE-01": {
    "parameters": {
      "dayCarbGPerKg": {
        "constante": "FUEL_DAY_CARB_G_PER_KG",
        "eenheid": "g koolhydraat per kg lichaamsgewicht per dag, [onder, boven] per dagklasse",
        "waarde": {
          "licht": [
            3,
            5
          ],
          "matig": [
            5,
            7
          ],
          "zwaar": [
            6,
            10
          ]
        }
      }
    },
    "sterkte": "standaard",
    "type": "bewijs"
  },
  "VOE-02": {
    "parameters": {
      "dayHeavyMin": {
        "band": [
          60,
          120
        ],
        "constante": "FUEL_DAY_HEAVY_MIN",
        "eenheid": "minuten duurtraining per dag",
        "waarde": 90
      },
      "dayModerateMin": {
        "band": [
          30,
          60
        ],
        "constante": "FUEL_DAY_MODERATE_MIN",
        "eenheid": "minuten duurtraining per dag",
        "waarde": 45
      }
    },
    "sterkte": "standaard",
    "type": "keuze"
  },
  "VOE-03": {
    "parameters": {
      "cyclingKcalPerKj": {
        "band": [
          0.9,
          1.2
        ],
        "constante": "CYCLING_KCAL_PER_KJ",
        "eenheid": "kcal verbruik per kJ mechanische arbeid",
        "waarde": 1
      },
      "runKcalPerKgKm": {
        "band": [
          0.9,
          1.1
        ],
        "constante": "RUN_KCAL_PER_KG_KM",
        "eenheid": "kcal per kg lichaamsgewicht per km",
        "waarde": 1
      }
    },
    "sterkte": "standaard",
    "type": "afleiding"
  },
  "VOE-04": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Je kcal-doel op trainingsdagen is voorlopig je eigen doel plus de helft van het geschatte sessieverbruik. Zodra er drie weken gelogd en gewogen is, rekent PeakForm het doel uit je trend."
    },
    "parameters": {
      "trainingDayExtraKcalFraction": {
        "band": [
          0,
          1
        ],
        "constante": "TRAINING_DAY_EXTRA_KCAL_FRACTION",
        "eenheid": "fractie van het geschatte sessieverbruik",
        "waarde": 0.5
      }
    },
    "sterkte": "standaard",
    "type": "keuze"
  },
  "VOE-05": {
    "parameters": {
      "lightMaxMin": {
        "band": [
          60,
          120
        ],
        "constante": "FUEL_LIGHT_MAX_MIN",
        "eenheid": "minuten",
        "waarde": 90
      },
      "longMinMin": {
        "band": [
          120,
          180
        ],
        "constante": "FUEL_LONG_MIN",
        "eenheid": "minuten",
        "waarde": 150
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  },
  "VOE-06": {
    "parameters": {
      "preGPerKgPerH": {
        "band": [
          0.75,
          1
        ],
        "constante": "FUEL_PRE_G_PER_KG_PER_H",
        "eenheid": "g koolhydraat per kg per uur voor de start",
        "waarde": 1
      },
      "preMinDurationMin": {
        "band": [
          45,
          90
        ],
        "constante": "FUEL_PRE_MIN_DURATION",
        "eenheid": "minuten sessieduur",
        "waarde": 60
      },
      "preSnackGPerKg": {
        "band": [
          0.5,
          1
        ],
        "constante": "FUEL_PRE_SNACK_G_PER_KG",
        "eenheid": "g koolhydraat per kg",
        "waarde": 0.75
      },
      "preWindowH": {
        "constante": "FUEL_PRE_WINDOW_H",
        "eenheid": "uren voor de start",
        "waarde": {
          "min": 1,
          "max": 4
        }
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "VOE-07": {
    "atleetmelding": {
      "niveau": "info",
      "tekst": "Meer dan 90 g per uur vraagt gerichte darmtraining en zit niet in het standaardadvies."
    },
    "parameters": {
      "duringBands": {
        "constante": "FUEL_DURING_BANDS",
        "eenheid": "g koolhydraat per uur naar sessieduur; maxMin = bovengrens in minuten, null = open",
        "waarde": [
          {
            "maxMin": 45,
            "gPerH": [
              0,
              0
            ]
          },
          {
            "maxMin": 75,
            "gPerH": [
              0,
              30
            ],
            "alleenKwaliteit": true
          },
          {
            "maxMin": 150,
            "gPerH": [
              30,
              60
            ]
          },
          {
            "maxMin": null,
            "gPerH": [
              60,
              90
            ]
          }
        ]
      },
      "duringStartMin": {
        "band": [
          15,
          45
        ],
        "constante": "FUEL_DURING_START_MIN",
        "eenheid": "minuten na de start",
        "waarde": 30
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "VOE-08": {
    "parameters": {
      "fluidMlPerH": {
        "constante": "FUEL_FLUID_ML_PER_H",
        "eenheid": "ml per uur",
        "waarde": [
          400,
          800
        ]
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "VOE-09": {
    "parameters": {
      "postMomentMaxH": {
        "band": [
          1,
          3
        ],
        "constante": "FUEL_POST_MOMENT_MAX_H",
        "eenheid": "uren na het einde van de sessie",
        "waarde": 2
      },
      "postProteinGPerKg": {
        "band": [
          0.25,
          0.4
        ],
        "constante": "FUEL_POST_PROTEIN_G_PER_KG",
        "eenheid": "g eiwit per kg",
        "waarde": 0.3
      },
      "postProteinStrengthGPerKg": {
        "band": [
          0.3,
          0.5
        ],
        "constante": "FUEL_POST_PROTEIN_STRENGTH_G_PER_KG",
        "eenheid": "g eiwit per kg",
        "waarde": 0.4
      }
    },
    "sterkte": "standaard",
    "type": "bewijs"
  },
  "VOE-10": {
    "parameters": {
      "refuelGPerKgPerH": {
        "band": [
          1,
          1.2
        ],
        "constante": "FUEL_REFUEL_G_PER_KG_PER_H",
        "eenheid": "g koolhydraat per kg per uur",
        "waarde": 1
      },
      "refuelHours": {
        "band": [
          2,
          4
        ],
        "constante": "FUEL_REFUEL_HOURS",
        "eenheid": "uren",
        "waarde": 4
      },
      "refuelWindowH": {
        "band": [
          6,
          12
        ],
        "constante": "FUEL_REFUEL_WINDOW_H",
        "eenheid": "uren tot de volgende kwaliteitssessie",
        "waarde": 8
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "bewijs"
  },
  "VOE-11": {
    "parameters": {
      "bedtimeCaseinG": {
        "band": [
          30,
          40
        ],
        "constante": "FUEL_BEDTIME_CASEIN_G",
        "eenheid": "g caseine",
        "waarde": 40
      }
    },
    "sterkte": "standaard",
    "type": "bewijs"
  },
  "VOE-12": {
    "parameters": {
      "duringMomentMinMin": {
        "band": [
          60,
          90
        ],
        "constante": "FUEL_DURING_MOMENT_MIN",
        "eenheid": "minuten sessieduur",
        "waarde": 75
      }
    },
    "sterkte": "standaard",
    "toepassing": {
      "discipline": [
        "fiets",
        "loop"
      ]
    },
    "type": "keuze"
  }
};

module.exports = Object.freeze({ ...CONSTANTEN, CANON_REGELS: Object.freeze(CANON_REGELS) });
