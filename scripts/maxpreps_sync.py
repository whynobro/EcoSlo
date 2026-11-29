#!/usr/bin/env python3
"""Build data/league-data.json for the fantasy app from MaxPreps.

MaxPreps team pages show SEASON-TO-DATE stats. To get per-week fantasy
stats, run this once per week after that week's games are posted:

    python3 scripts/maxpreps_sync.py --week 3

It saves a snapshot of everyone's season totals for that week to
data/snapshots/week-03.json. Week 3 stats are then (week-3 totals) minus
(week-2 totals). If you start mid-season, the first snapshot's totals count
as that week's stats; use --spread to split them evenly over the games
played instead.

If MaxPreps blocks automated requests, save each school's pages from your
browser (File > Save Page As, "HTML only") as
    <dir>/<school id>/roster.html, stats.html, schedule.html
and run with --from-html <dir>. School ids are in js/schools.js.

Final scores: the script reads them from each school's schedule page. To
fix or add any, list them in data/manual-games.csv with the columns
    week,home,away,home_score,away_score
using school ids. Rows there override what was scraped.

Only the Python standard library is needed. MaxPreps changes its markup now
and then; the table parsing goes by column headers, so check the output
(the script prints counts per school) and adjust HEADER_ALIASES if needed.
"""
import argparse
import csv
import datetime as dt
import html
import json
import os
import re
import sys
import time
import urllib.request
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
SNAP_DIR = os.path.join(DATA, "snapshots")
BASE = "https://www.maxpreps.com"
UA = "Mozilla/5.0 (fantasy league stat sync; personal use)"

STAT_KEYS = ["passCmp", "passAtt", "passYds", "passTD", "int", "rushAtt", "rushYds", "rushTD",
             "rec", "recYds", "recTD", "fumLost", "fg0_39", "fg40_49", "fg50", "fgMiss", "xpm", "xpa",
             "sacks", "defInt", "fumRec", "defTD", "safety"]


# ---------------------------------------------------------------- schools
def load_schools():
    path = os.path.join(ROOT, "js", "schools.js")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    text = "\n".join(l for l in text.splitlines() if not l.strip().startswith("//"))
    body = text[text.index("["): text.rindex("]") + 1]
    return json.loads(body)


# ---------------------------------------------------------------- fetching
def fetch(url, retries=3):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:  # network errors, 403s, timeouts
            if attempt == retries - 1:
                raise
            print(f"   retry {url}: {e}", file=sys.stderr)
            time.sleep(2 * (attempt + 1))


def page(school, kind, html_dir):
    if html_dir:
        path = os.path.join(html_dir, school["id"], kind + ".html")
        if not os.path.exists(path):
            return ""
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read()
    url = f"{BASE}{school['maxpreps']}football/{kind}/"
    text = fetch(url)
    time.sleep(1.0)  # be polite
    return text


# ---------------------------------------------------------------- HTML tables
class TableParser(HTMLParser):
    """Collects every <table> as {"heading": str, "headers": [...], "rows": [[...]]}.
    `heading` is the last h1-h4 / caption text seen before the table."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables, self._t, self._row, self._cell = [], None, None, None
        self._heading, self._in_heading, self._htext = "", False, []

    def handle_starttag(self, tag, attrs):
        if tag in ("h1", "h2", "h3", "h4", "caption"):
            self._in_heading, self._htext = True, []
        elif tag == "table":
            self._t = {"heading": self._heading, "headers": [], "rows": []}
        elif self._t is not None and tag == "tr":
            self._row = []
        elif self._t is not None and tag in ("td", "th"):
            self._cell = []

    def handle_endtag(self, tag):
        if tag in ("h1", "h2", "h3", "h4", "caption") and self._in_heading:
            self._in_heading = False
            text = " ".join("".join(self._htext).split())
            if text:
                self._heading = text
                if tag == "caption" and self._t is not None:
                    self._t["heading"] = text
        elif tag in ("td", "th") and self._cell is not None and self._row is not None:
            self._row.append(" ".join("".join(self._cell).split()))
            self._cell = None
        elif tag == "tr" and self._row is not None and self._t is not None:
            if self._row:
                if not self._t["headers"]:
                    self._t["headers"] = self._row
                else:
                    self._t["rows"].append(self._row)
            self._row = None
        elif tag == "table" and self._t is not None:
            self.tables.append(self._t)
            self._t = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)
        if self._in_heading:
            self._htext.append(data)


def tables(text):
    p = TableParser()
    p.feed(text or "")
    return p.tables


def num(s):
    s = (s or "").replace(",", "").strip()
    m = re.match(r"^-?\d+(\.\d+)?", s)
    return float(m.group(0)) if m else 0.0


def norm(h):
    return re.sub(r"[^a-z0-9%+#]", "", h.lower())


NAME_COLS = {"athletename", "name", "player", "athlete"}
NUM_COLS = {"#", "no", "num", "jersey"}


def col(headers, *aliases):
    hs = [norm(h) for h in headers]
    for a in aliases:
        if a in hs:
            return hs.index(a)
    return None


def classify(t):
    """Guess which stat category a table holds from its headers/heading."""
    hs = {norm(h) for h in t["headers"]}
    head = t["heading"].lower()
    if "passing" in head or ({"att", "int"} <= hs and ({"c", "comp", "cmp"} & hs)):
        return "passing"
    if "rushing" in head or "car" in hs or "carries" in hs:
        return "rushing"
    if "receiving" in head or ("rec" in hs and "yds" in hs):
        return "receiving"
    if "kicking" in head or "field goal" in head or ({"fgm", "fgmade", "fg"} & hs):
        return "kicking"
    if "defense" in head or "tackles" in head or ({"tckls", "tackles", "sacks", "solo"} & hs):
        return "defense"
    if "fumble" in head or ({"fumlost", "fumbleslost"} & hs):
        return "fumbles"
    return None


def first_name_col(headers):
    i = col(headers, *NAME_COLS)
    return i if i is not None else (1 if len(headers) > 1 else 0)


def clean_name(s):
    s = re.sub(r"\s*\((Sr|Jr|So|Fr)\.?\)\s*", " ", s or "")
    s = re.sub(r"\s+(Sr|Jr|So|Fr)\.?$", "", s.strip())
    return " ".join(s.split())


def parse_stats(text):
    """Return {player name: {stat: season total}} from a team stats page."""
    out = {}
    for t in tables(text):
        cat = classify(t)
        if not cat or not t["rows"]:
            continue
        h = t["headers"]
        ni = first_name_col(h)
        get = lambda row, *a: num(row[i]) if (i := col(h, *a)) is not None and i < len(row) else 0.0
        for row in t["rows"]:
            if ni >= len(row):
                continue
            name = clean_name(row[ni])
            if not name or name.lower().startswith(("team", "total", "opponent")):
                continue
            s = out.setdefault(name, {})
            ji = col(h, *NUM_COLS)
            if ji is not None and ji < len(row) and row[ji].strip().isdigit():
                s["_num"] = int(row[ji])
            if cat == "passing":
                s.update(passCmp=get(row, "c", "comp", "cmp"), passAtt=get(row, "att"), passYds=get(row, "yds"),
                         passTD=get(row, "td"), int=get(row, "int"))
            elif cat == "rushing":
                s.update(rushAtt=get(row, "car", "carries", "att"), rushYds=get(row, "yds"), rushTD=get(row, "td"))
            elif cat == "receiving":
                s.update(rec=get(row, "rec"), recYds=get(row, "yds"), recTD=get(row, "td"))
            elif cat == "kicking":
                made = get(row, "fgm", "fgmade", "fg")
                att = get(row, "fga", "fgatt", "fgattempts")
                s.update(fg0_39=made, fgMiss=max(0.0, att - made) if att else 0.0,
                         xpm=get(row, "pat", "patm", "patmade", "xpm", "kickpat"),
                         xpa=get(row, "pata", "patatt", "xpa"))
            elif cat == "defense":
                s.update(sacks=get(row, "sacks", "sack"), defInt=get(row, "int", "ints"),
                         fumRec=get(row, "fr", "fumrec", "fumblerecoveries"), defTD=get(row, "td", "deftd", "inttd"),
                         safety=get(row, "saf", "safety", "safeties"))
            elif cat == "fumbles":
                s.update(fumLost=get(row, "fumlost", "fumbleslost", "lost"))
    return out


POS_MAP = {"QB": "QB", "RB": "RB", "HB": "RB", "TB": "RB", "FB": "RB", "WR": "WR", "SB": "WR", "SE": "WR",
           "FL": "WR", "TE": "TE", "K": "K", "PK": "K"}


def parse_roster(text):
    """Return {name: {"num", "cls", "pos"}} from a roster page."""
    out = {}
    for t in tables(text):
        h = t["headers"]
        pi = col(h, "positions", "position", "pos", "position(s)")
        if pi is None:
            continue
        ni = first_name_col(h)
        ji = col(h, *NUM_COLS)
        gi = col(h, "gr", "grade", "class", "yr")
        for row in t["rows"]:
            if ni >= len(row):
                continue
            name = clean_name(row[ni])
            positions = re.split(r"[,/ ]+", row[pi].upper()) if pi < len(row) else []
            pos = next((POS_MAP[p] for p in positions if p in POS_MAP), None)
            grade = row[gi] if gi is not None and gi < len(row) else ""
            cls = {"12": "Sr.", "11": "Jr.", "10": "So.", "9": "Fr."}.get(grade.strip(), grade.strip()[:3])
            out[name] = {"num": int(row[ji]) if ji is not None and ji < len(row) and row[ji].strip().isdigit() else None,
                         "cls": cls, "pos": pos}
    return out


RESULT_RE = re.compile(r"\b([WLT])\s*(\d+)\s*-\s*(\d+)\b")
DATE_RE = re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b")


def parse_schedule(text, school, schools, season):
    """Return [(date or None, opponent id or None, home?, our score, their score)] for completed games."""
    games = []
    names = sorted(((s["name"].lower(), s["id"]) for s in schools if s["id"] != school["id"]), key=lambda x: -len(x[0]))
    for t in tables(text):
        for row in t["rows"]:
            line = " | ".join(row)
            m = RESULT_RE.search(line)
            if not m:
                continue
            wl, a, b = m.group(1), int(m.group(2)), int(m.group(3))
            us, them = (max(a, b), min(a, b)) if wl == "W" else (min(a, b), max(a, b)) if wl == "L" else (a, b)
            low = line.lower()
            opp = next((sid for n, sid in names if n in low), None)
            home = not re.search(r"(^|\s|\|)@\s*", line)
            d = DATE_RE.search(line)
            date = None
            if d:
                mo, da = int(d.group(1)), int(d.group(2))
                yr = int(d.group(3)) if d.group(3) else (season if mo >= 7 else season + 1)
                yr = yr + 2000 if yr < 100 else yr
                try:
                    date = dt.date(yr, mo, da)
                except ValueError:
                    date = None
            games.append((date, opp, home, us, them))
    return games


# ---------------------------------------------------------------- build
def infer_pos(s):
    if s.get("passAtt", 0) >= 10:
        return "QB"
    if s.get("fg0_39", 0) or s.get("xpm", 0):
        return "K"
    if s.get("rushAtt", 0) > s.get("rec", 0) * 1.5:
        return "RB"
    if s.get("rec", 0) or s.get("recYds", 0):
        return "WR"
    if s.get("rushAtt", 0):
        return "RB"
    return None


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def snapshot(schools, html_dir, season, all_schools):
    snap = {"takenAt": dt.datetime.now().isoformat(timespec="seconds"), "schools": {}}
    for s in schools:
        print(f"-> {s['name']}")
        entry = {"players": {}, "games": [], "error": None}
        try:
            roster = parse_roster(page(s, "roster", html_dir))
            stats = parse_stats(page(s, "stats", html_dir))
            games = parse_schedule(page(s, "schedule", html_dir), s, all_schools, season)
            defense = {k: 0.0 for k in ("sacks", "defInt", "fumRec", "defTD", "safety")}
            for name, st in stats.items():
                for k in defense:
                    defense[k] += st.get(k, 0.0)
                info = roster.get(name, {})
                pos = info.get("pos") or infer_pos(st)
                if pos not in ("QB", "RB", "WR", "TE", "K"):
                    continue
                if not any(st.get(k) for k in STAT_KEYS if k not in defense):
                    continue
                entry["players"][name] = {"pos": pos, "num": info.get("num", st.get("_num")), "cls": info.get("cls", ""),
                                          "totals": {k: v for k, v in st.items() if k in STAT_KEYS and k not in defense and v}}
            entry["defense"] = defense
            entry["games"] = [{"date": d.isoformat() if d else None, "opp": o, "home": h, "us": u, "them": t}
                              for d, o, h, u, t in games]
            print(f"   {len(roster)} on roster, {len(entry['players'])} fantasy players with stats, {len(games)} completed games")
        except Exception as e:
            entry["error"] = str(e)
            print(f"   !! {e}", file=sys.stderr)
        snap["schools"][s["id"]] = entry
    return snap


def week_of(date_str, season_start):
    if not date_str or not season_start:
        return None
    d = dt.date.fromisoformat(date_str)
    return (d - season_start).days // 7 + 1


def build(schools, season, weeks, season_start, spread):
    snaps = {}
    if os.path.isdir(SNAP_DIR):
        for f in sorted(os.listdir(SNAP_DIR)):
            m = re.match(r"week-(\d+)\.json$", f)
            if m:
                with open(os.path.join(SNAP_DIR, f), encoding="utf-8") as fh:
                    snaps[int(m.group(1))] = json.load(fh)
    if not snaps:
        sys.exit("No snapshots in data/snapshots yet. Run with --week N first.")
    players, games = {}, {}
    weeks_sorted = sorted(snaps)
    sid_names = {s["id"]: s["name"] for s in schools}

    # Games: from the latest snapshot (it has the whole season so far).
    latest = snaps[weeks_sorted[-1]]
    for sid, entry in latest["schools"].items():
        for i, g in enumerate(entry.get("games", [])):
            if not g.get("opp"):
                continue  # opponent outside the league: keep only for points allowed below
            w = week_of(g["date"], season_start) or (i + 1)
            home, away = (sid, g["opp"]) if g["home"] else (g["opp"], sid)
            hs, as_ = (g["us"], g["them"]) if g["home"] else (g["them"], g["us"])
            games[(w, home, away)] = {"week": w, "home": home, "away": away, "homeScore": hs, "awayScore": as_}

    # Points allowed per school per week (any opponent, in or out of league).
    allowed = {}
    for sid, entry in latest["schools"].items():
        for i, g in enumerate(entry.get("games", [])):
            w = week_of(g["date"], season_start) or (i + 1)
            allowed[(sid, w)] = g["them"]

    manual = os.path.join(DATA, "manual-games.csv")
    if os.path.exists(manual):
        with open(manual, newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                w = int(r["week"])
                games[(w, r["home"], r["away"])] = {"week": w, "home": r["home"], "away": r["away"],
                                                    "homeScore": int(r["home_score"]), "awayScore": int(r["away_score"])}
                allowed[(r["home"], w)] = int(r["away_score"])
                allowed[(r["away"], w)] = int(r["home_score"])

    # Weekly player stats: snapshot deltas.
    prev = {}
    for w in weeks_sorted:
        snap = snaps[w]
        for sid, entry in snap["schools"].items():
            if sid not in sid_names:
                continue
            for name, info in entry.get("players", {}).items():
                pid = f"{sid}-{slug(name)}"
                p = players.setdefault(pid, {"id": pid, "name": name, "school": sid, "pos": info["pos"],
                                             "num": info.get("num"), "cls": info.get("cls", ""), "stats": {}})
                before = prev.get(pid, {})
                delta = {k: round(v - before.get(k, 0), 2) for k, v in info["totals"].items() if v - before.get(k, 0)}
                if delta:
                    if spread and not before and w == weeks_sorted[0]:
                        n = sum(1 for (s2, ww) in allowed if s2 == sid and ww <= w) or 1
                        played = sorted(ww for (s2, ww) in allowed if s2 == sid and ww <= w) or [w]
                        for ww in played:
                            p["stats"][str(ww)] = {k: round(v / n, 2) for k, v in delta.items()}
                    else:
                        p["stats"][str(w)] = delta
                prev[pid] = info["totals"]
            # Team defense
            dpid = "DEF-" + sid
            d = players.setdefault(dpid, {"id": dpid, "name": sid_names[sid] + " Defense", "school": sid, "pos": "DEF",
                                          "num": None, "cls": "", "stats": {}})
            before = prev.get(dpid, {})
            totals = entry.get("defense", {})
            delta = {k: round(v - before.get(k, 0), 2) for k, v in totals.items() if v - before.get(k, 0)}
            if (sid, w) in allowed:
                delta["ptsAllowed"] = allowed[(sid, w)]
                d["stats"][str(w)] = delta
            prev[dpid] = totals
    # DEF points allowed for every week with a known score, even without a snapshot that week.
    for (sid, w), pa in allowed.items():
        d = players.get("DEF-" + sid)
        if d is not None:
            d["stats"].setdefault(str(w), {"ptsAllowed": pa})

    # Preseason projection: points per game so far (computed in the app if missing).
    out = {
        "source": "maxpreps",
        "season": season,
        "weeks": weeks,
        "generatedAt": dt.datetime.now().isoformat(timespec="seconds"),
        "schools": [{k: v for k, v in s.items() if k != "strength"} for s in schools],
        "games": sorted(games.values(), key=lambda g: (g["week"], g["home"])),
        "players": sorted(players.values(), key=lambda p: (p["school"], p["pos"], p["name"])),
    }
    path = os.path.join(DATA, "league-data.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)
    print(f"\nWrote {path}: {len(out['players'])} players, {len(out['games'])} games, snapshot weeks {weeks_sorted}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--week", type=int, help="take a snapshot for this week number, then rebuild")
    ap.add_argument("--season", type=int, default=dt.date.today().year if dt.date.today().month >= 7 else dt.date.today().year - 1)
    ap.add_argument("--weeks", type=int, default=10, help="fantasy weeks in the season (default 10)")
    ap.add_argument("--season-start", help="Monday of week 1 (YYYY-MM-DD); games are placed in weeks by date")
    ap.add_argument("--from-html", help="read saved pages from this folder instead of downloading")
    ap.add_argument("--only", help="comma-separated school ids to sync (default all)")
    ap.add_argument("--spread", action="store_true", help="split the first snapshot's totals evenly across games played")
    ap.add_argument("--build-only", action="store_true", help="just rebuild league-data.json from existing snapshots")
    a = ap.parse_args()

    schools = load_schools()
    start = dt.date.fromisoformat(a.season_start) if a.season_start else None
    if not a.build_only:
        if not a.week:
            ap.error("--week is required (or use --build-only)")
        targets = [s for s in schools if not a.only or s["id"] in a.only.split(",")]
        snap = snapshot(targets, a.from_html, a.season, schools)
        os.makedirs(SNAP_DIR, exist_ok=True)
        path = os.path.join(SNAP_DIR, f"week-{a.week:02d}.json")
        if a.only and os.path.exists(path):  # merge partial syncs
            with open(path, encoding="utf-8") as f:
                old = json.load(f)
            old["schools"].update(snap["schools"])
            snap = old
        with open(path, "w", encoding="utf-8") as f:
            json.dump(snap, f, indent=1)
        print(f"Saved snapshot {path}")
    build(schools, a.season, a.weeks, start, a.spread)


if __name__ == "__main__":
    main()
