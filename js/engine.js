// League engine: scoring, schedule, draft, lineups, standings, CPU managers.
// No DOM code in here; app.js handles the UI.
(function () {
  const SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "W/R/T", "K", "DEF"];
  const BENCH = 5;
  const ROSTER_MAX = SLOTS.length + BENCH;
  const POSITIONS = ["QB", "RB", "WR", "TE", "K", "DEF"];
  const POS_MAX = { QB: 3, RB: 6, WR: 6, TE: 3, K: 2, DEF: 2 };
  const STORAGE_KEY = "ccsFantasyLeague.v1";

  // Yahoo-style half-PPR scoring.
  const SCORING = [
    ["passYds", "Passing yards", 0.04, "1 pt / 25 yds"],
    ["passTD", "Passing TD", 4],
    ["int", "Interception thrown", -1],
    ["rushYds", "Rushing yards", 0.1, "1 pt / 10 yds"],
    ["rushTD", "Rushing TD", 6],
    ["rec", "Reception", 0.5],
    ["recYds", "Receiving yards", 0.1, "1 pt / 10 yds"],
    ["recTD", "Receiving TD", 6],
    ["twoPt", "2-point conversion", 2],
    ["fumLost", "Fumble lost", -2],
    ["fg0_39", "FG made 0-39", 3],
    ["fg40_49", "FG made 40-49", 4],
    ["fg50", "FG made 50+", 5],
    ["fgMiss", "FG missed", -1],
    ["xpm", "PAT made", 1],
    ["sacks", "Sack (DEF)", 1],
    ["defInt", "Interception (DEF)", 2],
    ["fumRec", "Fumble recovery (DEF)", 2],
    ["defTD", "Defensive/ST TD", 6],
    ["safety", "Safety", 2],
  ];
  const PA_TIERS = [[0, 10], [6, 7], [13, 4], [20, 1], [27, 0], [34, -1], [Infinity, -4]];

  function scoreLine(s) {
    if (!s) return 0;
    let pts = 0;
    for (const [k, , mult] of SCORING) if (s[k]) pts += s[k] * mult;
    if (typeof s.ptsAllowed === "number") pts += PA_TIERS.find(([max]) => s.ptsAllowed <= max)[1];
    return Math.round(pts * 100) / 100;
  }

  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Data ----------
  const D = { data: null, players: {}, schools: {}, gamesByWeek: {}, baseline: { QB: 14, RB: 8, WR: 7, TE: 4, K: 6, DEF: 6 } };

  function loadData(data) {
    D.data = data;
    D.players = {};
    D.schools = {};
    D.gamesByWeek = {};
    for (const s of data.schools) D.schools[s.id] = s;
    for (const g of data.games) (D.gamesByWeek[g.week] = D.gamesByWeek[g.week] || []).push(g);
    for (const p of data.players) {
      p.pts = {};
      for (const w in p.stats) p.pts[w] = scoreLine(p.stats[w]);
      D.players[p.id] = p;
    }
    // Preseason projection (points per game) when the data has none.
    // Sample data: a noisy version of the season average, standing in for
    // "expert rankings". Real data: average so far, else a position baseline.
    const r = rng(7);
    for (const p of data.players) {
      if (typeof p.proj === "number") continue;
      const games = Object.values(p.pts);
      const avg = games.length ? games.reduce((a, b) => a + b, 0) / Math.max(games.length, 1) : D.baseline[p.pos] * 0.5;
      p.proj = Math.round(avg * (data.source === "sample" ? 0.7 + r() * 0.6 : 1) * 10) / 10;
    }
  }

  const player = (id) => D.players[id];
  const school = (id) => D.schools[id];
  const totalWeeks = () => D.data.weeks || Math.max(...D.data.games.map(g => g.week));
  // Weeks whose games have final scores in the data.
  const weekHasResults = (w) => (D.gamesByWeek[w] || []).some(g => g.homeScore != null && g.awayScore != null);

  function gameFor(schoolId, week) {
    return (D.gamesByWeek[week] || []).find(g => g.home === schoolId || g.away === schoolId) || null;
  }
  function opponentLabel(schoolId, week) {
    const g = gameFor(schoolId, week);
    if (!g) return "BYE";
    return g.home === schoolId ? "vs " + school(g.away).short : "@ " + school(g.home).short;
  }

  // ---------- League state ----------
  let L = null;

  const CPU_NAMES = ["Fog City Ballers", "Peninsula Punishers", "Bay Bombers", "Santa Cruz Surf", "Silicon Valley Sacks",
    "Monterey Mudcats", "Golden Gate Gunslingers", "Salinas Stampede", "Mission Street Mavericks", "Highway 1 Hurricanes",
    "Caltrain Crushers", "South Bay Sharks"];
  const CPU_MANAGERS = ["Coach K", "Big Mike", "Tina", "Rafa", "Dev", "Priya", "Joey", "Sam", "Lupe", "Marco", "Ana", "Theo"];
  const TEAM_COLORS = ["#6001d2", "#0f69ff", "#ff520d", "#1ac567", "#ff0b80", "#00a3c4", "#ffa700", "#7759ff", "#e0004d", "#188fff", "#3d9e00", "#a64dff"];

  // Persistence hook. Local mode writes localStorage; shared (multiplayer)
  // mode replaces this with a no-op and writes the whole state after each change.
  let persist = (state) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ } };
  function save() { persist(L); }
  function setPersist(fn) { persist = fn; }
  function setState(state) { L = state; if (L) L.teams.forEach(t => (t.cpu = !t.ownerId)); }
  // The viewer's id: "local" in single-player mode, the platform user id when shared.
  let me = "local";
  function setMe(id) { me = id; }
  function load() {
    try { const raw = localStorage.getItem(STORAGE_KEY); L = raw ? JSON.parse(raw) : null; } catch (e) { L = null; }
    if (L && L.userTeam != null && !L.teams.some(t => t.ownerId)) { L.teams[L.userTeam].ownerId = "local"; delete L.userTeam; } // older saves
    if (L) { L.trades = L.trades || []; L.commissioner = L.commissioner || "local"; }
    return L;
  }
  function reset() { L = null; try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ } }

  function roundRobin(n) {
    const list = [...Array(n).keys()];
    if (n % 2) list.push(-1);
    const m = list.length, rounds = [];
    for (let r = 0; r < m - 1; r++) {
      const pairs = [];
      for (let i = 0; i < m / 2; i++) {
        const a = list[i], b = list[m - 1 - i];
        if (a >= 0 && b >= 0) pairs.push([a, b]);
      }
      rounds.push(pairs);
      list.splice(1, 0, list.pop());
    }
    return rounds;
  }

  function createLeague({ leagueName, teamName, managerName, teamCount, draftSlot, shared }) {
    const weeks = totalWeeks();
    const regWeeks = Math.max(1, weeks - 2);
    const teams = [];
    const r = rng(Date.now() & 0xffff);
    const names = CPU_NAMES.slice().sort(() => r() - 0.5);
    for (let i = 0; i < teamCount; i++) {
      teams.push({ id: i, name: names[i], manager: CPU_MANAGERS[i % CPU_MANAGERS.length], color: TEAM_COLORS[i], cpu: true, ownerId: null,
        roster: [], lineup: SLOTS.map(() => null), history: {} });
    }
    const userId = shared || draftSlot === "random" ? Math.floor(r() * teamCount) : Math.min(teamCount, Math.max(1, +draftSlot)) - 1;
    Object.assign(teams[userId], { name: teamName || "My Team", manager: managerName || "You", cpu: false, ownerId: me });
    const rounds = roundRobin(teamCount);
    const schedule = {};
    for (let w = 1; w <= regWeeks; w++) schedule[w] = rounds[(w - 1) % rounds.length];
    L = {
      version: 1, name: leagueName || "CCS Gridiron League", created: new Date().toISOString(),
      dataSource: D.data.source, season: D.data.season,
      teamCount, teams, phase: shared ? "lobby" : "draft", shared: !!shared, commissioner: me, trades: [],
      draft: { order: teams.map(t => t.id), picks: [], rounds: Math.max(1, Math.min(ROSTER_MAX, Math.floor(D.data.players.length / teamCount))) },
      schedule, regWeeks, playoffTeams: Math.min(4, teamCount), playoffs: {},
      currentWeek: 1, results: {}, transactions: [],
    };
    save();
    return L;
  }

  const team = (id) => L.teams[id];
  const userTeam = () => (L ? L.teams.find(t => t.ownerId && t.ownerId === me) || null : null);
  const isCommissioner = () => !!L && L.commissioner === me;

  // ---------- Lobby (shared leagues) ----------
  function claimTeam(teamId, teamName) {
    if (userTeam()) throw new Error("You already manage " + userTeam().name + ".");
    const t = team(teamId);
    if (t.ownerId) throw new Error("Someone just claimed that team. Pick another.");
    Object.assign(t, { ownerId: me, cpu: false, name: (teamName || "").trim().slice(0, 32) || t.name, manager: "" });
    log("info", t.id, "A new manager joined and took over " + t.name);
    save();
  }
  function renameTeam(teamId, name) {
    const t = team(teamId);
    if (t.ownerId !== me) throw new Error("You can only rename your own team.");
    t.name = (name || "").trim().slice(0, 32) || t.name;
    save();
  }
  function releaseTeam(teamId) {
    const t = team(teamId);
    if (t.ownerId !== me && !isCommissioner()) throw new Error("Only the commissioner can remove another manager.");
    Object.assign(t, { ownerId: null, cpu: true, manager: CPU_MANAGERS[t.id % CPU_MANAGERS.length] });
    if (L.phase === "season") setBestLineup(t);
    log("info", t.id, t.name + " is now run by the computer");
    save();
  }
  function startDraft() {
    if (L.phase !== "lobby") throw new Error("The draft has already started.");
    const r = rng(Date.now() & 0xffff);
    L.draft.order = L.teams.map(t => t.id).sort(() => r() - 0.5);
    L.phase = "draft";
    log("info", null, "The draft has started");
    save();
  }
  function ownerOf(pid) {
    for (const t of L.teams) if (t.roster.includes(pid)) return t;
    return null;
  }
  function log(type, teamId, desc) {
    L.transactions.unshift({ week: L.currentWeek, type, team: teamId, desc, ts: Date.now() });
    if (L.transactions.length > 200) L.transactions.length = 200;
  }

  // ---------- Projections & value ----------
  function gamesPlayedBefore(p, week) {
    const out = [];
    for (let w = 1; w < week; w++) if (p.pts[w] != null || (D.data.source === "sample" && gameFor(p.school, w))) out.push(p.pts[w] || 0);
    return out;
  }
  // Expected points for `week`, using only completed weeks.
  function projection(pid, week) {
    const p = player(pid);
    if (!gameFor(p.school, week)) return 0;
    const g = gamesPlayedBefore(p, Math.min(week, L ? L.currentWeek : 1));
    const sum = g.reduce((a, b) => a + b, 0);
    return Math.round(((p.proj * 2 + sum) / (2 + g.length)) * 10) / 10;
  }
  function seasonPoints(pid, throughWeek) {
    const p = player(pid);
    let total = 0, gp = 0;
    for (let w = 1; w <= throughWeek; w++) if (p.pts[w] != null) { total += p.pts[w]; gp++; }
    return { total: Math.round(total * 100) / 100, gp, avg: gp ? Math.round((total / gp) * 10) / 10 : 0 };
  }
  const completedWeek = () => (L ? L.currentWeek - 1 : 0);
  // Points a player scored in a week; hidden for weeks not yet played.
  function weekPoints(pid, week) {
    if (week > completedWeek()) return null;
    const p = player(pid);
    if (p.pts[week] != null) return p.pts[week];
    return gameFor(p.school, week) ? 0 : null; // played but recorded no stats
  }

  function replacementLevels() {
    const starters = { QB: 1, RB: 2.6, WR: 2.6, TE: 1.2, K: 1, DEF: 1 };
    const out = {};
    for (const pos of POSITIONS) {
      const sorted = D.data.players.filter(p => p.pos === pos).map(p => projection(p.id, L.currentWeek)).sort((a, b) => b - a);
      out[pos] = sorted[Math.min(sorted.length - 1, Math.floor(L.teamCount * starters[pos]))] || 0;
    }
    return out;
  }
  function value(pid, repl) {
    const p = player(pid);
    return projection(pid, L.currentWeek) - (repl || replacementLevels())[p.pos];
  }

  // ---------- Draft ----------
  function draftOrderTeam(pickIndex) {
    const n = L.teamCount, round = Math.floor(pickIndex / n), i = pickIndex % n;
    return L.draft.order[round % 2 === 0 ? i : n - 1 - i];
  }
  const draftDone = () => L.draft.picks.length >= L.teamCount * L.draft.rounds;
  const onTheClock = () => (draftDone() ? null : draftOrderTeam(L.draft.picks.length));
  const isDrafted = (pid) => L.draft.picks.some(p => p.pid === pid);
  function availablePlayers() {
    const taken = new Set(L.teams.flatMap(t => t.roster));
    return D.data.players.filter(p => !taken.has(p.id));
  }
  function posCount(t, pos) { return t.roster.filter(id => player(id).pos === pos).length; }
  function canRoster(t, pid) {
    const pos = player(pid).pos;
    return t.roster.length < ROSTER_MAX && posCount(t, pos) < POS_MAX[pos];
  }

  function makePick(pid) {
    const tid = onTheClock();
    if (tid == null) throw new Error("Draft is over");
    const t = team(tid);
    if (isDrafted(pid)) throw new Error("Already drafted");
    if (!canRoster(t, pid)) throw new Error("Roster limit reached for " + player(pid).pos);
    const n = L.draft.picks.length;
    L.draft.picks.push({ overall: n + 1, round: Math.floor(n / L.teamCount) + 1, team: tid, pid });
    t.roster.push(pid);
    if (draftDone()) finishDraft();
    save();
  }

  function cpuChoice(t) {
    const repl = replacementLevels();
    const round = Math.floor(L.draft.picks.length / L.teamCount) + 1;
    const need = (pos) => {
      const have = posCount(t, pos);
      const startersAt = SLOTS.filter(s => s === pos).length;
      if ((pos === "K" || pos === "DEF") && round < L.draft.rounds - 3) return have ? -99 : -2;
      if (have < startersAt) return 1.5;
      if (["RB", "WR"].includes(pos) && have < startersAt + 2) return 0.5;
      return -1.5 * (have - startersAt + 1);
    };
    let best = null, bestScore = -Infinity;
    for (const p of availablePlayers()) {
      if (!canRoster(t, p.id)) continue;
      const roundsLeft = L.draft.rounds - round;
      // Make sure the last picks fill K and DEF.
      const missing = ["K", "DEF"].filter(pos => !posCount(t, pos));
      if (missing.length && roundsLeft < missing.length && !missing.includes(p.pos)) continue;
      const s = value(p.id, repl) + need(p.pos) + Math.random() * 1.2;
      if (s > bestScore) { bestScore = s; best = p; }
    }
    return best;
  }
  function cpuPick() {
    const tid = onTheClock();
    const pick = cpuChoice(team(tid));
    if (!pick) { // nobody left this team can roster: end the draft here
      L.draft.rounds = Math.ceil(L.draft.picks.length / L.teamCount);
      finishDraft(); save();
      return null;
    }
    makePick(pick.id);
    return pick;
  }
  // CPU teams pick until the user is on the clock (or the draft ends).
  function simDraftUntilUser(includeUser) {
    while (!draftDone() && (team(onTheClock()).cpu || includeUser)) cpuPick();
  }
  function finishDraft() {
    L.phase = "season";
    for (const t of L.teams) setBestLineup(t);
    log("draft", null, "Draft complete — " + L.draft.picks.length + " picks made");
  }

  // ---------- Lineups ----------
  const eligible = (slot, pos) => slot === pos || (slot === "W/R/T" && ["RB", "WR", "TE"].includes(pos));
  const bench = (t) => t.roster.filter(id => !t.lineup.includes(id));
  function setBestLineup(t) {
    const week = L.currentWeek;
    const pool = t.roster.slice().sort((a, b) => projection(b, week) - projection(a, week));
    const used = new Set();
    t.lineup = SLOTS.map(() => null);
    // Fill fixed slots first, flex last.
    SLOTS.forEach((slot, i) => {
      if (slot === "W/R/T") return;
      const pid = pool.find(id => !used.has(id) && eligible(slot, player(id).pos));
      if (pid) { t.lineup[i] = pid; used.add(pid); }
    });
    SLOTS.forEach((slot, i) => {
      if (slot !== "W/R/T") return;
      const pid = pool.find(id => !used.has(id) && eligible(slot, player(id).pos));
      if (pid) { t.lineup[i] = pid; used.add(pid); }
    });
  }
  // Move a player into a starting slot (or to the bench with slot = -1).
  function movePlayer(t, pid, slotIndex) {
    const from = t.lineup.indexOf(pid);
    if (slotIndex === -1) { if (from >= 0) t.lineup[from] = null; save(); return; }
    if (!eligible(SLOTS[slotIndex], player(pid).pos)) throw new Error(player(pid).pos + " can't play " + SLOTS[slotIndex]);
    const displaced = t.lineup[slotIndex];
    t.lineup[slotIndex] = pid;
    if (from >= 0) {
      // Swap if the displaced starter can play the vacated slot, else bench them.
      t.lineup[from] = displaced && eligible(SLOTS[from], player(displaced).pos) ? displaced : null;
    }
    save();
  }
  function lineupFor(t, week) {
    if (week < L.currentWeek && t.history[week]) return t.history[week];
    return t.lineup;
  }
  function teamWeekPoints(t, week) {
    return Math.round(lineupFor(t, week).reduce((s, pid) => s + (pid ? (weekPoints(pid, week) || 0) : 0), 0) * 100) / 100;
  }
  const teamWeekProjection = (t, week) => Math.round(lineupFor(t, week).reduce((s, pid) => s + (pid ? projection(pid, week) : 0), 0) * 10) / 10;

  // ---------- Transactions ----------
  function addDrop(t, addId, dropId) {
    if (L.phase !== "season") throw new Error("Free agency opens after the draft");
    if (addId && ownerOf(addId)) throw new Error(player(addId).name + " is already on a roster");
    if (dropId) {
      t.roster = t.roster.filter(id => id !== dropId);
      t.lineup = t.lineup.map(id => (id === dropId ? null : id));
    }
    if (addId) {
      if (!canRoster(t, addId)) {
        if (dropId) t.roster.push(dropId); // undo
        throw new Error(t.roster.length >= ROSTER_MAX ? "Roster full — pick a player to drop" : "Too many " + player(addId).pos + "s");
      }
      t.roster.push(addId);
    }
    const parts = [];
    if (addId) parts.push("Added " + player(addId).name + " (" + player(addId).pos + ", " + school(player(addId).school).short + ")");
    if (dropId) parts.push("Dropped " + player(dropId).name);
    log(addId ? "add" : "drop", t.id, parts.join(" · "));
    save();
  }

  // CPU accepts if what it receives is worth at least what it gives, plus a margin.
  function evaluateTrade(fromTeam, toTeam, give, get) {
    if (!give.length || !get.length) return { ok: false, reason: "Pick at least one player on each side." };
    if (give.length !== get.length) return { ok: false, reason: "Trades must be player-for-player (same count each side)." };
    const repl = replacementLevels();
    const v = (ids) => ids.reduce((s, id) => s + Math.max(0, value(id, repl)) + projection(id, L.currentWeek) * 0.25, 0);
    const cpuGets = v(give), cpuGives = v(get);
    const posOk = (t, out, inn) => POSITIONS.every(pos => {
      const c = t.roster.filter(id => !out.includes(id)).concat(inn).filter(id => player(id).pos === pos).length;
      return c <= POS_MAX[pos];
    });
    if (!posOk(fromTeam, give, get) || !posOk(toTeam, get, give)) return { ok: false, reason: "Trade breaks a positional roster limit." };
    if (cpuGets >= cpuGives * 1.08 + 0.5) return { ok: true, reason: toTeam.manager + " accepts!" };
    return { ok: false, reason: toTeam.manager + " declines. (They value their side at " + cpuGives.toFixed(1) + ", yours at " + cpuGets.toFixed(1) + ".)" };
  }
  function owns(t, ids) { return ids.every(id => t.roster.includes(id)); }
  // Human-to-human offers wait for the other manager; CPU teams answer at once.
  function proposeTrade(fromId, toId, give, get) {
    const a = team(fromId), b = team(toId);
    if (a.ownerId !== me) throw new Error("You can only trade from your own team.");
    if (!owns(a, give) || !owns(b, get)) throw new Error("Those players aren't on those rosters anymore.");
    const res = evaluateTrade(a, b, give, get);
    if (b.cpu) { if (res.ok) executeTrade(a, b, give, get); return res; }
    if (!res.ok && !/declines/.test(res.reason)) return res; // a rule problem, not a value judgement
    L.trades = L.trades || [];
    L.trades.unshift({ id: Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36), from: a.id, to: b.id, give, get, week: L.currentWeek, status: "pending" });
    L.trades = L.trades.filter((t, i) => t.status === "pending" || i < 40);
    log("trade", a.id, a.name + " sent a trade offer to " + b.name);
    save();
    return { ok: true, pending: true, reason: "Offer sent to " + b.name + "." };
  }
  function respondTrade(tradeId, accept) {
    const tr = (L.trades || []).find(t => t.id === tradeId);
    if (!tr || tr.status !== "pending") throw new Error("That offer is no longer open.");
    const a = team(tr.from), b = team(tr.to);
    if (b.ownerId !== me) throw new Error("Only " + b.name + "'s manager can answer this offer.");
    if (accept) {
      if (L.phase !== "season") throw new Error("Trades are closed.");
      if (!owns(a, tr.give) || !owns(b, tr.get)) { tr.status = "void"; save(); throw new Error("Some of those players have moved. The offer was cancelled."); }
      executeTrade(a, b, tr.give, tr.get);
    } else log("trade", b.id, b.name + " turned down an offer from " + a.name);
    tr.status = accept ? "accepted" : "rejected";
    save();
  }
  function cancelTrade(tradeId) {
    const tr = (L.trades || []).find(t => t.id === tradeId);
    if (!tr || tr.status !== "pending") return;
    if (team(tr.from).ownerId !== me) throw new Error("Only the manager who sent it can cancel this offer.");
    tr.status = "cancelled";
    save();
  }
  function executeTrade(a, b, give, get) {
    a.roster = a.roster.filter(id => !give.includes(id)).concat(get);
    b.roster = b.roster.filter(id => !get.includes(id)).concat(give);
    a.lineup = a.lineup.map(id => (give.includes(id) ? null : id));
    b.lineup = b.lineup.map(id => (get.includes(id) ? null : id));
    if (b.cpu) setBestLineup(b);
    log("trade", a.id, a.name + " trades " + give.map(id => player(id).name).join(", ") + " to " + b.name + " for " + get.map(id => player(id).name).join(", "));
    save();
  }

  function cpuWaivers() {
    const repl = replacementLevels();
    for (const t of L.teams) {
      if (!t.cpu || Math.random() > 0.45) continue;
      const fa = availablePlayers().filter(p => p.pos !== "K" && p.pos !== "DEF")
        .map(p => ({ id: p.id, v: value(p.id, repl) })).sort((a, b) => b.v - a.v)[0];
      if (!fa) continue;
      const fpos = player(fa.id).pos;
      const worst = bench(t).filter(id => {
        const pos = player(id).pos;
        return pos !== "K" && pos !== "DEF" && (pos === fpos || posCount(t, fpos) < POS_MAX[fpos]);
      }).map(id => ({ id, v: value(id, repl) })).sort((a, b) => a.v - b.v)[0];
      if (worst && fa.v > worst.v + 1.5) addDrop(t, fa.id, worst.id);
    }
  }

  // ---------- Matchups, standings, playoffs ----------
  function matchupsFor(week) {
    if (week <= L.regWeeks) return (L.schedule[week] || []).map(([a, b]) => ({ a, b, label: "" }));
    return L.playoffs[week] || [];
  }
  function standings() {
    const rows = L.teams.map(t => ({ team: t, w: 0, l: 0, tie: 0, pf: 0, pa: 0, streak: "" }));
    const streaks = {};
    for (let w = 1; w <= Math.min(L.regWeeks, completedWeek()); w++) {
      for (const m of L.results[w] || []) {
        const A = rows[m.a], B = rows[m.b];
        A.pf += m.ptsA; A.pa += m.ptsB; B.pf += m.ptsB; B.pa += m.ptsA;
        const res = m.ptsA > m.ptsB ? ["W", "L"] : m.ptsA < m.ptsB ? ["L", "W"] : ["T", "T"];
        [[A, res[0]], [B, res[1]]].forEach(([row, r]) => {
          if (r === "W") row.w++; else if (r === "L") row.l++; else row.tie++;
          const s = streaks[row.team.id];
          streaks[row.team.id] = s && s[0] === r ? r + (+s.slice(1) + 1) : r + "1";
        });
      }
    }
    rows.forEach(r => { r.streak = streaks[r.team.id] || "-"; r.pf = Math.round(r.pf * 100) / 100; r.pa = Math.round(r.pa * 100) / 100; });
    rows.sort((x, y) => (y.w + y.tie / 2) - (x.w + x.tie / 2) || y.pf - x.pf);
    rows.forEach((r, i) => (r.rank = i + 1));
    return rows;
  }
  function setupPlayoffs(week) {
    const seeds = standings().slice(0, L.playoffTeams).map(r => r.team.id);
    if (week === L.regWeeks + 1) {
      L.playoffs.seeds = seeds;
      L.playoffs[week] = seeds.length >= 4
        ? [{ a: seeds[0], b: seeds[3], label: "Semifinal" }, { a: seeds[1], b: seeds[2], label: "Semifinal" }]
        : [{ a: seeds[0], b: seeds[1], label: "Championship" }];
    } else if (week === L.regWeeks + 2 && L.playoffs[week - 1] && L.playoffs[week - 1].length === 2) {
      const res = L.results[week - 1];
      const win = (m) => (m.ptsA >= m.ptsB ? m.a : m.b), lose = (m) => (m.ptsA >= m.ptsB ? m.b : m.a);
      L.playoffs[week] = [{ a: win(res[0]), b: win(res[1]), label: "Championship" }, { a: lose(res[0]), b: lose(res[1]), label: "3rd Place" }];
    }
  }
  function champion() {
    const last = L.regWeeks + (L.playoffTeams >= 4 ? 2 : 1);
    const res = L.results[last];
    if (!res) return null;
    const m = res.find(x => x.label === "Championship");
    return m ? team(m.ptsA >= m.ptsB ? m.a : m.b) : null;
  }
  const seasonOver = () => L.phase === "done";

  // Score the current week and move to the next one.
  function advanceWeek() {
    const w = L.currentWeek;
    if (L.phase !== "season") throw new Error("The season isn't in progress.");
    if (!weekHasResults(w)) throw new Error("No final scores for week " + w + " in the data yet. Run the MaxPreps sync after the games, then try again.");
    for (const t of L.teams) if (t.cpu) setBestLineup(t);
    for (const t of L.teams) t.history[w] = t.lineup.slice();
    L.currentWeek = w + 1; // makes week w's points visible
    L.results[w] = matchupsFor(w).map(m => ({ ...m, ptsA: teamWeekPoints(team(m.a), w), ptsB: teamWeekPoints(team(m.b), w) }));
    const lastWeek = L.regWeeks + (L.playoffTeams >= 4 ? 2 : 1);
    if (w >= lastWeek || w >= totalWeeks()) {
      L.phase = "done";
      const c = champion();
      log("info", c ? c.id : null, c ? "🏆 " + c.name + " win the league championship!" : "Season complete");
    } else {
      if (w + 1 > L.regWeeks) setupPlayoffs(w + 1);
      cpuWaivers();
      for (const t of L.teams) if (t.cpu) setBestLineup(t);
      log("info", null, "Week " + w + " final. Week " + (w + 1) + " is open.");
    }
    save();
  }

  window.Engine = {
    SLOTS, BENCH, ROSTER_MAX, POSITIONS, POS_MAX, SCORING, PA_TIERS,
    D, loadData, player, school, totalWeeks, weekHasResults, gameFor, opponentLabel, scoreLine,
    get L() { return L; }, get me() { return me; }, save, load, reset, setPersist, setState, setMe, createLeague, team, userTeam, ownerOf,
    isCommissioner, claimTeam, renameTeam, releaseTeam, startDraft, proposeTrade, respondTrade, cancelTrade,
    projection, seasonPoints, weekPoints, completedWeek, value, replacementLevels,
    onTheClock, draftDone, draftOrderTeam, availablePlayers, canRoster, makePick, cpuChoice, cpuPick, simDraftUntilUser,
    eligible, bench, emptyStarters: (t) => t.lineup.filter(x => !x).length, setBestLineup, movePlayer, lineupFor, teamWeekPoints, teamWeekProjection,
    addDrop, evaluateTrade, executeTrade, matchupsFor, standings, champion, seasonOver, advanceWeek,
  };
})();
