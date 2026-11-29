// CCS (CIF Central Coast Section) football programs used by the league.
// `maxpreps` is the school's MaxPreps path, the part of the URL between
// "https://www.maxpreps.com" and "football/". Check each one in a browser and
// fix it if it's wrong; scripts/maxpreps_sync.py reads this file.
// `strength` (1-10) is used only to generate SAMPLE data.
window.CCS_SCHOOLS = [
  { "id": "si",   "name": "St. Ignatius",            "short": "SI",   "mascot": "Wildcats",       "city": "San Francisco", "league": "WCAL", "color": "#c8102e", "strength": 7, "maxpreps": "/ca/san-francisco/st-ignatius-wildcats/" },
  { "id": "rio",  "name": "Archbishop Riordan",      "short": "RIO",  "mascot": "Crusaders",      "city": "San Francisco", "league": "WCAL", "color": "#862633", "strength": 9, "maxpreps": "/ca/san-francisco/archbishop-riordan-crusaders/" },
  { "id": "ser",  "name": "Junipero Serra",          "short": "SER",  "mascot": "Padres",         "city": "San Mateo",     "league": "WCAL", "color": "#003da5", "strength": 9, "maxpreps": "/ca/san-mateo/junipero-serra-padres/" },
  { "id": "bell", "name": "Bellarmine",              "short": "BELL", "mascot": "Bells",          "city": "San Jose",      "league": "WCAL", "color": "#0c2340", "strength": 7, "maxpreps": "/ca/san-jose/bellarmine-college-prep-bells/" },
  { "id": "mit",  "name": "Archbishop Mitty",        "short": "MIT",  "mascot": "Monarchs",       "city": "San Jose",      "league": "WCAL", "color": "#00205b", "strength": 6, "maxpreps": "/ca/san-jose/archbishop-mitty-monarchs/" },
  { "id": "vc",   "name": "Valley Christian",        "short": "VC",   "mascot": "Warriors",       "city": "San Jose",      "league": "WCAL", "color": "#002f6c", "strength": 8, "maxpreps": "/ca/san-jose/valley-christian-warriors/" },
  { "id": "sf",   "name": "St. Francis",             "short": "SF",   "mascot": "Lancers",        "city": "Mountain View", "league": "WCAL", "color": "#7a1712", "strength": 8, "maxpreps": "/ca/mountain-view/st-francis-lancers/" },
  { "id": "shc",  "name": "Sacred Heart Cathedral",  "short": "SHC",  "mascot": "Fightin' Irish", "city": "San Francisco", "league": "WCAL", "color": "#006747", "strength": 5, "maxpreps": "/ca/san-francisco/sacred-heart-cathedral-fightin-irish/" },
  { "id": "pal",  "name": "Palma",                   "short": "PAL",  "mascot": "Chieftains",     "city": "Salinas",       "league": "PCAL", "color": "#00205b", "strength": 7, "maxpreps": "/ca/salinas/palma-chieftains/" },
  { "id": "lg",   "name": "Los Gatos",               "short": "LG",   "mascot": "Wildcats",       "city": "Los Gatos",     "league": "SCVAL", "color": "#f2a900", "strength": 6, "maxpreps": "/ca/los-gatos/los-gatos-wildcats/" },
  { "id": "ma",   "name": "Menlo-Atherton",          "short": "M-A",  "mascot": "Bears",          "city": "Atherton",      "league": "PAL",  "color": "#7d2248", "strength": 6, "maxpreps": "/ca/atherton/menlo-atherton-bears/" },
  { "id": "wil",  "name": "Wilcox",                  "short": "WIL",  "mascot": "Chargers",       "city": "Santa Clara",   "league": "SCVAL", "color": "#00843d", "strength": 5, "maxpreps": "/ca/santa-clara/wilcox-chargers/" },
  { "id": "mil",  "name": "Milpitas",                "short": "MIL",  "mascot": "Trojans",        "city": "Milpitas",      "league": "BVAL", "color": "#003087", "strength": 5, "maxpreps": "/ca/milpitas/milpitas-trojans/" },
  { "id": "apt",  "name": "Aptos",                   "short": "APT",  "mascot": "Mariners",       "city": "Aptos",         "league": "SCCAL", "color": "#00338d", "strength": 6, "maxpreps": "/ca/aptos/aptos-mariners/" },
  { "id": "lo",   "name": "Live Oak",                "short": "LO",   "mascot": "Acorns",         "city": "Morgan Hill",   "league": "BVAL", "color": "#006341", "strength": 5, "maxpreps": "/ca/morgan-hill/live-oak-acorns/" },
  { "id": "sal",  "name": "Salinas",                 "short": "SAL",  "mascot": "Cowboys",        "city": "Salinas",       "league": "PCAL", "color": "#ffb81c", "strength": 5, "maxpreps": "/ca/salinas/salinas-cowboys/" }
];
