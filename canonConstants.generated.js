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
  "ROLLING_BLOCK_WEEKS": 12,
  "RPE_HIGH_MARGIN": 1,
  "TIME_BUDGET_HIGH_MIN_HOURS": 12,
  "TIME_BUDGET_MODERATE_MIN_HOURS": 6,
  "WEEK_TARGET_FLOOR_TSS": 50
};

const CANON_REGELS = {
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
    "parameters": {},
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
  }
};

module.exports = Object.freeze({ ...CONSTANTEN, CANON_REGELS: Object.freeze(CANON_REGELS) });
