// UI: hash routing and rendering. State and rules live in engine.js.
(function () {
  const E = window.Engine;
  const $ = (sel, el = document) => el.querySelector(sel);
  const app = $("#app");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => (n == null ? "–" : (Math.round(n * 100) / 100).toFixed(2));
  const fmt1 = (n) => (n == null ? "–" : (Math.round(n * 10) / 10).toFixed(1));

  // ---------- Toast & modal ----------
  function toast(msg, kind) {
    document.querySelectorAll(".toast").forEach(x => x.remove());
    const t = document.createElement("div");
    t.className = "toast " + (kind || "");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add("show"), 10);
    setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 3200);
  }
  function modal(html, onMount) {
    closeModal();
    const m = document.createElement("div");
    m.className = "modal-backdrop";
    m.innerHTML = `<div class="modal" role="dialog"><button class="modal-close" aria-label="Close">×</button>${html}</div>`;
    m.addEventListener("click", (e) => { if (e.target === m || e.target.classList.contains("modal-close")) closeModal(); });
    document.body.appendChild(m);
    if (onMount) onMount(m);
  }
  // In-page confirmation dialog (native browser dialogs are blocked in some embeds).
  function askConfirm(message, yesLabel, onYes) {
    modal(`<h3>${esc(message)}</h3><div class="pc-actions"><button class="btn primary" id="cf-yes">${esc(yesLabel)}</button><button class="btn ghost" id="cf-no">Cancel</button></div>`, (m) => {
      m.querySelector("#cf-yes").addEventListener("click", () => { closeModal(); onYes(); });
      m.querySelector("#cf-no").addEventListener("click", closeModal);
      m.querySelector("#cf-yes").focus();
    });
  }
  function closeModal() { const m = $(".modal-backdrop"); if (m) m.remove(); }
  function attempt(fn) {
    try { fn(); return true; } catch (e) { toast(e.message, "error"); return false; }
  }

  // ---------- Shared bits ----------
  function schoolBadge(sid) {
    const s = E.school(sid);
    return `<span class="sbadge" style="--c:${s.color}">${esc(s.short)}</span>`;
  }
  function playerCell(pid, opts = {}) {
    if (!pid) return `<span class="empty-slot">(Empty)</span>`;
    const p = E.player(pid);
    const s = E.school(p.school);
    return `<div class="pcell">
      <a href="javascript:void 0" class="pname" data-player="${esc(pid)}">${esc(p.name)}</a>
      <div class="pmeta">${esc(s.name)} - ${esc(p.pos)}${p.num != null ? " · #" + p.num : ""}${p.cls ? " · " + esc(p.cls) : ""}${opts.extra || ""}</div>
    </div>`;
  }
  function teamLink(t, cls) {
    return `<a href="#team?id=${t.id}" class="tlink ${cls || ""}"><span class="tdot" style="background:${t.color}"></span>${esc(t.name)}</a>`;
  }
  function record(t) {
    const r = E.standings().find(x => x.team.id === t.id);
    return `${r.w}-${r.l}${r.tie ? "-" + r.tie : ""}`;
  }
  function weekPicker(current, route, extra) {
    const max = E.L ? Math.max(E.L.currentWeek, 1) : 1;
    const last = Math.min(E.totalWeeks(), E.L.regWeeks + (E.L.playoffTeams >= 4 ? 2 : 1));
    let opts = "";
    for (let w = 1; w <= last; w++) opts += `<option value="${w}" ${w === current ? "selected" : ""} ${w > max ? "disabled" : ""}>Week ${w}${w > E.L.regWeeks ? " (Playoffs)" : ""}</option>`;
    return `<select class="weeksel" onchange="location.hash='${route}?week='+this.value+'${extra || ""}'">${opts}</select>`;
  }
  const qs = () => Object.fromEntries(new URLSearchParams((location.hash.split("?")[1] || "")));

  // ---------- Header ----------
  function renderNav(route) {
    const L = E.L;
    const tabs = L ? [
      ["league", "League"], ["team", "My Team"], ["matchup", "Matchup"], ["players", "Players"],
      ["draft", L.phase === "draft" ? "Draft Room" : "Draft Results"], ["scores", "CCS Scores"], ["commish", "Commissioner"],
    ] : [];
    $("#nav").innerHTML = tabs.map(([r, label]) => `<a href="#${r}" class="${route === r ? "active" : ""} ${r === "draft" && L.phase === "draft" ? "live" : ""}">${label}</a>`).join("");
    $("#league-name").textContent = L ? L.name : "";
    const info = $("#week-info");
    if (!L) info.textContent = "";
    else if (L.phase === "draft") info.textContent = "Draft in progress";
    else if (L.phase === "done") info.textContent = "Season complete";
    else info.textContent = `Week ${L.currentWeek}${L.currentWeek > L.regWeeks ? " · Playoffs" : ""}`;
    $("#sample-banner").hidden = E.D.data.source !== "sample";
  }

  // ---------- Setup ----------
  function viewSetup() {
    const d = E.D.data;
    app.innerHTML = `
    <section class="card setup">
      <h1>Create your CCS fantasy league</h1>
      <p class="muted">${d.schools.length} Central Coast Section programs · ${d.players.length} players · ${E.totalWeeks()}-week ${d.season} season
        · data: <b>${d.source === "sample" ? "sample (fictional players)" : "MaxPreps"}</b></p>
      <form id="setup-form" class="form-grid">
        <label>League name<input name="leagueName" value="CCS Gridiron League" required maxlength="40"></label>
        <label>Your team name<input name="teamName" value="" placeholder="e.g. Crystal Springs Crushers" required maxlength="32"></label>
        <label>Manager name<input name="managerName" value="" placeholder="You" maxlength="24"></label>
        <label>Number of teams
          <select name="teamCount">${[6, 8, 10, 12].map(n => `<option ${n === 10 ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>Draft position
          <select name="draftSlot"><option value="random">Random</option>${[...Array(12)].map((_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("")}</select></label>
        <div class="form-actions"><button class="btn primary big">Create league &amp; go to draft</button></div>
      </form>
      <div class="rules">
        <h3>League format</h3>
        <ul>
          <li>Head-to-head points, Yahoo-style half-PPR scoring</li>
          <li>Starters: ${E.SLOTS.join(", ")} + ${E.BENCH} bench</li>
          <li>Snake draft against CPU managers, then free agency and trades all season</li>
          <li>Regular season weeks 1-${Math.max(1, E.totalWeeks() - 2)}, top 4 make the playoffs</li>
        </ul>
        <p class="muted">Schools: ${d.schools.map(s => esc(s.name)).join(", ")}</p>
      </div>
    </section>`;
    $("#setup-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      f.teamCount = +f.teamCount;
      if (f.draftSlot !== "random" && +f.draftSlot > f.teamCount) f.draftSlot = String(f.teamCount);
      E.createLeague(f);
      location.hash = "#draft";
    });
  }

  // ---------- Draft ----------
  let draftTimer = null;
  function scheduleCpuPicks(fast) {
    clearTimeout(draftTimer);
    const L = E.L;
    if (L.phase !== "draft" || E.draftDone()) return;
    if (!E.team(E.onTheClock()).cpu) return;
    draftTimer = setTimeout(() => {
      if (location.hash.startsWith("#draft") && E.L && E.L.phase === "draft") {
        E.cpuPick();
        render();
      }
    }, fast ? 0 : 450);
  }
  function viewDraft() {
    const L = E.L;
    const q = qs();
    const posF = q.pos || "ALL";
    const n = L.teamCount;
    const live = L.phase === "draft";
    const clock = live ? E.team(E.onTheClock()) : null;
    const userUp = clock && !clock.cpu;
    const me = E.userTeam();
    const pickNo = L.draft.picks.length + 1;
    const myNext = live ? (() => { for (let i = L.draft.picks.length; i < n * L.draft.rounds; i++) if (E.draftOrderTeam(i) === me.id) return i + 1; return null; })() : null;

    const avail = live ? E.availablePlayers()
      .filter(p => posF === "ALL" || p.pos === posF)
      .sort((a, b) => b.proj - a.proj).slice(0, 80) : [];
    const ranks = {};
    E.D.data.players.slice().sort((a, b) => b.proj - a.proj).forEach((p, i) => (ranks[p.id] = i + 1));

    let board = `<div class="board" style="grid-template-columns: 44px repeat(${n}, minmax(92px,1fr))"><div class="bh"></div>`;
    for (let i = 0; i < n; i++) { const t = E.team(L.draft.order[i]); board += `<div class="bh ${t.cpu ? "" : "me"}" title="${esc(t.name)}">${esc(t.name)}</div>`; }
    for (let r = 0; r < L.draft.rounds; r++) {
      board += `<div class="br">R${r + 1}</div>`;
      for (let c = 0; c < n; c++) {
        const idx = r * n + (r % 2 === 0 ? c : n - 1 - c);
        const pk = L.draft.picks[idx];
        const p = pk && E.player(pk.pid);
        const cur = live && idx === L.draft.picks.length;
        board += `<div class="bc ${p ? "pos-" + p.pos : ""} ${cur ? "cur" : ""} ${E.team(L.draft.order[c]).cpu ? "" : "mine"}">${p ? `<b data-player="${p.id}">${esc(p.name)}</b><span>${p.pos} · ${esc(E.school(p.school).short)}</span>` : `<span class="pk">${idx + 1}</span>`}</div>`;
      }
    }
    board += `</div>`;

    app.innerHTML = `
    ${live ? `<section class="clock ${userUp ? "you" : ""}">
      <div><div class="clock-label">${userUp ? "You're on the clock!" : "On the clock"}</div>
        <div class="clock-team">${esc(clock.name)} <span class="muted">· Round ${Math.floor((pickNo - 1) / n) + 1}, Pick ${pickNo} overall</span></div></div>
      <div class="clock-actions">
        ${userUp ? `<button class="btn" id="autopick">Auto-pick for me</button>` : `<button class="btn" id="skip">Skip to my pick${myNext ? " (#" + myNext + ")" : ""}</button>`}
        <button class="btn ghost" id="autodraft">Auto-draft rest</button>
      </div></section>` : `<section class="card"><h2>Draft results</h2><p class="muted">${L.draft.picks.length} picks. Your picks are highlighted.</p></section>`}
    <div class="draft-layout ${live ? "" : "done"}">
      ${live ? `<section class="card avail">
        <div class="card-head"><h3>Available players</h3>
          <div class="chips">${["ALL", ...E.POSITIONS].map(p => `<a class="chip ${p === posF ? "on" : ""}" href="#draft?pos=${p}">${p}</a>`).join("")}</div></div>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Rk</th><th>Player</th><th class="num">Proj/G</th><th></th></tr></thead>
          <tbody>${avail.map(p => `<tr><td class="muted">${ranks[p.id]}</td><td>${playerCell(p.id)}</td><td class="num">${fmt1(p.proj)}</td>
            <td><button class="btn sm primary" data-draft="${p.id}" ${userUp && E.canRoster(me, p.id) ? "" : "disabled"}>Draft</button></td></tr>`).join("")}</tbody>
        </table></div></section>
      <section class="card myroster"><h3>My roster (${me.roster.length}/${E.ROSTER_MAX})</h3>
        <ul class="plain">${me.roster.map(id => { const p = E.player(id); return `<li><span class="pos-tag pos-${p.pos}">${p.pos}</span> <a href="javascript:void 0" data-player="${id}">${esc(p.name)}</a> <span class="muted">${esc(E.school(p.school).short)}</span></li>`; }).join("") || `<li class="muted">No picks yet</li>`}</ul>
        <p class="muted small">Need: ${E.POSITIONS.filter(pos => !me.roster.some(id => E.player(id).pos === pos)).join(", ") || "all positions covered"}</p>
      </section>` : ""}
      <section class="card boardcard"><h3>Draft board</h3><div class="table-wrap">${board}</div></section>
    </div>`;

    app.querySelectorAll("[data-draft]").forEach(b => b.addEventListener("click", () => {
      if (attempt(() => E.makePick(b.dataset.draft))) { toast("You drafted " + E.player(b.dataset.draft).name, "ok"); render(); }
    }));
    const on = (id, fn) => { const el = $("#" + id); if (el) el.addEventListener("click", fn); };
    on("autopick", () => { const p = E.cpuChoice(me); if (attempt(() => E.makePick(p.id))) { toast("Auto-picked " + p.name, "ok"); render(); } });
    on("skip", () => { E.simDraftUntilUser(false); render(); });
    on("autodraft", () => askConfirm("Let the computer draft the rest of your team?", "Auto-draft", () => { E.simDraftUntilUser(true); render(); }));
    if (live) scheduleCpuPicks();
    if (!live && L.draft.picks.length && sessionStorage.getItem("ccsDraftCelebrated") !== L.created) {
      try { sessionStorage.setItem("ccsDraftCelebrated", L.created); } catch (e) { /* ignore */ }
      toast("Draft complete! Set your lineup for Week 1.", "ok");
    }
  }

  // ---------- Team ----------
  let moving = null; // pid being moved
  function viewTeam() {
    const L = E.L;
    const q = qs();
    const t = E.team(q.id != null ? +q.id : L.userTeam);
    const week = Math.min(+(q.week || L.currentWeek), L.currentWeek);
    const mine = t.id === L.userTeam;
    const editable = mine && week === L.currentWeek && L.phase === "season";
    const lineup = E.lineupFor(t, week);
    const benchIds = t.roster.filter(id => !lineup.includes(id));
    const st = E.standings().find(r => r.team.id === t.id);
    const past = week < L.currentWeek;

    const row = (slot, slotIdx, pid) => {
      const p = pid && E.player(pid);
      const canTarget = moving && slotIdx >= 0 && E.eligible(slot, E.player(moving).pos) && pid !== moving;
      const benchTarget = moving && slotIdx === -1 && lineup.includes(moving) && pid == null;
      const opp = p ? E.opponentLabel(p.school, week) : "";
      const pts = p ? E.weekPoints(pid, week) : null;
      return `<tr class="${moving === pid && pid ? "moving" : ""} ${canTarget ? "target" : ""}">
        <td><span class="slot ${slotIdx >= 0 ? "" : "bn"}">${slot}</span></td>
        <td>${editable ? (moving ? (canTarget || benchTarget ? `<button class="btn sm primary" data-target="${slotIdx}">Here</button>` : (moving === pid ? `<button class="btn sm" data-cancel>Cancel</button>` : "")) : (pid ? `<button class="btn sm" data-move="${pid}">Move</button>` : "")) : ""}</td>
        <td>${playerCell(pid)}</td>
        <td>${p ? (opp === "BYE" ? `<span class="bye">BYE</span>` : esc(opp)) : ""}</td>
        <td class="num">${p ? fmt1(E.projection(pid, week)) : ""}</td>
        <td class="num pts">${p && past ? fmt(pts) : p ? `<span class="muted">–</span>` : ""}</td>
        <td class="num muted">${p ? fmt1(E.seasonPoints(pid, E.completedWeek()).avg) : ""}</td>
        <td>${mine && pid && L.phase === "season" ? `<button class="btn sm ghost" data-drop="${pid}" title="Drop">Drop</button>` : ""}</td>
      </tr>`;
    };
    const head = `<thead><tr><th>Pos</th><th></th><th>Player</th><th>Opp</th><th class="num">Proj</th><th class="num">${past ? "Fan Pts" : "Pts"}</th><th class="num">Avg</th><th></th></tr></thead>`;
    const benchRows = benchIds.map(id => row("BN", -1, id)).join("") + (moving && lineup.includes(moving) ? row("BN", -1, null) : "");
    const matchup = E.matchupsFor(week).find(m => m.a === t.id || m.b === t.id);
    const oppT = matchup ? E.team(matchup.a === t.id ? matchup.b : matchup.a) : null;

    app.innerHTML = `
    <section class="team-hero" style="--tc:${t.color}">
      <div class="avatar">${esc(t.name.split(/\s+/).map(w => w[0]).join("").slice(0, 3))}</div>
      <div class="grow"><h1>${esc(t.name)}</h1>
        <div class="muted">${esc(t.manager)} · ${record(t)} · ${ordinal(st.rank)} place · ${fmt(st.pf)} PF</div></div>
      <div class="hero-actions">
        ${weekPicker(week, "#team", "&id=" + t.id)}
        ${editable ? `<button class="btn" id="bestlineup">Start Active Players</button>` : ""}
        ${!mine && L.phase === "season" ? `<a class="btn" href="#trade?team=${t.id}">Propose trade</a>` : ""}
        <select class="weeksel" onchange="location.hash='#team?id='+this.value">${L.teams.map(x => `<option value="${x.id}" ${x.id === t.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
      </div>
    </section>
    ${oppT ? `<a class="matchup-strip" href="#matchup?week=${week}&team=${t.id}">
      <span>Week ${week}${matchup.label ? " · " + matchup.label : ""}: vs <b>${esc(oppT.name)}</b></span>
      <span class="score">${past ? fmt(E.teamWeekPoints(t, week)) + " - " + fmt(E.teamWeekPoints(oppT, week)) : "Proj " + fmt1(E.teamWeekProjection(t, week)) + " - " + fmt1(E.teamWeekProjection(oppT, week))}</span></a>` : ""}
    ${editable && moving ? `<div class="hint">Moving <b>${esc(E.player(moving).name)}</b>: pick a highlighted slot.</div>` : ""}
    ${editable && !moving && E.emptyStarters(t) ? `<div class="hint">⚠️ You have ${E.emptyStarters(t)} empty starting slot(s). Use <b>Move</b> or <b>Start Active Players</b> to fill them.</div>` : ""}
    ${L.phase === "draft" ? `<div class="hint">The draft isn't finished yet. <a href="#draft">Go to the draft room</a>.</div>` : ""}
    <section class="card"><h3>Starters</h3><div class="table-wrap"><table class="tbl roster">${head}<tbody>${E.SLOTS.map((s, i) => row(s, i, lineup[i])).join("")}</tbody></table></div></section>
    <section class="card"><h3>Bench</h3><div class="table-wrap"><table class="tbl roster">${head}<tbody>${benchRows || `<tr><td colspan="8" class="muted">Empty</td></tr>`}</tbody></table></div></section>`;

    app.querySelectorAll("[data-move]").forEach(b => b.addEventListener("click", () => { moving = b.dataset.move; render(); }));
    app.querySelectorAll("[data-cancel]").forEach(b => b.addEventListener("click", () => { moving = null; render(); }));
    app.querySelectorAll("[data-target]").forEach(b => b.addEventListener("click", () => {
      attempt(() => E.movePlayer(t, moving, +b.dataset.target)); moving = null; render();
    }));
    app.querySelectorAll("[data-drop]").forEach(b => b.addEventListener("click", () => {
      const p = E.player(b.dataset.drop);
      askConfirm("Drop " + p.name + "? They'll become a free agent.", "Drop player", () => { if (attempt(() => E.addDrop(t, null, p.id))) toast("Dropped " + p.name); render(); });
    }));
    const bl = $("#bestlineup");
    if (bl) bl.addEventListener("click", () => { E.setBestLineup(t); E.save(); toast("Lineup optimized by projection", "ok"); render(); });
  }
  const ordinal = (n) => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");

  // ---------- Matchup ----------
  function viewMatchup() {
    const L = E.L;
    const q = qs();
    const week = Math.min(+(q.week || L.currentWeek), L.currentWeek, E.totalWeeks());
    const ms = E.matchupsFor(week);
    const tid = q.team != null ? +q.team : L.userTeam;
    const m = ms.find(x => x.a === tid || x.b === tid) || ms[0];
    if (!m) {
      app.innerHTML = `<section class="card"><h2>No matchup in week ${week}</h2><p class="muted">${week > L.regWeeks ? "Your team didn't make the playoffs or was eliminated." : ""}</p>${weekPicker(week, "#matchup")}</section>`;
      return;
    }
    const A = E.team(m.a === tid || m.b !== tid ? m.a : m.b), B = E.team(A.id === m.a ? m.b : m.a);
    const past = week < L.currentWeek;
    const la = E.lineupFor(A, week), lb = E.lineupFor(B, week);
    const pa = E.teamWeekPoints(A, week), pb = E.teamWeekPoints(B, week);
    const ja = E.teamWeekProjection(A, week), jb = E.teamWeekProjection(B, week);
    const winP = past ? (pa > pb ? 100 : pa < pb ? 0 : 50) : Math.round(100 / (1 + Math.exp(-(ja - jb) / 12)));
    const cell = (pid, side) => {
      const v = pid ? (past ? fmt(E.weekPoints(pid, week)) : fmt1(E.projection(pid, week))) : "";
      const p = pid ? E.player(pid) : null;
      const info = p ? playerCell(pid, { extra: " · " + esc(E.opponentLabel(p.school, week)) }) : `<span class="empty-slot">(Empty)</span>`;
      return side === "a" ? `<td>${info}</td><td class="num pts ${past ? "" : "proj"}">${v}</td>` : `<td class="num pts ${past ? "" : "proj"}">${v}</td><td class="right">${info}</td>`;
    };
    app.innerHTML = `
    <section class="mu-hero">
      <div class="mu-team"><div class="avatar" style="background:${A.color}">${esc(A.name[0])}</div>${teamLink(A)}<div class="muted small">${record(A)}</div>
        <div class="mu-score ${past && pa > pb ? "win" : ""}">${past ? fmt(pa) : fmt1(ja)}</div></div>
      <div class="mu-mid"><div class="muted">${m.label || "Week " + week}${m.label ? " · Week " + week : ""}</div>${weekPicker(week, "#matchup", "&team=" + tid)}
        <div class="muted small">${past ? "Final" : "Projected"}</div>
        <div class="winbar"><span style="width:${winP}%;background:${A.color}"></span><span style="width:${100 - winP}%;background:${B.color}"></span></div>
        <div class="small muted">${past ? "" : `Win probability ${winP}% – ${100 - winP}%`}</div></div>
      <div class="mu-team"><div class="avatar" style="background:${B.color}">${esc(B.name[0])}</div>${teamLink(B)}<div class="muted small">${record(B)}</div>
        <div class="mu-score ${past && pb > pa ? "win" : ""}">${past ? fmt(pb) : fmt1(jb)}</div></div>
    </section>
    <section class="card"><div class="table-wrap"><table class="tbl mu">
      <thead><tr><th>${esc(A.name)}</th><th class="num">${past ? "Pts" : "Proj"}</th><th class="c">Pos</th><th class="num">${past ? "Pts" : "Proj"}</th><th class="right">${esc(B.name)}</th></tr></thead>
      <tbody>${E.SLOTS.map((s, i) => `<tr>${cell(la[i], "a")}<td class="c"><span class="slot">${s}</span></td>${cell(lb[i], "b")}</tr>`).join("")}
      <tr class="tot"><td>Total</td><td class="num">${past ? fmt(pa) : fmt1(ja)}</td><td></td><td class="num">${past ? fmt(pb) : fmt1(jb)}</td><td></td></tr></tbody>
    </table></div></section>
    <section class="card"><h3>Week ${week} scoreboard</h3>${scoreboard(week)}</section>`;
  }

  function scoreboard(week) {
    const L = E.L;
    const past = week < L.currentWeek;
    const ms = E.matchupsFor(week);
    if (!ms.length) return `<p class="muted">No matchups.</p>`;
    return `<div class="scoreboard">${ms.map(m => {
      const A = E.team(m.a), B = E.team(m.b);
      const sa = past ? E.teamWeekPoints(A, week) : E.teamWeekProjection(A, week);
      const sb = past ? E.teamWeekPoints(B, week) : E.teamWeekProjection(B, week);
      const f = past ? fmt : fmt1;
      return `<a class="sb ${A.id === L.userTeam || B.id === L.userTeam ? "mine" : ""}" href="#matchup?week=${week}&team=${A.id}">
        ${m.label ? `<div class="sb-label">${m.label}</div>` : ""}
        <div class="sb-row ${past && sa > sb ? "win" : ""}"><span><span class="tdot" style="background:${A.color}"></span>${esc(A.name)}</span><b>${f(sa)}</b></div>
        <div class="sb-row ${past && sb > sa ? "win" : ""}"><span><span class="tdot" style="background:${B.color}"></span>${esc(B.name)}</span><b>${f(sb)}</b></div>
        <div class="sb-foot">${past ? "Final" : "Projected"}</div></a>`;
    }).join("")}</div>`;
  }

  // ---------- League home ----------
  function viewLeague() {
    const L = E.L;
    if (L.phase === "draft") { location.hash = "#draft"; return; }
    const rows = E.standings();
    const champ = L.phase === "done" ? E.champion() : null;
    const showWeek = L.phase === "done" ? E.completedWeek() : L.currentWeek;
    app.innerHTML = `
    ${champ ? `<section class="champ">🏆 <b>${esc(champ.name)}</b> (${esc(champ.manager)}) are the ${L.season} league champions!</section>` : ""}
    ${L.phase === "season" && E.L.userTeam != null ? `<section class="card cta">
      <div><b>Week ${L.currentWeek}</b> · ${E.weekHasResults(L.currentWeek) ? "Games for this week are final in the data." : "Waiting on final scores for this week."}
      <div class="muted small">Set your lineup, then score the week from here or from the Commissioner tab.</div>
      ${E.emptyStarters(E.userTeam()) ? `<div class="small" style="color:var(--loss);font-weight:700">⚠️ Your lineup has ${E.emptyStarters(E.userTeam())} empty starting slot(s).</div>` : ""}</div>
      <div><a class="btn" href="#team">Edit lineup</a> <button class="btn primary" id="advance" ${E.weekHasResults(L.currentWeek) ? "" : "disabled"}>Score week ${L.currentWeek} &amp; advance</button></div></section>` : ""}
    <div class="two-col">
      <section class="card"><h3>Standings</h3><div class="table-wrap"><table class="tbl standings">
        <thead><tr><th>Rank</th><th>Team</th><th>W-L-T</th><th class="num">Pts For</th><th class="num">Pts Agst</th><th>Streak</th></tr></thead>
        <tbody>${rows.map(r => `<tr class="${r.team.id === L.userTeam ? "me" : ""} ${r.rank === L.playoffTeams ? "cutline" : ""}">
          <td>${r.rank}</td><td>${teamLink(r.team)}<div class="muted small">${esc(r.team.manager)}</div></td>
          <td>${r.w}-${r.l}-${r.tie}</td><td class="num">${fmt(r.pf)}</td><td class="num">${fmt(r.pa)}</td><td>${r.streak}</td></tr>`).join("")}</tbody>
      </table></div><p class="muted small">Top ${L.playoffTeams} make the playoffs (weeks ${L.regWeeks + 1}-${L.regWeeks + (L.playoffTeams >= 4 ? 2 : 1)}).</p></section>
      <div>
        <section class="card"><div class="card-head"><h3>${L.phase === "done" ? "Final week" : "Week " + showWeek} matchups</h3>${weekPicker(showWeek, "#matchup")}</div>${scoreboard(showWeek)}</section>
        <section class="card"><h3>Recent activity</h3><ul class="feed">${L.transactions.slice(0, 15).map(tx => `<li><span class="tx tx-${tx.type}">${tx.type}</span>
          <div>${tx.team != null ? `<b>${esc(E.team(tx.team).name)}</b> · ` : ""}${esc(tx.desc)}<div class="muted small">Week ${tx.week}</div></div></li>`).join("") || `<li class="muted">Nothing yet</li>`}</ul></section>
      </div>
    </div>`;
    const adv = $("#advance");
    if (adv) adv.addEventListener("click", doAdvance);
  }
  function doAdvance() {
    const w = E.L.currentWeek;
    if (attempt(() => E.advanceWeek())) {
      const r = (E.L.results[w] || []).find(m => m.a === E.L.userTeam || m.b === E.L.userTeam);
      if (r) {
        const mineA = r.a === E.L.userTeam;
        const me = mineA ? r.ptsA : r.ptsB, them = mineA ? r.ptsB : r.ptsA;
        toast(`Week ${w} final: ${me > them ? "W" : me < them ? "L" : "T"} ${fmt(me)}-${fmt(them)}`, me >= them ? "ok" : "error");
      } else toast("Week " + w + " scored", "ok");
      location.hash = "#matchup?week=" + w;
      render();
    }
  }

  // ---------- Players ----------
  function viewPlayers() {
    const L = E.L;
    const q = qs();
    const pos = q.pos || "ALL", status = q.status || "FA", sch = q.school || "ALL", sort = q.sort || "pts", search = (q.q || "").toLowerCase();
    const cw = E.completedWeek();
    let list = E.D.data.players.filter(p => (pos === "ALL" || p.pos === pos || (pos === "FLEX" && ["RB", "WR", "TE"].includes(p.pos)))
      && (sch === "ALL" || p.school === sch) && (!search || p.name.toLowerCase().includes(search)));
    const owner = {};
    L.teams.forEach(t => t.roster.forEach(id => (owner[id] = t)));
    if (status === "FA") list = list.filter(p => !owner[p.id]);
    if (status === "TAKEN") list = list.filter(p => owner[p.id]);
    const rows = list.map(p => ({ p, sp: E.seasonPoints(p.id, cw), last: cw ? E.weekPoints(p.id, cw) : null, proj: E.projection(p.id, L.currentWeek) }));
    const keyf = { pts: r => r.sp.total, avg: r => r.sp.avg, proj: r => r.proj, last: r => r.last ?? -99, name: r => r.p.name };
    rows.sort((a, b) => sort === "name" ? a.p.name.localeCompare(b.p.name) : keyf[sort](b) - keyf[sort](a) || b.proj - a.proj);
    const me = E.userTeam();
    const link = (k, v) => { const o = { ...q, [k]: v }; return "#players?" + new URLSearchParams(o).toString(); };
    const th = (k, label) => `<th class="num sortable ${sort === k ? "on" : ""}"><a href="${link("sort", k)}">${label}</a></th>`;

    app.innerHTML = `
    <section class="card">
      <div class="card-head"><h2>Players</h2>
        <form id="psearch" class="inline"><input name="q" placeholder="Search players" value="${esc(q.q || "")}"><button class="btn sm">Search</button></form></div>
      <div class="filters">
        <div class="chips">${["ALL", "QB", "RB", "WR", "TE", "FLEX", "K", "DEF"].map(p => `<a class="chip ${p === pos ? "on" : ""}" href="${link("pos", p)}">${p}</a>`).join("")}</div>
        <div class="chips">${[["FA", "Free agents"], ["ALL", "All players"], ["TAKEN", "Rostered"]].map(([v, l]) => `<a class="chip ${v === status ? "on" : ""}" href="${link("status", v)}">${l}</a>`).join("")}</div>
        <select onchange="location.hash=this.value"><option value="${link("school", "ALL")}">All schools</option>${E.D.data.schools.map(s => `<option value="${link("school", s.id)}" ${s.id === sch ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
      </div>
      <div class="table-wrap"><table class="tbl players">
        <thead><tr><th></th><th>Player</th><th>Owner</th><th>Wk ${L.currentWeek}</th>${th("proj", "Proj")}${th("last", "Last")}${th("avg", "Avg")}${th("pts", "Fan Pts")}<th class="num">GP</th></tr></thead>
        <tbody>${rows.slice(0, 150).map(({ p, sp, last, proj }) => `<tr>
          <td>${owner[p.id] ? (owner[p.id].id === me.id ? `<button class="btn sm ghost" data-drop="${p.id}">Drop</button>` : `<a class="btn sm ghost" href="#trade?team=${owner[p.id].id}&get=${p.id}" title="Trade">⇄</a>`) : `<button class="btn sm add" data-add="${p.id}" ${L.phase === "season" ? "" : "disabled"} title="Add">+</button>`}</td>
          <td>${playerCell(p.id)}</td>
          <td>${owner[p.id] ? teamLink(owner[p.id], "small") : `<span class="muted">FA</span>`}</td>
          <td>${esc(E.opponentLabel(p.school, L.currentWeek))}</td>
          <td class="num">${fmt1(proj)}</td><td class="num">${fmt(last)}</td><td class="num">${fmt1(sp.avg)}</td><td class="num b">${fmt(sp.total)}</td><td class="num">${sp.gp}</td></tr>`).join("") || `<tr><td colspan="9" class="muted">No players match.</td></tr>`}</tbody>
      </table></div>
      ${rows.length > 150 ? `<p class="muted small">Showing 150 of ${rows.length}. Narrow the filters to see more.</p>` : ""}
    </section>`;
    $("#psearch").addEventListener("submit", (e) => { e.preventDefault(); location.hash = link("q", new FormData(e.target).get("q")); });
    app.querySelectorAll("[data-add]").forEach(b => b.addEventListener("click", () => addFlow(b.dataset.add)));
    app.querySelectorAll("[data-drop]").forEach(b => b.addEventListener("click", () => {
      const p = E.player(b.dataset.drop);
      askConfirm("Drop " + p.name + "? They'll become a free agent.", "Drop player", () => { if (attempt(() => E.addDrop(me, null, p.id))) toast("Dropped " + p.name); render(); });
    }));
  }
  function addFlow(pid) {
    const me = E.userTeam();
    const p = E.player(pid);
    if (E.canRoster(me, pid)) {
      if (attempt(() => E.addDrop(me, pid, null))) { toast("Added " + p.name + " to your bench", "ok"); render(); }
      return;
    }
    const opts = me.roster.slice().sort((a, b) => (E.player(a).pos === p.pos ? -1 : 0) - (E.player(b).pos === p.pos ? -1 : 0));
    modal(`<h3>Add ${esc(p.name)}</h3><p class="muted">Your roster is full${me.roster.length < E.ROSTER_MAX ? " at " + p.pos : ""}. Choose a player to drop:</p>
      <div class="table-wrap"><table class="tbl"><tbody>${opts.map(id => `<tr><td>${playerCell(id)}</td><td class="num">${fmt1(E.projection(id, E.L.currentWeek))}</td>
      <td><button class="btn sm" data-dropfor="${id}">Drop</button></td></tr>`).join("")}</tbody></table></div>`, (m) => {
      m.querySelectorAll("[data-dropfor]").forEach(b => b.addEventListener("click", () => {
        if (attempt(() => E.addDrop(me, pid, b.dataset.dropfor))) { closeModal(); toast("Added " + p.name, "ok"); render(); }
      }));
    });
  }

  // ---------- Player card ----------
  function playerCard(pid) {
    const p = E.player(pid);
    const s = E.school(p.school);
    const L = E.L;
    const cw = L ? E.completedWeek() : 0;
    const sp = E.seasonPoints(pid, cw);
    const owner = L && E.ownerOf(pid);
    const statCols = {
      QB: [["passCmp", "Cmp"], ["passAtt", "Att"], ["passYds", "PaYd"], ["passTD", "PaTD"], ["int", "Int"], ["rushYds", "RuYd"], ["rushTD", "RuTD"]],
      RB: [["rushAtt", "Car"], ["rushYds", "RuYd"], ["rushTD", "RuTD"], ["rec", "Rec"], ["recYds", "ReYd"], ["recTD", "ReTD"]],
      WR: [["rec", "Rec"], ["recYds", "ReYd"], ["recTD", "ReTD"], ["rushYds", "RuYd"], ["rushTD", "RuTD"]],
      TE: [["rec", "Rec"], ["recYds", "ReYd"], ["recTD", "ReTD"]],
      K: [["fg0_39", "FG 0-39"], ["fg40_49", "FG 40-49"], ["fg50", "FG 50+"], ["fgMiss", "Miss"], ["xpm", "PAT"]],
      DEF: [["ptsAllowed", "PA"], ["sacks", "Sack"], ["defInt", "Int"], ["fumRec", "FR"], ["defTD", "TD"], ["safety", "Saf"]],
    }[p.pos];
    let log = "";
    for (let w = 1; w <= cw; w++) {
      const g = E.gameFor(p.school, w);
      const st = p.stats[w] || {};
      let result = "";
      if (g && g.homeScore != null) {
        const us = g.home === p.school ? g.homeScore : g.awayScore, them = g.home === p.school ? g.awayScore : g.homeScore;
        result = `${us > them ? "W" : us < them ? "L" : "T"} ${us}-${them}`;
      }
      log += `<tr><td>${w}</td><td>${esc(E.opponentLabel(p.school, w))}</td><td>${result}</td>${statCols.map(([k]) => `<td class="num">${st[k] ?? (p.stats[w] ? 0 : "–")}</td>`).join("")}<td class="num b">${fmt(p.pts[w])}</td></tr>`;
    }
    modal(`
      <div class="pc-head" style="--c:${s.color}">
        <div class="pc-num">${p.num != null ? "#" + p.num : p.pos}</div>
        <div><h2>${esc(p.name)}</h2><div>${esc(s.name)} ${esc(s.mascot)} · ${p.pos}${p.cls ? " · " + esc(p.cls) : ""}</div>
        <div class="small">${esc(s.city)} · ${esc(s.league)} · ${owner ? "Rostered by " + esc(owner.name) : "Free agent"}</div></div>
      </div>
      <div class="pc-stats"><div><b>${fmt(sp.total)}</b><span>Fan Pts</span></div><div><b>${fmt1(sp.avg)}</b><span>Avg</span></div><div><b>${sp.gp}</b><span>GP</span></div>
        <div><b>${L ? fmt1(E.projection(pid, L.currentWeek)) : fmt1(p.proj)}</b><span>Proj Wk ${L ? L.currentWeek : 1}</span></div></div>
      <h3>Game log</h3>
      ${cw ? `<div class="table-wrap"><table class="tbl small"><thead><tr><th>Wk</th><th>Opp</th><th>Result</th>${statCols.map(([, l]) => `<th class="num">${l}</th>`).join("")}<th class="num">Pts</th></tr></thead><tbody>${log}</tbody></table></div>`
        : `<p class="muted">No completed weeks yet.</p>`}
      ${s.maxpreps ? `<p class="small"><a href="https://www.maxpreps.com${esc(s.maxpreps)}football/" target="_blank" rel="noopener">${esc(s.name)} on MaxPreps ↗</a></p>` : ""}
      ${L && L.phase === "season" ? `<div class="pc-actions">${!owner ? `<button class="btn primary" id="pc-add">Add player</button>` : owner.id === L.userTeam ? "" : `<a class="btn" href="#trade?team=${owner.id}&get=${pid}">Trade for player</a>`}</div>` : ""}
    `, (m) => {
      const add = m.querySelector("#pc-add");
      if (add) add.addEventListener("click", () => { closeModal(); addFlow(pid); });
      m.querySelectorAll("a[href^='#']").forEach(a => a.addEventListener("click", closeModal));
    });
  }

  // ---------- Trade ----------
  function viewTrade() {
    const L = E.L;
    const q = qs();
    const me = E.userTeam();
    const other = E.team(+q.team);
    if (!other || other.id === me.id) { location.hash = "#league"; return; }
    const preGet = q.get ? [q.get] : [];
    const side = (t, name, checked) => `<section class="card"><h3>${name}: ${esc(t.name)}</h3><div class="table-wrap"><table class="tbl"><tbody>
      ${t.roster.slice().sort((a, b) => E.POSITIONS.indexOf(E.player(a).pos) - E.POSITIONS.indexOf(E.player(b).pos)).map(id => `<tr><td><input type="checkbox" name="${name}" value="${id}" ${checked.includes(id) ? "checked" : ""}></td>
      <td>${playerCell(id)}</td><td class="num">${fmt1(E.projection(id, L.currentWeek))}</td></tr>`).join("")}</tbody></table></div></section>`;
    app.innerHTML = `<section class="card"><h2>Propose a trade with ${esc(other.manager)}</h2>
      <p class="muted">Pick the same number of players on each side. CPU managers accept trades that improve their team.</p></section>
      <form id="tradeform"><div class="two-col even">${side(me, "give", [])}${side(other, "get", preGet)}</div>
      <div class="form-actions"><button class="btn primary big">Send trade proposal</button> <a href="#team?id=${other.id}" class="btn ghost">Cancel</a></div></form>`;
    $("#tradeform").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const give = f.getAll("give"), get = f.getAll("get");
      const res = E.evaluateTrade(me, other, give, get);
      if (res.ok) { E.executeTrade(me, other, give, get); toast("Trade accepted! " + res.reason, "ok"); location.hash = "#team"; }
      else toast(res.reason, "error");
    });
  }

  // ---------- CCS scores ----------
  function viewScores() {
    const L = E.L;
    const q = qs();
    const cw = E.completedWeek();
    const week = +(q.week || Math.max(1, cw || 1));
    const games = E.D.gamesByWeek[week] || [];
    const total = E.totalWeeks();
    app.innerHTML = `<section class="card"><div class="card-head"><h2>CCS football scores</h2>
      <div class="chips">${[...Array(total)].map((_, i) => `<a class="chip ${i + 1 === week ? "on" : ""}" href="#scores?week=${i + 1}">Wk ${i + 1}</a>`).join("")}</div></div>
      <div class="hs-games">${games.map(g => {
        const show = week <= cw && g.homeScore != null;
        const row = (sid, sc, other) => `<div class="hs-row ${show && sc > other ? "win" : ""}">${schoolBadge(sid)}<span>${esc(E.school(sid).name)}</span><b>${show ? sc : ""}</b></div>`;
        return `<div class="hs-game">${row(g.away, g.awayScore, g.homeScore)}${row(g.home, g.homeScore, g.awayScore)}<div class="sb-foot">${show ? "Final" : week <= cw ? "No score" : "Upcoming (scores reveal when the fantasy week is scored)"}</div></div>`;
      }).join("") || `<p class="muted">No games this week.</p>`}</div></section>`;
  }

  // ---------- Commissioner ----------
  function viewCommish() {
    const L = E.L;
    const d = E.D.data;
    const weeksWithScores = [...Array(E.totalWeeks())].map((_, i) => i + 1).filter(E.weekHasResults);
    app.innerHTML = `<div class="two-col even">
      <section class="card"><h3>Season control</h3>
        <p>Phase: <b>${L.phase}</b> · Current week: <b>${L.currentWeek}</b></p>
        <p class="muted small">Weeks with final scores in the data: ${weeksWithScores.join(", ") || "none"}</p>
        <button class="btn primary" id="adv" ${L.phase === "season" && E.weekHasResults(L.currentWeek) ? "" : "disabled"}>Score week ${L.currentWeek} &amp; advance</button>
        <hr>
        <h3>Data</h3>
        <p>Source: <b>${d.source === "sample" ? "Sample (fictional players)" : "MaxPreps sync"}</b>${d.generatedAt ? ` · updated ${new Date(d.generatedAt).toLocaleString()}` : ""}</p>
        <p class="muted small">Load a <code>league-data.json</code> made by <code>scripts/maxpreps_sync.py</code>. Your league keeps its rosters; player stats get refreshed.</p>
        <label class="btn"><input type="file" id="import" accept=".json,application/json" hidden>Import data file…</label>
        ${localStorage.getItem("ccsFantasyData") ? `<button class="btn ghost" id="clearimport">Remove imported data</button>` : ""}
        <hr>
        <h3>League</h3>
        <button class="btn" id="export">Export league backup</button>
        <label class="btn"><input type="file" id="importLeague" accept=".json" hidden>Restore backup…</label>
        <button class="btn danger" id="reset">Delete league &amp; start over</button>
      </section>
      <section class="card"><h3>Scoring</h3><table class="tbl small"><tbody>
        ${E.SCORING.map(([, label, pts, note]) => `<tr><td>${label}</td><td class="num">${note || (pts > 0 ? "+" : "") + pts}</td></tr>`).join("")}
        <tr><td colspan="2"><b>DEF points allowed</b></td></tr>
        ${E.PA_TIERS.map(([max, pts], i) => `<tr><td>${i === 0 ? "0" : (E.PA_TIERS[i - 1][0] + 1) + (max === Infinity ? "+" : "-" + max)}</td><td class="num">${pts > 0 ? "+" : ""}${pts}</td></tr>`).join("")}
      </tbody></table>
      <h3>Roster</h3><p>${E.SLOTS.join(", ")}, ${E.BENCH} BN · max per position: ${Object.entries(E.POS_MAX).map(([k, v]) => k + " " + v).join(", ")}</p></section>
    </div>`;
    $("#adv").addEventListener("click", doAdvance);
    $("#reset").addEventListener("click", () => askConfirm("Delete this league? This can't be undone.", "Delete league", () => { E.reset(); location.hash = ""; render(); }));
    $("#export").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(E.L, null, 1)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "ccs-fantasy-league-backup.json"; a.click();
    });
    $("#import").addEventListener("change", async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data.players || !data.schools || !data.games) throw new Error("That file isn't league data (needs players, schools, games).");
        localStorage.setItem("ccsFantasyData", JSON.stringify(data));
        toast("Data imported. Reloading…", "ok"); setTimeout(() => location.reload(), 600);
      } catch (err) { toast(err.message, "error"); }
    });
    const ci = $("#clearimport");
    if (ci) ci.addEventListener("click", () => { localStorage.removeItem("ccsFantasyData"); location.reload(); });
    $("#importLeague").addEventListener("change", async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const lg = JSON.parse(await file.text());
        if (!lg.teams || !lg.draft) throw new Error("Not a league backup file.");
        localStorage.setItem("ccsFantasyLeague.v1", JSON.stringify(lg));
        location.reload();
      } catch (err) { toast(err.message, "error"); }
    });
  }

  // ---------- Router ----------
  function render() {
    const route = (location.hash.slice(1).split("?")[0]) || "league";
    if (route !== "team") moving = null;
    if (!E.L) { renderNav(""); viewSetup(); return; }
    renderNav(route);
    const views = { league: viewLeague, team: viewTeam, matchup: viewMatchup, players: viewPlayers, draft: viewDraft, trade: viewTrade, scores: viewScores, commish: viewCommish };
    (views[route] || viewLeague)();
  }

  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-player]");
    if (a) { e.preventDefault(); playerCard(a.dataset.player); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
  window.addEventListener("hashchange", () => { closeModal(); render(); window.scrollTo(0, 0); });

  // ---------- Boot ----------
  async function loadLeagueData() {
    try { const imported = localStorage.getItem("ccsFantasyData"); if (imported) return JSON.parse(imported); } catch (e) { /* ignore */ }
    try {
      const res = await fetch("data/league-data.json", { cache: "no-store" });
      if (res.ok) return await res.json();
    } catch (e) { /* file:// or missing: use sample */ }
    return window.generateSampleData(window.CCS_SCHOOLS, 10, 2025);
  }
  loadLeagueData().then((data) => {
    E.loadData(data);
    E.load();
    render();
  });
})();
