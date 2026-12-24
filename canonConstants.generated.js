'use strict';
// GEGENEREERD door canonRegister.js uit docs/canon/. Niet met de hand wijzigen:
// pas het register aan en draai `npm run canon:gen`. De testsuite faalt als dit
// bestand afwijkt van het register.
//
// Exporteert elke registerparameter met een constante als eigen naam, plus
// CANON_REGELS met per regel-ID de sterkte, parameters (met band voor de
// leerlaag), toepassingsgebied, modifier en atleetmelding.

const CONSTANTEN = {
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
    }
  },
  "GOAL_PRIORITY_WINDOW_DAYS": 28,
  "GOAL_RAMP_MULTIPLIER": {
    "event": 1,
    "base": 1,
    "ftp": 0.9,
    "vo2max": 0.85,
    "fatloss": 0.8,
    "maintenance": 0
  },
  "HIT_SESSION_TSS": 70,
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
  "LOAD_WEEKS_BEFORE_RECOVERY": 3,
  "LONGEST_DAY_LOAD_SHARE": 0.35,
  "MAINTENANCE_HIT_SESSIONS": 2,
  "MAINTENANCE_MAX_SESSIONS": 3,
  "MAINTENANCE_MIN_SESSIONS": 2,
  "MAIN_SPORT_WEEKS": 12,
  "MAX_HIT_SESSIONS_PER_WEEK": 3,
  "MIN_HOURS_BETWEEN_HIT": 48,
  "NOVICE_RAMP_CAP_CTL_PER_WEEK": 4,
  "OTHER_DAY_MAX_LOAD_SHARE": 0.2,
  "PEAK_MAX_WEEKS_TO_EVENT": 4,
  "PHASE_RAMP_CTL": {
    "base": 6,
    "build": 7,
    "peak": 4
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
  "RECOVERY_LOAD_FACTOR": 0.6,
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
  "RUN_INJURY_EASY_WEEKS": 4,
  "RUN_INJURY_WEEK_GROWTH": 1.05,
  "RUN_INTENSITY_HOLD_WEEKS": 1,
  "RUN_KCAL_PER_KG_KM": 1,
  "RUN_LOW_VOLUME_MINUTES": 60,
  "RUN_NOVICE_MAX_KM": 10,
  "RUN_NOVICE_WINDOW_DAYS": 365,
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
  "TIME_BUDGET_HIGH_MIN_HOURS": 12,
  "TIME_BUDGET_MODERATE_MIN_HOURS": 6,
  "TRAINING_DAY_EXTRA_KCAL_FRACTION": 0.5,
  "WEEK_TARGET_FLOOR_TSS": 50
};

const CANON_REGELS = {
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
    "parameters": {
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
    "engine_volgt": "CAN09a",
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
    "engine_volgt": "CAN09a",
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
      }
    },
    "sterkte": "standaard",
    "type": "afleiding"
  },
  "PER-05": {
    "parameters": {},
    "sterkte": "standaard",
    "type": "keuze"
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
          "maintenance": 0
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
    "parameters": {},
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
      "longestDayLoadShare": {
        "band": [
          0.25,
          0.45
        ],
        "constante": "LONGEST_DAY_LOAD_SHARE",
        "eenheid": "fractie van het weekdoel",
        "waarde": 0.35
      },
      "otherDayMaxLoadShare": {
        "band": [
          0.15,
          0.3
        ],
        "constante": "OTHER_DAY_MAX_LOAD_SHARE",
        "eenheid": "fractie van het weekdoel",
        "waarde": 0.2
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
