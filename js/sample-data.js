// Generates a SAMPLE season: real CCS school names, FICTIONAL players and stats.
// It runs only when data/league-data.json (real MaxPreps data) is missing.
// The output has the same shape that scripts/maxpreps_sync.py writes.
(function () {
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const FIRST = ["Jalen","Marcus","Tyler","Isaiah","Mateo","Ethan","Caleb","Jaden","Noah","Elijah","Diego","Luca","Malik","Andrew","Gabriel","Xavier","Cole","Dominic","Aiden","Josiah","Nico","Brandon","Kai","Julian","Trey","Damon","Owen","Rafael","Sione","Tevita","Micah","Evan","Cameron","Jordan","Devin","Logan","Miles","Adrian","Kobe","Santiago","Ryan","Darius","Chase","Bryce","Liam","Tanner","Austin","Jacob","Max","Kenji"];
  const LAST = ["Johnson","Garcia","Nguyen","Martinez","Williams","Lopez","Tuilagi","Fifita","Brown","Ramirez","Chen","Davis","Hernandez","Moore","Taylor","Anderson","Thomas","Jackson","White","Harris","Clark","Lewis","Robinson","Walker","Young","Allen","King","Wright","Scott","Torres","Hill","Flores","Green","Adams","Nelson","Baker","Rivera","Campbell","Mitchell","Carter","Roberts","Gomez","Phillips","Evans","Turner","Diaz","Parker","Cruz","Edwards","Collins","Reyes","Stewart","Morris","Morales","Murphy","Cook","Rogers","Gutierrez","Ortiz","Kim"];
  const CLASSES = ["Sr.", "Jr.", "So."];

  // Round robin by the circle method: one list of [home, away] pairs per round.
  function roundRobin(ids) {
    const list = ids.slice();
    if (list.length % 2) list.push(null);
    const n = list.length, rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = list[i], b = list[n - 1 - i];
        if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]);
      }
      rounds.push(pairs);
      list.splice(1, 0, list.pop());
    }
    return rounds;
  }

  function poisson(r, lambda) {
    let L = Math.exp(-lambda), k = 0, p = 1;
    do { k++; p *= r(); } while (p > L);
    return k - 1;
  }
  function pickWeighted(r, items, key) {
    const total = items.reduce((s, x) => s + x[key], 0);
    let roll = r() * total;
    for (const x of items) { roll -= x[key]; if (roll <= 0) return x; }
    return items[items.length - 1];
  }
  function add(o, k, v) { o[k] = (o[k] || 0) + v; }

  window.generateSampleData = function (schools, weeks, seed) {
    weeks = weeks || 10;
    const r = rng(seed || 2025);
    const usedNames = new Set();
    const name = () => {
      for (;;) {
        const n = FIRST[Math.floor(r() * FIRST.length)] + " " + LAST[Math.floor(r() * LAST.length)];
        if (!usedNames.has(n)) { usedNames.add(n); return n; }
      }
    };
    const players = [];
    const bySchool = {};
    const usedNums = {};
    const jersey = (sid, lo, hi) => {
      usedNums[sid] = usedNums[sid] || new Set();
      for (;;) { const n = lo + Math.floor(r() * (hi - lo + 1)); if (!usedNums[sid].has(n)) { usedNums[sid].add(n); return n; } }
    };
    for (const s of schools) {
      const roster = [];
      const mk = (pos, share, lo, hi) => {
        const p = { id: s.id + "-" + pos.toLowerCase() + roster.length, name: name(), school: s.id, pos,
          num: jersey(s.id, lo, hi), cls: CLASSES[Math.floor(r() * 3)], share: share * (0.7 + r() * 0.6), stats: {} };
        roster.push(p);
        return p;
      };
      mk("QB", 1, 1, 19); mk("QB", 0.08, 1, 19);
      mk("RB", 1.0, 20, 39); mk("RB", 0.55, 20, 39); mk("RB", 0.2, 20, 39);
      mk("WR", 1.0, 1, 19); mk("WR", 0.75, 1, 19); mk("WR", 0.5, 80, 89); mk("WR", 0.25, 80, 89);
      mk("TE", 0.45, 80, 89); mk("TE", 0.12, 80, 89);
      mk("K", 1, 1, 49);
      roster.push({ id: "DEF-" + s.id, name: s.name + " Defense", school: s.id, pos: "DEF", num: null, cls: "", share: 1, stats: {} });
      bySchool[s.id] = roster;
      players.push(...roster);
    }

    // Sim one team's offense in one game; return points scored.
    function simOffense(s, oppStrength, week) {
      const roster = bySchool[s.id];
      const edge = (s.strength - oppStrength) / 10;
      const st = (p) => (p.stats[week] = p.stats[week] || {});
      const qbs = roster.filter(p => p.pos === "QB");
      const qb = r() < 0.92 ? qbs[0] : qbs[1];
      const runners = roster.filter(p => p.pos === "RB" || p === qb).map(p => ({ p, w: p.pos === "QB" ? 0.35 : p.share }));
      const catchers = roster.filter(p => p.pos === "WR" || p.pos === "TE" || (p.pos === "RB" && p.share > 0.5))
        .map(p => ({ p, w: p.pos === "RB" ? 0.3 : p.share }));
      const tds = poisson(r, Math.max(0.6, 3.4 + edge * 3.5));
      const fgs = poisson(r, 0.7);
      const passAtt = 18 + Math.floor(r() * 18);
      const compPct = 0.5 + r() * 0.2 + edge * 0.05;
      let comps = Math.round(passAtt * compPct);
      let passYds = 0;
      for (let i = 0; i < comps; i++) {
        const c = pickWeighted(r, catchers, "w").p;
        const y = Math.max(-2, Math.round(4 + r() * r() * 40 + edge * 4));
        add(st(c), "rec", 1); add(st(c), "recYds", y); passYds += y;
      }
      add(st(qb), "passAtt", passAtt); add(st(qb), "passCmp", comps); add(st(qb), "passYds", passYds);
      add(st(qb), "int", poisson(r, Math.max(0.2, 0.9 - edge)));
      const carries = 22 + Math.floor(r() * 16);
      for (let i = 0; i < carries; i++) {
        const c = pickWeighted(r, runners, "w").p;
        add(st(c), "rushAtt", 1); add(st(c), "rushYds", Math.round(-2 + r() * r() * 22 + edge * 3));
      }
      for (let i = 0; i < tds; i++) {
        if (r() < 0.45) { add(st(qb), "passTD", 1); add(st(pickWeighted(r, catchers, "w").p), "recTD", 1); }
        else add(st(pickWeighted(r, runners, "w").p), "rushTD", 1);
      }
      if (r() < 0.12) add(st(qb), "fumLost", 1);
      const k = roster.find(p => p.pos === "K");
      const xpm = tds - (r() < 0.15 ? 1 : 0) * Math.min(tds, 1);
      add(st(k), "xpm", Math.max(0, xpm)); add(st(k), "xpa", tds);
      for (let i = 0; i < fgs; i++) {
        const dist = 20 + Math.floor(r() * 32);
        if (r() < (dist < 40 ? 0.85 : dist < 50 ? 0.6 : 0.35)) add(st(k), dist < 40 ? "fg0_39" : dist < 50 ? "fg40_49" : "fg50", 1);
        else add(st(k), "fgMiss", 1);
      }
      const ks = k.stats[week];
      return tds * 6 + (ks.xpm || 0) + 3 * ((ks.fg0_39 || 0) + (ks.fg40_49 || 0) + (ks.fg50 || 0));
    }

    const games = [];
    const rounds = roundRobin(schools.map(s => s.id));
    const sch = Object.fromEntries(schools.map(s => [s.id, s]));
    for (let w = 1; w <= weeks; w++) {
      for (const [h, a] of rounds[(w - 1) % rounds.length]) {
        const hs = simOffense(sch[h], sch[a].strength - 0.5, w);
        const as = simOffense(sch[a], sch[h].strength + 0.5, w);
        games.push({ week: w, home: h, away: a, homeScore: hs, awayScore: as });
        for (const [me, opp, pa] of [[h, a, as], [a, h, hs]]) {
          const d = bySchool[me].find(p => p.pos === "DEF");
          const edge = (sch[me].strength - sch[opp].strength) / 10;
          d.stats[w] = { ptsAllowed: pa, sacks: poisson(r, 2 + edge * 2), defInt: poisson(r, 0.8 + edge),
            fumRec: poisson(r, 0.5), defTD: r() < 0.1 ? 1 : 0, safety: r() < 0.03 ? 1 : 0 };
        }
      }
    }
    for (const p of players) delete p.share;
    return {
      source: "sample",
      season: 2025,
      weeks,
      generatedAt: new Date().toISOString(),
      schools: schools.map(({ strength, ...s }) => s),
      games,
      players,
    };
  };
})();
