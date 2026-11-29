# CCS Gridiron Fantasy 🏈

A Yahoo-style fantasy football league for California **CIF Central Coast Section** high school football:
St. Ignatius, Archbishop Riordan, Junipero Serra, Bellarmine, Mitty, Valley Christian, St. Francis, SHC, Palma, and more.

It's a static web app (plain HTML/CSS/JS, no build step). League state is saved in your browser.

## Features

- **League setup**: 6, 8, 10 or 12 teams. You play against CPU managers.
- **Live snake draft**: draft board, available players by position, auto-pick, "skip to my pick".
- **My Team**: Yahoo-style roster with QB, 2 RB, 2 WR, TE, W/R/T flex, K, DEF and 5 bench spots. Move players with click-to-swap, or use *Start Active Players*.
- **Matchups**: head-to-head view by slot, projections, win probability, weekly scoreboard.
- **Players**: free agents, search and filters (position, school, status), sort by points, add/drop, player cards with game logs.
- **Trades**: propose player-for-player trades. CPU managers accept trades that help their team.
- **Standings, streaks, playoffs**: top 4 teams make a 2-week playoff, plus a 3rd-place game and a champion banner.
- **CCS Scores**: weekly high school results.
- **Commissioner**: score the week and advance, import data, back up or restore the league, view scoring rules.
- **CPU managers** set their lineups and pick up free agents every week.

Scoring is half-PPR: 1 point per 25 passing yards, 4 per passing TD, -1 per INT, 1 per 10 rushing/receiving yards, 6 per TD, 0.5 per reception. Kickers get 3/4/5 for field goals by distance. DEF scores on points allowed, sacks, takeaways and TDs. The full table is on the Commissioner tab.

## Multiplayer

On the hosted page (published as a claude.ai artifact), the league is shared:

1. The person who creates the league is the **commissioner**.
2. Friends get access from the page's **Share** menu with **Contributor** access, open the link, and click **Join league** to take over a computer-run team.
3. The commissioner starts the draft. Everyone drafts live; computer teams pick automatically, and the commissioner can auto-pick for a friend who isn't there.
4. During the season each manager sets their own lineup, adds and drops players, and sends trade offers that the other manager accepts or turns down. The commissioner scores each week.

The league is stored in the artifact's shared database (`js/store.js`). Each change takes a short lock, re-reads the latest league, applies the change and saves, so two people acting at once don't overwrite each other. People with view-only access can watch but not play. Opened outside claude.ai (for example from `localhost`), the app falls back to a single-player league saved in the browser.

## Run it

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Opening `index.html` directly also works, but then the app always uses sample data. Hosting on GitHub Pages works too.

## Data: sample vs. real MaxPreps stats

Without a `data/league-data.json`, the app generates a **sample season**: real CCS school names with **fictional players and stats**. A yellow banner says so.

To use real rosters and stats, run the MaxPreps sync (Python 3, standard library only):

```bash
# Once per week, after the games are posted on MaxPreps:
python3 scripts/maxpreps_sync.py --week 1 --season 2026 --season-start 2026-08-24
python3 scripts/maxpreps_sync.py --week 2 --season 2026 --season-start 2026-08-24
...
```

How it works:

- For every school in `js/schools.js` it reads the MaxPreps **roster**, **stats** and **schedule** pages.
- It saves the season-to-date totals as `data/snapshots/week-NN.json`.
- Each week's fantasy stats are the change since the previous snapshot. (MaxPreps team pages only show season totals.)
- Team DEF points allowed come from the schedule scores.
- It writes `data/league-data.json`. The app picks this file up automatically when served over HTTP. You can also load it on **Commissioner → Import data file**.

Options:

| Flag | What it does |
|---|---|
| `--season-start YYYY-MM-DD` | Monday of week 1. Games are placed in weeks by date (otherwise by game order). |
| `--only si,rio,ser` | Sync just these schools (ids from `js/schools.js`). |
| `--from-html DIR` | Read pages you saved from a browser (`DIR/<id>/roster.html`, `stats.html`, `schedule.html`) instead of downloading. Use this if MaxPreps blocks scripted requests. |
| `--spread` | Starting mid-season: split the first snapshot's totals evenly across the games already played. |
| `--build-only` | Rebuild `league-data.json` from existing snapshots. |

To fix or add final scores, put them in `data/manual-games.csv` (`week,home,away,home_score,away_score`, using school ids).

**Before the first real sync:**

1. Open each `maxpreps` path in `js/schools.js` in a browser and fix any that are wrong.
2. Add or remove schools as you like.

The parser finds stat tables by their column headers (`Car`, `Rec`, `Att`/`Int`, and so on). It has been tested against sample pages but not against live MaxPreps pages. Check the per-school counts it prints. If MaxPreps renamed a column, adjust `parse_stats`.

The kicking table on MaxPreps doesn't give field goal distances, so real-data field goals all score as 0–39 yards (3 points).

## Files

```
index.html            app shell
css/styles.css        styles (light and dark mode)
js/schools.js         CCS schools + MaxPreps paths
js/sample-data.js     sample season generator (fictional players)
js/engine.js          scoring, draft, lineups, matchups, standings, CPU managers
js/store.js           shared league storage (multiplayer) or localStorage (single player)
js/app.js             UI and routing
scripts/maxpreps_sync.py  MaxPreps → data/league-data.json
```

## Limitations / next steps

- Multiplayer works on the hosted claude.ai page only. Self-hosting a shared league would need a backend such as Firebase or Supabase in place of `js/store.js`.
- Weeks are scored when the commissioner clicks *Score week & advance*. Scoring isn't live during games.

Fan-made project. Not affiliated with CIF-CCS, MaxPreps, Yahoo, or any school.
