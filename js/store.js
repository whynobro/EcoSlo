// Where the league lives.
//   shared: in the artifact's shared database, so friends play in one league.
//   local:  in this browser's localStorage (opened from disk, or no database).
// Every change runs through Store.mutate(fn): in shared mode it takes a short
// lock, re-reads the latest league, applies fn, and writes the result back,
// so two managers acting at the same moment don't overwrite each other.
(function () {
  const E = window.Engine;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const tab = Math.random().toString(36).slice(2, 8);
  const CHUNK = 100000; // characters per imported-data part (doc limit is 256 KiB, escaping can nearly double it)

  const Store = {
    mode: "local",
    db: null,
    user: null,
    canWrite: true,
    isOwner: false,
    names: {},       // user id -> display name, resolved each render
    status: "",      // "", "loading", "offline"
    busy: false,
  };
  let onChange = () => {};
  let stateRef, lockRef, dataMetaRef;
  let dataRev = null;

  // Ask the runtime for a capability, giving up after a few seconds outside the viewer.
  async function use(name) {
    if (!window.claude || typeof window.claude.use !== "function") return null;
    try { return await Promise.race([window.claude.use(name), sleep(10000).then(() => null)]); } catch (e) { return null; }
  }

  Store.init = async function (changed) {
    onChange = changed;
    const [db, user] = await Promise.all([use("db"), use("user")]);
    const id = user ? await user.id() : null;
    if (!db || !id) { // single-player fallback
      E.setMe("local");
      E.load();
      return "local";
    }
    Store.mode = "shared";
    Store.db = db;
    Store.user = user;
    E.setMe(id);
    E.setPersist(() => {}); // the mutate() wrapper writes instead
    Store.isOwner = await user.isOwner();
    const cw = await user.can("data.write");
    Store.canWrite = cw !== false;
    stateRef = db.doc("league/state");
    lockRef = db.doc("league/lock");
    dataMetaRef = db.doc("leaguedata/meta");

    // Shared player data imported by the commissioner (else the built-in sample).
    await loadSharedData();
    dataMetaRef.onSnapshot(async (snap) => {
      const rev = snap.exists ? snap.data().rev : null;
      if (rev !== dataRev) { await loadSharedData(); onChange(); }
    }, () => {});

    Store.status = "loading";
    let first = true;
    const timer = setTimeout(() => { if (first) { Store.status = "offline"; onChange(); } }, 10000);
    stateRef.onSnapshot((snap) => {
      const lg = snap.exists ? snap.data().league : null;
      E.setState(lg ? clone(lg) : null);
      if (!snap.metadata.fromCache) { first = false; clearTimeout(timer); Store.status = ""; }
      refreshNames();
      onChange();
    }, (err) => {
      clearTimeout(timer);
      Store.status = "offline";
      onChange();
      console.warn("league listener stopped", err && err.code);
    });
    return "shared";
  };

  async function loadSharedData() {
    if (!dataMetaRef) return;
    try {
      const meta = await dataMetaRef.get();
      if (!meta.exists || !meta.data().parts) {
        if (dataRev !== null || !E.D.data) E.loadData(window.generateSampleData(window.CCS_SCHOOLS, 10, 2025));
        dataRev = null;
        return;
      }
      const { parts, rev } = meta.data();
      const chunks = await Promise.all([...Array(parts)].map((_, i) => Store.db.doc("leaguedata/p" + i).get()));
      const text = chunks.map(c => (c.exists ? c.data().text : "")).join("");
      E.loadData(JSON.parse(text));
      dataRev = rev;
    } catch (e) {
      console.warn("couldn't load shared data, using sample", e);
      if (!E.D.data) E.loadData(window.generateSampleData(window.CCS_SCHOOLS, 10, 2025));
    }
  }

  async function refreshNames() {
    if (!Store.user || !E.L) return;
    const ids = [...new Set(E.L.teams.map(t => t.ownerId).concat(E.L.commissioner).filter(Boolean))];
    if (!ids.length) return;
    const ps = await Store.user.profiles(ids);
    let changed = false;
    for (const id of ids) {
      const n = (ps[id] && ps[id].name) || "";
      if (Store.names[id] !== n) { Store.names[id] = n; changed = true; }
    }
    if (changed) onChange();
  }

  // Display name for a team's manager.
  Store.managerName = function (t) {
    if (!t.ownerId) return (t.manager || "CPU") + " (CPU)";
    if (t.ownerId === E.me) return "You";
    return Store.names[t.ownerId] || "A friend";
  };

  async function withLock(work) {
    const holder = E.me + ":" + tab;
    let got = false;
    for (let i = 0; i < 24 && !got; i++) {
      const r = await lockRef.acquire({ holder, ttlMs: 5000 });
      got = r.acquired;
      if (!got) await sleep(200 + Math.random() * 300);
    }
    if (!got) throw new Error("The league is busy saving someone else's move. Try again in a moment.");
    try { return await work(); }
    finally { lockRef.acquire({ holder, ttlMs: 1000 }).catch(() => {}); } // shorten the lease so others go next
  }

  // Apply fn to the latest league and save it. fn may throw to cancel.
  Store.mutate = async function (fn) {
    if (Store.mode === "local") { const r = fn(); E.save(); return r; }
    if (!Store.canWrite) throw new Error("You have view-only access. Ask the league owner to share the page with you as a Contributor.");
    Store.busy = true;
    try {
      return await withLock(async () => {
        const snap = await stateRef.get();
        const before = snap.exists ? snap.data() : null;
        E.setState(before && before.league ? clone(before.league) : null);
        const result = fn();
        const after = E.L;
        if (after) await stateRef.set({ league: clone(after), rev: ((before && before.rev) || 0) + 1, at: Date.now() });
        else await stateRef.delete();
        return result;
      });
    } finally { Store.busy = false; }
  };

  // Commissioner: share a league-data.json with everyone in the league.
  Store.importData = async function (data) {
    if (Store.mode === "local") { localStorage.setItem("ccsFantasyData", JSON.stringify(data)); return "reload"; }
    const text = JSON.stringify(data);
    const parts = Math.ceil(text.length / CHUNK);
    for (let i = 0; i < parts; i++) await Store.db.doc("leaguedata/p" + i).set({ text: text.slice(i * CHUNK, (i + 1) * CHUNK) });
    await dataMetaRef.set({ parts, rev: Date.now() });
    await loadSharedData();
    return "ok";
  };
  Store.clearImportedData = async function () {
    if (Store.mode === "local") { localStorage.removeItem("ccsFantasyData"); return "reload"; }
    await dataMetaRef.delete();
    await loadSharedData();
    return "ok";
  };

  window.Store = Store;
})();
