const IMPORT_STORAGE_KEY = "piu_local_my_pumbility_v1";

const GRADE_MAP = {
  sss_p: "SSS+",
  sss: "SSS",
  ss_p: "SS+",
  ss: "SS",
  s_p: "S+",
  s: "S",
  aaa_p: "AAA+",
  aaa: "AAA",
  aa_p: "AA+",
  aa: "AA",
  a_p: "A+",
  a: "A",
  b: "B",
  c: "C",
  d: "D",
  f: "F",
};

const VALID_PLATES = new Set(["RG", "FG", "TG", "MG", "SG", "EG", "UG", "PG"]);
const VALID_TABS = new Set(["charts", "progress", "compare"]);
const VALID_MODES = new Set(["all", "singles", "doubles"]);
const VALID_SORTS = new Set([
  "avg_player_pumbility",
  "avg_chart_pumbility",
  "median_chart_pumbility",
  "my_pumbility",
  "level",
  "song_title",
  "avg_score",
  "min_score",
  "score_count",
]);

const state = {
  initialized: false,
  tab: "charts",
  charts: [],
  availableLevels: { singles: [], doubles: [] },
  serverMySummary: {},
  localImport: null,
  mode: "all",
  levels: { singles: new Set(), doubles: new Set() },
  lastLevel: { singles: null, doubles: null },
  search: "",
  hideTop50: false,
  hideRise: false,
  defaultSortBy: "avg_chart_pumbility",
  sortBy: "avg_chart_pumbility",
  sortDir: "desc",
  // Progress tab
  progressData: null,
  progressLoading: false,
  progressMode: "all",
  historyFilter: "all",
  // Compare tab
  playersData: null,
  playersLoading: false,
  playerMetaMap: new Map(),
  cmpP1: "ME",
  cmpP2: "",
  cmpMode: "all",
  cmpFilter: "b_better",
  cmpHideRise: false,
  cmpShowP1: false,
  simPmin: null,
  simPmax: null,
};

const metaEl = document.getElementById("meta");
const myStatsEl = document.getElementById("my-stats");
const importInputEl = document.getElementById("import-html");
const resetImportEl = document.getElementById("reset-import");

// Charts tab refs
const emptyStateEl = document.getElementById("empty-state");
const emptyMsgEl = document.getElementById("empty-message");
const tableWrapEl = document.getElementById("table-wrap");
const rowsEl = document.getElementById("chart-rows");
const levelPillsEl = document.getElementById("level-pills");
const searchEl = document.getElementById("search");
const hideTop50El = document.getElementById("hide-top50");
const hideRiseEl = document.getElementById("hide-rise");
const sortByEl = document.getElementById("sort-by");
const sortDirEl = document.getElementById("sort-dir");

// Progress tab refs
const progressEmptyEl = document.getElementById("progress-empty");
const progressEmptyMsgEl = document.getElementById("progress-empty-msg");
const progressContentEl = document.getElementById("progress-content");
const progressStatsEl = document.getElementById("progress-stats");
const progressChartEl = document.getElementById("progress-chart");
const progressReadoutEl = document.getElementById("progress-readout");
const historyRowsEl = document.getElementById("history-rows");

// Compare tab refs
const compareEmptyEl = document.getElementById("compare-empty");
const compareEmptyMsgEl = document.getElementById("compare-empty-msg");
const compareContentEl = document.getElementById("compare-content");
const heroMatchEl = document.getElementById("hero-match");
const clusterMetaEl = document.getElementById("cluster-meta");
const simPminEl = document.getElementById("sim-pmin");
const simPmaxEl = document.getElementById("sim-pmax");
const simWindowEl = document.getElementById("sim-window");
const similarGridEl = document.getElementById("similar-grid");
const cmpP1El = document.getElementById("cmp-p1");
const cmpP2El = document.getElementById("cmp-p2");
const cmpSwapEl = document.getElementById("cmp-swap");
const cmpHideRiseEl = document.getElementById("cmp-hide-rise");
const cmpShowP1El = document.getElementById("cmp-show-p1");
const playersDatalistEl = document.getElementById("players-datalist");
const cmpStatsEl = document.getElementById("cmp-stats");
const cmpThAEl = document.getElementById("cmp-th-a");
const cmpThBEl = document.getElementById("cmp-th-b");
const cmpRowsEl = document.getElementById("cmp-rows");

const fmtInt = (val) => (val == null ? "—" : Number(val).toLocaleString("en-US"));
const fmtNum = (val) =>
  val == null
    ? "—"
    : Number(val).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtSim = (val) => (val == null ? "—" : Number(val).toFixed(3));
const fmtSigned = (val) => {
  if (val == null) return "—";
  const sign = val > 0 ? "+" : "";
  return `${sign}${fmtNum(val)}`;
};
const shortDate = (ts) => (ts ? ts.slice(0, 10) : "—");

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = String(text ?? "");
  return div.innerHTML;
}

function chartBadge(chartType, level) {
  const prefix = chartType === "singles" ? "S" : "D";
  const cls = chartType === "singles" ? "badge-singles" : "badge-doubles";
  return `<span class="badge ${cls}">${prefix}${level}</span>`;
}

function riseTag(isRise) {
  return isRise ? `<span class="rise-tag">RISE</span>` : "";
}

function getActiveSummary() {
  const summarySource = state.localImport ? state.localImport.summary : state.serverMySummary;
  if (!summarySource) return null;
  return summarySource[state.mode] || summarySource.all || null;
}

function getMyChartInfo(chart) {
  if (state.localImport) {
    const key = chart.card_key ? `${chart.card_key}|${chart.chart_type}|${chart.level}` : null;
    const entry = key ? state.localImport.entriesByKey[key] : null;
    if (!entry) return { pumbility: null, grade: null, plate: null, pools: [] };
    return {
      pumbility: entry.pumbility,
      grade: entry.grade,
      plate: entry.plate,
      pools: entry.pools || [],
    };
  }
  return {
    pumbility: chart.my_pumbility ?? null,
    grade: chart.my_grade ?? null,
    plate: chart.my_plate ?? null,
    pools: chart.in_my_pools || [],
  };
}

function renderMyBar() {
  const summary = getActiveSummary();
  resetImportEl.hidden = !state.localImport;
  if (!summary || summary.total == null) {
    myStatsEl.innerHTML = `<span class="muted">No personal scores loaded</span>`;
    return;
  }
  const modeLabel = state.mode === "all" ? "All" : state.mode === "singles" ? "Singles" : "Doubles";
  const srcTag = state.localImport ? ` <span class="muted">(imported)</span>` : "";
  const titlePart = summary.title ? ` · <span class="muted">${escapeHtml(summary.title)}</span>` : "";
  const floorPart = summary.floor != null ? ` · Floor <strong>${fmtNum(summary.floor)}</strong>` : "";
  myStatsEl.innerHTML = `My ${modeLabel}: <strong>${fmtNum(summary.total)}</strong>${titlePart}${floorPart}${srcTag}`;
}

function buildLevelPills() {
  for (const type of ["singles", "doubles"]) {
    state.availableLevels[type] = [
      ...new Set(state.charts.filter((c) => c.chart_type === type).map((c) => c.level)),
    ].sort((a, b) => a - b);
  }
  levelPillsEl.innerHTML = "";

  for (const type of ["singles", "doubles"]) {
    const levels = state.availableLevels[type];
    if (levels.length === 0) continue;

    const prefix = type === "singles" ? "S" : "D";
    const group = document.createElement("div");
    group.className = `pill-group pill-group-${type}`;
    group.dataset.group = type;

    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "pill";
    allBtn.dataset.group = type;
    allBtn.textContent = `All ${prefix}`;
    allBtn.addEventListener("click", () => {
      state.levels[type].clear();
      state.lastLevel[type] = null;
      updateActivePills();
      renderCharts();
    });
    group.appendChild(allBtn);

    for (const lvl of levels) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pill";
      btn.dataset.group = type;
      btn.dataset.level = String(lvl);
      btn.textContent = `${prefix}${lvl}`;
      btn.addEventListener("click", (ev) => {
        if (ev.shiftKey && state.lastLevel[type] != null) {
          const lo = Math.min(state.lastLevel[type], lvl);
          const hi = Math.max(state.lastLevel[type], lvl);
          for (const candidate of state.availableLevels[type]) {
            if (candidate >= lo && candidate <= hi) {
              state.levels[type].add(candidate);
            }
          }
        } else if (state.levels[type].has(lvl)) {
          state.levels[type].delete(lvl);
        } else {
          state.levels[type].add(lvl);
        }
        state.lastLevel[type] = lvl;
        updateActivePills();
        renderCharts();
      });
      group.appendChild(btn);
    }

    levelPillsEl.appendChild(group);
  }
  updateActivePills();
}

function updateActivePills() {
  for (const group of levelPillsEl.querySelectorAll(".pill-group")) {
    const type = group.dataset.group;
    group.hidden = state.mode !== "all" && state.mode !== type;
    for (const btn of group.querySelectorAll(".pill")) {
      if (!btn.dataset.level) {
        btn.classList.toggle("active", state.levels[type].size === 0);
      } else {
        btn.classList.toggle("active", state.levels[type].has(Number(btn.dataset.level)));
      }
    }
  }
}

function updateSortIndicators() {
  if ([...sortByEl.options].some((o) => o.value === state.sortBy)) {
    sortByEl.value = state.sortBy;
  }
  sortDirEl.textContent = state.sortDir === "desc" ? "Desc" : "Asc";
  for (const th of document.querySelectorAll("#view-charts th.sortable")) {
    const isActive = th.dataset.sort === state.sortBy;
    th.classList.toggle("sort-active", isActive);
    th.setAttribute(
      "aria-sort",
      isActive ? (state.sortDir === "asc" ? "ascending" : "descending") : "none"
    );
  }
}

function applyUrlParams() {
  const params = new URLSearchParams(window.location.search);

  const tab = params.get("tab");
  if (tab && VALID_TABS.has(tab)) {
    state.tab = tab;
  }

  const mode = params.get("mode");
  if (mode && VALID_MODES.has(mode)) {
    state.mode = mode;
    for (const btn of document.querySelectorAll("#view-charts .tab")) {
      btn.classList.toggle("active", btn.dataset.mode === mode);
    }
  }

  for (const [param, type] of [
    ["s", "singles"],
    ["d", "doubles"],
  ]) {
    const raw = params.get(param);
    if (!raw) continue;
    const allowed = new Set(state.availableLevels[type]);
    for (const part of raw.split(",")) {
      const lvl = Number(part.trim());
      if (Number.isInteger(lvl) && allowed.has(lvl)) {
        state.levels[type].add(lvl);
      }
    }
  }

  const sort = params.get("sort");
  if (sort && VALID_SORTS.has(sort)) {
    state.sortBy = sort;
    state.sortDir = sort === "song_title" ? "asc" : "desc";
  }

  const dir = params.get("dir");
  if (dir === "asc" || dir === "desc") {
    state.sortDir = dir;
  }

  const q = params.get("q");
  if (q) {
    state.search = q;
    searchEl.value = q;
  }

  if (params.get("hideTop50") === "1" || params.get("hideTop50") === "true") {
    state.hideTop50 = true;
    hideTop50El.checked = true;
  }

  if (params.get("hideRise") === "1" || params.get("hideRise") === "true") {
    state.hideRise = true;
    hideRiseEl.checked = true;
    state.cmpHideRise = true;
    cmpHideRiseEl.checked = true;
  }

  if (params.get("showP1") === "1" || params.get("showP1") === "true") {
    state.cmpShowP1 = true;
    cmpShowP1El.checked = true;
  }

  const p1 = params.get("p1");
  if (p1) state.cmpP1 = p1;
  const p2 = params.get("p2");
  if (p2) state.cmpP2 = p2;
  const cmode = params.get("cmode");
  if (cmode && VALID_MODES.has(cmode)) state.cmpMode = cmode;

  const pmin = params.get("pmin");
  if (pmin !== null && pmin !== "" && !Number.isNaN(Number(pmin))) {
    state.simPmin = Number(pmin);
    simPminEl.value = String(state.simPmin);
  }
  const pmax = params.get("pmax");
  if (pmax !== null && pmax !== "" && !Number.isNaN(Number(pmax))) {
    state.simPmax = Number(pmax);
    simPmaxEl.value = String(state.simPmax);
  }
}

function syncUrlParams() {
  if (!state.initialized) return;
  const params = new URLSearchParams();

  if (state.tab !== "charts") params.set("tab", state.tab);

  if (state.tab === "charts") {
    if (state.mode !== "all") params.set("mode", state.mode);
    const sLevels = [...state.levels.singles].sort((a, b) => a - b);
    if (sLevels.length > 0) params.set("s", sLevels.join(","));
    const dLevels = [...state.levels.doubles].sort((a, b) => a - b);
    if (dLevels.length > 0) params.set("d", dLevels.join(","));
    if (state.sortBy !== state.defaultSortBy) params.set("sort", state.sortBy);
    const defaultDir = state.sortBy === "song_title" ? "asc" : "desc";
    if (state.sortDir !== defaultDir) params.set("dir", state.sortDir);
    const q = state.search.trim();
    if (q) params.set("q", q);
    if (state.hideTop50) params.set("hideTop50", "1");
    if (state.hideRise) params.set("hideRise", "1");
  } else if (state.tab === "compare") {
    if (state.cmpP1 && state.cmpP1 !== "ME") params.set("p1", state.cmpP1);
    if (state.cmpP2) params.set("p2", state.cmpP2);
    if (state.cmpMode !== "all") params.set("cmode", state.cmpMode);
    if (state.cmpHideRise) params.set("hideRise", "1");
    if (state.cmpShowP1) params.set("showP1", "1");
    if (state.simPmin !== null) params.set("pmin", String(state.simPmin));
    if (state.simPmax !== null) params.set("pmax", String(state.simPmax));
  }

  const qs = params.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  history.replaceState(null, "", nextUrl);
}

function switchTab(tabName) {
  state.tab = VALID_TABS.has(tabName) ? tabName : "charts";
  for (const btn of document.querySelectorAll(".nav-tab")) {
    btn.classList.toggle("active", btn.dataset.tab === state.tab);
  }
  document.getElementById("view-charts").hidden = state.tab !== "charts";
  document.getElementById("view-progress").hidden = state.tab !== "progress";
  document.getElementById("view-compare").hidden = state.tab !== "compare";

  if (state.tab === "charts") {
    renderCharts();
  } else if (state.tab === "progress") {
    syncUrlParams();
    ensureProgressLoaded();
  } else if (state.tab === "compare") {
    syncUrlParams();
    ensurePlayersLoaded();
  }
}

/* ==================== TAB 1: CHARTS ==================== */

function renderCharts() {
  renderMyBar();
  updateSortIndicators();
  updateActivePills();
  syncUrlParams();

  const query = state.search.trim().toLowerCase();
  const rows = [];
  for (const c of state.charts) {
    if (state.mode !== "all" && c.chart_type !== state.mode) continue;
    const activeSet = state.levels[c.chart_type];
    if (activeSet && activeSet.size > 0 && !activeSet.has(c.level)) continue;
    if (state.hideRise && c.is_rise) continue;
    if (query && !c.song_title.toLowerCase().includes(query)) continue;

    const myInfo = getMyChartInfo(c);
    const inActivePool = myInfo.pools.includes(state.mode);
    if (state.hideTop50 && inActivePool) continue;

    rows.push({ chart: c, myInfo, inActivePool });
  }

  const dir = state.sortDir === "asc" ? 1 : -1;
  const getVal = (item) => {
    if (state.sortBy === "my_pumbility") return item.myInfo.pumbility;
    return item.chart[state.sortBy];
  };

  rows.sort((a, b) => {
    if (state.sortBy === "song_title") {
      return a.chart.song_title.localeCompare(b.chart.song_title) * dir;
    }
    const av = getVal(a);
    const bv = getVal(b);
    if (av == null && bv == null) return a.chart.song_title.localeCompare(b.chart.song_title);
    if (av == null) return 1;
    if (bv == null) return -1;
    if (av !== bv) return (av - bv) * dir;
    return a.chart.song_title.localeCompare(b.chart.song_title);
  });

  if (rows.length === 0) {
    tableWrapEl.hidden = true;
    emptyStateEl.hidden = false;
    emptyMsgEl.textContent =
      state.charts.length === 0
        ? "No charts exported yet. Run the scraper and exporter:"
        : "No charts match the current filters.";
    return;
  }

  emptyStateEl.hidden = true;
  tableWrapEl.hidden = false;
  rowsEl.innerHTML = rows
    .map(({ chart: c, myInfo, inActivePool }, idx) => {
      const img = c.card
        ? `<img class="card-img" src="${escapeHtml(c.card)}" alt="" loading="lazy" />`
        : `<div class="card-img" aria-hidden="true"></div>`;
      const matchedNote =
        c.matched_player_count > 0 && c.matched_player_count < c.score_count
          ? `<div class="sub">n=${c.matched_player_count}</div>`
          : "";
      const myMeta = [myInfo.grade, myInfo.plate].filter(Boolean).join(" ");
      const myCell =
        myInfo.pumbility != null
          ? `${fmtNum(myInfo.pumbility)}${myMeta ? `<div class="sub">${escapeHtml(myMeta)}</div>` : ""}`
          : "—";
      const rowClass = inActivePool ? ' class="in-top50"' : "";
      return `
        <tr${rowClass}>
          <td class="col-rank">${idx + 1}</td>
          <td class="col-song">
            <div class="song-cell">
              ${img}
              <div class="song-title-wrap">
                <span class="song-title">${escapeHtml(c.song_title)}</span>
                ${riseTag(c.is_rise)}
              </div>
            </div>
          </td>
          <td class="col-lvl">${chartBadge(c.chart_type, c.level)}</td>
          <td class="col-num" data-label="Avg Chart">${fmtNum(c.avg_chart_pumbility)}</td>
          <td class="col-num" data-label="Med. Chart">${fmtNum(c.median_chart_pumbility)}</td>
          <td class="col-num" data-label="My Pumb.">${myCell}</td>
          <td class="col-num" data-label="Avg Player">${fmtNum(c.avg_player_pumbility)}${matchedNote}</td>
          <td class="col-num" data-label="Avg Score">${fmtInt(c.avg_score)}</td>
          <td class="col-num" data-label="Floor">${fmtInt(c.min_score)}</td>
          <td class="col-num" data-label="Scores">${fmtInt(c.score_count)}</td>
        </tr>`;
    })
    .join("");
}

/* ==================== TAB 2: PROGRESS ==================== */

async function ensureProgressLoaded() {
  if (state.progressData) {
    renderProgress();
    return;
  }
  if (state.progressLoading) return;
  state.progressLoading = true;
  progressEmptyEl.hidden = false;
  progressContentEl.hidden = true;
  progressEmptyMsgEl.textContent = "Loading play history...";
  try {
    const resp = await fetch("data/progress.json", { cache: "no-cache" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    state.progressData = await resp.json();
    renderProgress();
  } catch {
    progressEmptyMsgEl.textContent =
      "data/progress.json not found yet. Run `uv run piu-scrape --only-my-scores && uv run piu-export`.";
  } finally {
    state.progressLoading = false;
  }
}

function renderProgressChart(points) {
  if (!points || points.length === 0) {
    progressChartEl.innerHTML = `<div class="empty" style="border:0;padding:24px;">No dated passing plays for this mode yet.</div>`;
    progressReadoutEl.textContent = "";
    return;
  }

  const w = 780;
  const h = 250;
  const padL = 56;
  const padR = 18;
  const padT = 18;
  const padB = 34;

  const times = points.map((p) => Date.parse(p.date.replace(" (GMT+9)", "+09:00").replace(" ", "T")));
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const spanT = maxT - minT || 1;

  const vals = points.map((p) => p.total);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const padV = (maxV - minV) * 0.08 || 100;
  const loV = Math.max(0, minV - padV);
  const hiV = maxV + padV;
  const spanV = hiV - loV || 1;

  const xOf = (t) => padL + ((t - minT) / spanT) * (w - padL - padR);
  const yOf = (v) => padT + (1 - (v - loV) / spanV) * (h - padT - padB);

  const coords = points.map((p, i) => ({ x: xOf(times[i]), y: yOf(p.total), p }));
  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${h - padB} L${coords[0].x.toFixed(1)},${h - padB} Z`;

  const gridLines = [];
  for (let i = 0; i <= 4; i++) {
    const v = loV + (spanV * i) / 4;
    const y = yOf(v);
    gridLines.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#25304c" stroke-width="1" />` +
        `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#8fa0be" font-size="11">${Math.round(v).toLocaleString("en-US")}</text>`
    );
  }

  const xLabels = [
    `<text x="${padL}" y="${h - 10}" text-anchor="start" fill="#8fa0be" font-size="11">${shortDate(points[0].date)}</text>`,
    `<text x="${w - padR}" y="${h - 10}" text-anchor="end" fill="#8fa0be" font-size="11">${shortDate(points[points.length - 1].date)}</text>`,
  ];

  // Keep clickable dots lightweight even for long timelines
  const step = Math.max(1, Math.floor(coords.length / 80));
  const dots = coords
    .filter((_, i) => i % step === 0 || i === coords.length - 1)
    .map((c) => {
      const idx = coords.indexOf(c);
      return `<circle class="pt" data-idx="${idx}" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" fill="#4aa8ff" stroke="#0b0f19" stroke-width="1.5" style="cursor:pointer" />`;
    })
    .join("");

  progressChartEl.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Pumbility progression over time">
      ${gridLines.join("")}
      <path d="${areaPath}" fill="rgba(74,168,255,0.14)" />
      <path d="${linePath}" fill="none" stroke="#4aa8ff" stroke-width="2.2" stroke-linejoin="round" />
      ${dots}
      ${xLabels.join("")}
    </svg>`;

  const showPoint = (p) => {
    const prefix = p.chart_type === "singles" ? "S" : "D";
    const meta = [p.grade, p.plate].filter(Boolean).join(" ");
    progressReadoutEl.innerHTML = `<strong>${escapeHtml(shortDate(p.date))}</strong> · Total <strong>${fmtNum(p.total)}</strong> (${p.count} charts) · ${escapeHtml(p.song_title)} <strong>${prefix}${p.level}</strong> ${fmtInt(p.score)} ${escapeHtml(meta)} (${fmtNum(p.chart_pumbility)})`;
  };

  showPoint(points[points.length - 1]);
  for (const circle of progressChartEl.querySelectorAll("circle.pt")) {
    const idx = Number(circle.dataset.idx);
    circle.addEventListener("mouseenter", () => showPoint(points[idx]));
    circle.addEventListener("click", () => showPoint(points[idx]));
  }
}

function renderProgress() {
  const data = state.progressData;
  if (!data) return;
  const plays = data.recent_plays || [];
  if (plays.length === 0 && (data.timelines?.all || []).length === 0) {
    progressEmptyEl.hidden = false;
    progressContentEl.hidden = true;
    progressEmptyMsgEl.textContent =
      "No play history found yet. Run `uv run piu-scrape --only-my-scores && uv run piu-export`.";
    return;
  }

  progressEmptyEl.hidden = true;
  progressContentEl.hidden = false;

  const s = data.summary || {};
  const passRate = s.total_plays ? `${Math.round((s.passed_plays / s.total_plays) * 100)}%` : "—";
  progressStatsEl.innerHTML = `
    <div class="stat-card"><div class="stat-label">Tracked Plays</div><div class="stat-value">${fmtInt(s.total_plays)}</div></div>
    <div class="stat-card"><div class="stat-label">Personal Bests</div><div class="stat-value">${fmtInt(s.total_best_scores)}</div></div>
    <div class="stat-card"><div class="stat-label">Pass Rate</div><div class="stat-value">${passRate}</div></div>
    <div class="stat-card"><div class="stat-label">Date Range</div><div class="stat-value" style="font-size:0.88rem">${shortDate(s.first_date)} → ${shortDate(s.last_date)}</div></div>`;

  for (const btn of document.querySelectorAll(".pmode-tab")) {
    btn.classList.toggle("active", btn.dataset.pmode === state.progressMode);
  }
  renderProgressChart(data.timelines?.[state.progressMode] || []);

  const filtered = plays.filter((p) => {
    if (state.historyFilter === "pass") return p.is_pass;
    if (state.historyFilter === "recent") return p.source === "recently_played";
    return true;
  });

  historyRowsEl.innerHTML = filtered
    .slice(0, 200)
    .map((p) => {
      const gradePlate = p.is_pass
        ? escapeHtml([p.grade, p.plate].filter(Boolean).join(" ") || "—")
        : p.score == null
          ? `<span class="break-tag">STAGE BREAK</span>`
          : `<span class="break-tag">${escapeHtml(p.grade || "BREAK")}</span>`;
      const judg =
        p.perfect != null
          ? `${p.perfect} / ${p.great} / ${p.good} / ${p.bad} / ${p.miss}`
          : "—";
      return `
        <tr>
          <td class="col-date">${escapeHtml(p.played_at ? p.played_at.replace(" (GMT+9)", "") : "—")}</td>
          <td class="col-song"><span class="song-title">${escapeHtml(p.song_title)}</span></td>
          <td class="col-lvl">${chartBadge(p.chart_type, p.level)}</td>
          <td class="col-num" data-label="Score">${fmtInt(p.score)}</td>
          <td class="col-num" data-label="Result">${gradePlate}</td>
          <td class="col-num" data-label="Pumbility">${p.is_pass ? fmtNum(p.chart_pumbility) : "—"}</td>
          <td class="col-num" data-label="Judgments">${judg}</td>
        </tr>`;
    })
    .join("");
}

/* ==================== TAB 3: COMPARE & CLUSTERING ==================== */

async function ensurePlayersLoaded() {
  if (state.playersData) {
    renderCompare();
    return;
  }
  if (state.playersLoading) return;
  state.playersLoading = true;
  compareEmptyEl.hidden = false;
  compareContentEl.hidden = true;
  compareEmptyMsgEl.textContent = "Loading player similarity & comparison data...";
  try {
    const resp = await fetch("data/players.json", { cache: "no-cache" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    state.playersData = await resp.json();

    state.playerMetaMap.clear();
    const myId = state.playersData.me?.player_id;
    const opts = [`<option value="ME">${escapeHtml(myId ? `ME (${myId})` : "ME")}</option>`];
    for (const [pid, rank, pumb] of state.playersData.players || []) {
      state.playerMetaMap.set(pid, { rank, pumbility: pumb });
      opts.push(`<option value="${escapeHtml(pid)}">${rank ? `#${rank} · ` : ""}${pumb != null ? fmtNum(pumb) : ""}</option>`);
    }
    playersDatalistEl.innerHTML = opts.join("");

    if (!state.cmpP2) {
      const firstSim = state.playersData.cluster?.similar?.[0];
      if (firstSim) state.cmpP2 = firstSim.player_id;
    }
    cmpP1El.value = state.cmpP1;
    cmpP2El.value = state.cmpP2;
    renderCompare();
  } catch {
    compareEmptyMsgEl.textContent =
      "data/players.json not found yet. Run `uv run piu-export`.";
  } finally {
    state.playersLoading = false;
  }
}

function getPlayerScoreMap(playerId) {
  const data = state.playersData;
  const map = new Map();
  if (!data) return map;

  if (playerId === "ME" || (data.me?.player_id && playerId === data.me.player_id)) {
    for (const [idxStr, vals] of Object.entries(data.me?.scores || {})) {
      const idx = Number(idxStr);
      map.set(idx, {
        score: vals[0],
        pumbility: vals[1],
        grade: vals[2],
        plate: vals[3],
        isPass: true,
        isP1: false,
        p2Score: null,
      });
    }
    if (state.cmpShowP1) {
      for (const [idxStr, vals] of Object.entries(data.me?.legacy_scores || {})) {
        const idx = Number(idxStr);
        const [score, pumb, grade, plate, isPass] = vals;
        const existing = map.get(idx);
        if (!existing) {
          map.set(idx, {
            score,
            pumbility: pumb,
            grade,
            plate,
            isPass: isPass !== false,
            isP1: true,
            p2Score: null,
          });
        } else if (existing.score == null || score > existing.score) {
          map.set(idx, {
            score,
            pumbility: pumb,
            grade,
            plate,
            isPass: isPass !== false,
            isP1: true,
            p2Score: existing.score,
          });
        }
      }
    }
    return map;
  }

  const list = data.top50?.[playerId] || [];
  for (const [idx, score, pumb, grade] of list) {
    map.set(idx, { score, pumbility: pumb, grade, plate: null });
  }
  return map;
}

function getPlayerDisplayMeta(playerId) {
  const data = state.playersData;
  if (playerId === "ME" || (data?.me?.player_id && playerId === data.me.player_id)) {
    const label = data?.me?.player_id ? `ME (${data.me.player_id})` : "ME";
    const meta = data?.me?.player_id ? state.playerMetaMap.get(data.me.player_id) : null;
    const pumb =
      state.cmpMode === "singles"
        ? data?.me?.total_singles
        : state.cmpMode === "doubles"
          ? data?.me?.total_doubles
          : data?.me?.total_all;
    return { label, rank: meta?.rank ?? null, pumbility: pumb ?? meta?.pumbility ?? null };
  }
  const meta = state.playerMetaMap.get(playerId);
  return { label: playerId || "—", rank: meta?.rank ?? null, pumbility: meta?.pumbility ?? null };
}

function getFilteredSimilar() {
  const cl = state.playersData?.cluster;
  if (!cl) return [];
  const myPumb = cl.my_pumbility ?? state.playersData?.me?.total_all ?? null;
  const rawCands = cl.candidates || [];

  if (rawCands.length === 0) {
    return cl.similar || [];
  }

  const matched = [];
  for (const [pid, rank, pumb, simScore, sharedCharts, sharedTop50, newCount] of rawCands) {
    if (myPumb != null && pumb != null) {
      const delta = pumb - myPumb;
      if (state.simPmin !== null && delta < state.simPmin) continue;
      if (state.simPmax !== null && delta > state.simPmax) continue;
    }
    matched.push({
      player_id: pid,
      leaderboard_rank: rank,
      leaderboard_pumbility: pumb,
      similarity: simScore,
      shared_charts: sharedCharts,
      shared_top50: sharedTop50,
      new_chart_count: newCount,
      delta: myPumb != null && pumb != null ? Number((pumb - myPumb).toFixed(2)) : null,
    });
  }

  matched.sort((a, b) => {
    if (b.similarity !== a.similarity) return b.similarity - a.similarity;
    return a.player_id.localeCompare(b.player_id);
  });
  return matched.slice(0, 10);
}

function updateSimPresetHighlight() {
  for (const btn of document.querySelectorAll("#sim-presets .pill")) {
    const bpMin = btn.dataset.pmin === "" ? null : Number(btn.dataset.pmin);
    const bpMax = btn.dataset.pmax === "" ? null : Number(btn.dataset.pmax);
    btn.classList.toggle("active", bpMin === state.simPmin && bpMax === state.simPmax);
  }
}

function renderSimilarSection() {
  const cl = state.playersData?.cluster;
  if (!cl) return;

  const myPumb = cl.my_pumbility ?? state.playersData?.me?.total_all ?? null;
  updateSimPresetHighlight();
  if (myPumb != null && (state.simPmin !== null || state.simPmax !== null)) {
    const lo = state.simPmin !== null ? fmtNum(myPumb + state.simPmin) : "any";
    const hi = state.simPmax !== null ? fmtNum(myPumb + state.simPmax) : "any";
    simWindowEl.textContent = `Window: ${lo} – ${hi}`;
  } else {
    simWindowEl.textContent = myPumb != null ? `Base: ${fmtNum(myPumb)}` : "";
  }

  clusterMetaEl.textContent =
    cl.my_chart_count
      ? `${fmtInt(cl.my_chart_count)} of your Lv.20+ scores vs ${fmtInt(cl.total_players)} players (σ=${cl.sigma ? `${cl.sigma / 1000}k` : "10k"}, m=${cl.shrinkage ?? 10})`
      : "";

  const similar = getFilteredSimilar();
  if (similar.length === 0) {
    heroMatchEl.innerHTML = `<div><div class="hero-label">Score Closeness Match</div><div class="hero-name">No matches in this window</div><div class="hero-sub">Widen Min Δ / Max Δ to see matches.</div></div>`;
    similarGridEl.innerHTML = "";
    return;
  }

  const top = similar[0];
  const topDelta = top.delta != null ? ` (${fmtSigned(top.delta)})` : "";
  heroMatchEl.innerHTML = `
    <div>
      <div class="hero-label">Closest Match (Gaussian Closeness)</div>
      <div class="hero-name">You are most like ${escapeHtml(top.player_id)}</div>
      <div class="hero-sub">Similarity ${fmtSim(top.similarity)} · Rank #${fmtInt(top.leaderboard_rank)} · ${fmtNum(top.leaderboard_pumbility)}${topDelta} · ${top.shared_charts} shared · ${top.shared_top50 ?? 0} Top-50</div>
    </div>
    <button type="button" class="btn-primary" id="hero-compare-btn">Compare Now</button>`;

  document.getElementById("hero-compare-btn")?.addEventListener("click", () => {
    state.cmpP1 = "ME";
    state.cmpP2 = top.player_id;
    cmpP1El.value = state.cmpP1;
    cmpP2El.value = state.cmpP2;
    state.cmpFilter = "b_better";
    renderCompare();
    document.getElementById("dashboard-panel")?.scrollIntoView({ behavior: "smooth" });
  });

  similarGridEl.innerHTML = similar
    .map((p, idx) => {
      const active = state.cmpP2 === p.player_id ? " active" : "";
      const deltaStr = p.delta != null ? ` (${fmtSigned(p.delta)})` : "";
      return `
        <button type="button" class="similar-card${active}" data-pid="${escapeHtml(p.player_id)}">
          <div class="sim-top">
            <span>${idx + 1}. ${escapeHtml(p.player_id)}</span>
            <span class="sim-pct">${fmtSim(p.similarity)}</span>
          </div>
          <div class="sim-meta">#${fmtInt(p.leaderboard_rank)} · ${fmtNum(p.leaderboard_pumbility)}${deltaStr}</div>
          <div class="sim-meta">${p.shared_charts} shared · ${p.shared_top50 ?? 0} Top-50 · ${p.new_chart_count} new</div>
        </button>`;
    })
    .join("");

  for (const card of similarGridEl.querySelectorAll(".similar-card")) {
    card.addEventListener("click", () => {
      state.cmpP1 = "ME";
      state.cmpP2 = card.dataset.pid;
      cmpP1El.value = state.cmpP1;
      cmpP2El.value = state.cmpP2;
      renderCompare();
      document.getElementById("dashboard-panel")?.scrollIntoView({ behavior: "smooth" });
    });
  }
}

function renderCompare() {
  if (!state.playersData) return;
  compareEmptyEl.hidden = true;
  compareContentEl.hidden = false;
  syncUrlParams();

  renderSimilarSection();

  for (const btn of document.querySelectorAll(".cmode-tab")) {
    btn.classList.toggle("active", btn.dataset.cmode === state.cmpMode);
  }
  for (const btn of document.querySelectorAll("#cmp-filters .pill")) {
    btn.classList.toggle("active", btn.dataset.cfilter === state.cmpFilter);
  }
  cmpHideRiseEl.checked = state.cmpHideRise;
  cmpShowP1El.checked = state.cmpShowP1;

  const p1 = state.cmpP1.trim();
  const p2 = state.cmpP2.trim();
  const metaA = getPlayerDisplayMeta(p1);
  const metaB = getPlayerDisplayMeta(p2);
  cmpThAEl.textContent = metaA.label;
  cmpThBEl.textContent = metaB.label;

  const mapA = getPlayerScoreMap(p1);
  const mapB = getPlayerScoreMap(p2);
  const allIdxs = new Set([...mapA.keys(), ...mapB.keys()]);

  let sharedCount = 0;
  let bOnlyCount = 0;
  let aOnlyCount = 0;
  const rows = [];

  for (const idx of allIdxs) {
    const c = state.charts[idx];
    if (!c) continue;
    if (state.cmpMode !== "all" && c.chart_type !== state.cmpMode) continue;
    if (state.cmpHideRise && c.is_rise) continue;

    const a = mapA.get(idx) || null;
    const b = mapB.get(idx) || null;
    if (a && b) sharedCount++;
    else if (b && !a) bOnlyCount++;
    else if (a && !b) aOnlyCount++;

    const diff = b && a ? Number((b.pumbility - a.pumbility).toFixed(2)) : b ? b.pumbility : a ? -a.pumbility : 0;

    if (state.cmpFilter === "b_better" && !(b && (!a || b.pumbility > a.pumbility))) continue;
    if (state.cmpFilter === "shared" && !(a && b)) continue;
    if (state.cmpFilter === "a_only" && !(a && !b)) continue;

    rows.push({ c, a, b, diff });
  }

  rows.sort((x, y) => {
    const xv = x.b ? x.b.pumbility : -1;
    const yv = y.b ? y.b.pumbility : -1;
    if (xv !== yv) return yv - xv;
    return y.diff - x.diff;
  });

  cmpStatsEl.innerHTML = `
    <div class="stat-card"><div class="stat-label">${escapeHtml(metaA.label)}</div><div class="stat-value">${fmtNum(metaA.pumbility)}</div><div class="sub">${metaA.rank ? `Rank #${fmtInt(metaA.rank)}` : "—"}</div></div>
    <div class="stat-card"><div class="stat-label">${escapeHtml(metaB.label)}</div><div class="stat-value">${fmtNum(metaB.pumbility)}</div><div class="sub">${metaB.rank ? `Rank #${fmtInt(metaB.rank)}` : "—"}</div></div>
    <div class="stat-card"><div class="stat-label">Shared Charts</div><div class="stat-value">${sharedCount}</div></div>
    <div class="stat-card"><div class="stat-label">Only in B</div><div class="stat-value">${bOnlyCount}</div></div>
    <div class="stat-card"><div class="stat-label">Only in A</div><div class="stat-value">${aOnlyCount}</div></div>`;

  if (rows.length === 0) {
    cmpRowsEl.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:20px;">No charts match this comparison filter.</td></tr>`;
    return;
  }

  const fmtCell = (entry) => {
    if (!entry) return "—";
    const primary = `${entry.isPass === false ? '<span class="break-tag">BREAK</span>' : fmtNum(entry.pumbility)}${entry.isP1 ? ' <span class="p1-tag">P1</span>' : ""}`;
    const meta = [
      entry.grade,
      entry.plate,
      entry.score != null ? fmtInt(entry.score) : null,
      entry.p2Score != null ? `P2: ${fmtInt(entry.p2Score)}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return `${primary}${meta ? `<div class="sub">${escapeHtml(meta)}</div>` : ""}`;
  };

  cmpRowsEl.innerHTML = rows
    .slice(0, 200)
    .map(({ c, a, b, diff }, idx) => {
      const img = c.card
        ? `<img class="card-img" src="${escapeHtml(c.card)}" alt="" loading="lazy" />`
        : `<div class="card-img" aria-hidden="true"></div>`;
      const diffCls = diff > 0 ? "diff-pos" : diff < 0 ? "diff-neg" : "";
      const diffText = a && b ? fmtSigned(diff) : b ? "New" : "—";
      return `
        <tr>
          <td class="col-rank">${idx + 1}</td>
          <td class="col-song">
            <div class="song-cell">
              ${img}
              <div class="song-title-wrap">
                <span class="song-title">${escapeHtml(c.song_title)}</span>
                ${riseTag(c.is_rise)}
              </div>
            </div>
          </td>
          <td class="col-lvl">${chartBadge(c.chart_type, c.level)}</td>
          <td class="col-num" data-label="Player A">${fmtCell(a)}</td>
          <td class="col-num" data-label="Player B">${fmtCell(b)}</td>
          <td class="col-num ${diffCls}" data-label="Diff">${diffText}</td>
        </tr>`;
    })
    .join("");
}

/* ==================== LOCAL HTML IMPORT ==================== */

function parseSavedPumbilityHtml(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const selectedOpt = doc.querySelector('select[name="t"] option[selected]');
  const tVal = selectedOpt ? selectedOpt.value : "";
  const mode = tVal === "s" ? "singles" : tVal === "d" ? "doubles" : "all";

  const totalEl = doc.querySelector(".pumbility_total_wrap .score");
  const titleEl = doc.querySelector(".pumbility_total_wrap .title");
  const totalRaw = totalEl ? totalEl.textContent.replace(/[^\d.]/g, "") : "";
  const total = totalRaw ? Number(totalRaw) : null;
  const title = titleEl ? titleEl.textContent.trim() : null;

  const entries = [];
  for (const li of doc.querySelectorAll(".rating_rangking_list_w ul.list2 > li")) {
    const ball = li.querySelector(".stepBall_img_wrap");
    if (!ball) continue;
    const ballHtml = ball.outerHTML.toLowerCase();
    if (ballHtml.includes("co_op") || ballHtml.includes("coop") || ballHtml.includes("/c_bg")) continue;
    const chartType = ballHtml.includes("/s_bg")
      ? "singles"
      : ballHtml.includes("/d_bg")
        ? "doubles"
        : null;
    if (!chartType) continue;

    const digits = [];
    for (const img of ball.querySelectorAll(".numw img")) {
      const m = (img.getAttribute("src") || "").match(/_num_(\d)\.png/i);
      if (m) digits.push(m[1]);
    }
    if (digits.length === 0) continue;
    const level = Number(digits.join(""));

    const topEl = li.querySelector(".top-wrap");
    const style = topEl ? topEl.getAttribute("style") || "" : "";
    const urlMatch = style.match(/url\(['"]?([^'")]+)['"]?\)/);
    let cardKey = null;
    if (urlMatch) {
      try {
        const u = new URL(urlMatch[1], "https://www.piugame.com");
        cardKey = u.pathname.split("/").pop() || null;
      } catch {
        cardKey = null;
      }
    }
    if (!cardKey) continue;

    const gradeSrc = li.querySelector(".bottom-wrap .grade img")?.getAttribute("src") || "";
    const gradeStem = gradeSrc.split("/").pop()?.split("?")[0].replace(/\.[^.]+$/, "").toLowerCase();
    const grade = GRADE_MAP[gradeStem] || null;

    const plateSrc = li.querySelector(".bottom-wrap .plate img")?.getAttribute("src") || "";
    let plateStem = plateSrc.split("/").pop()?.split("?")[0].replace(/\.[^.]+$/, "").toLowerCase() || "";
    if (plateStem.startsWith("s_")) plateStem = plateStem.slice(2);
    const plate = VALID_PLATES.has(plateStem.toUpperCase()) ? plateStem.toUpperCase() : null;

    const scoreRaw = li.querySelector(".bottom-wrap .score")?.textContent.replace(/[^\d.]/g, "") || "";
    const pumbility = scoreRaw ? Number(scoreRaw) : null;
    if (pumbility == null || Number.isNaN(pumbility)) continue;

    entries.push({ key: `${cardKey}|${chartType}|${level}`, pumbility, grade, plate });
  }

  const floor = entries.length > 0 ? Math.min(...entries.map((e) => e.pumbility)) : null;
  return { mode, summary: { total, title, floor, count: entries.length }, entries };
}

function loadLocalImport() {
  try {
    const raw = localStorage.getItem(IMPORT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function handleImportFiles(fileList) {
  const files = [...fileList];
  if (files.length === 0) return;
  const imported = state.localImport || { summary: {}, entriesByKey: {} };
  let parsedAny = false;

  for (const file of files) {
    const text = await file.text();
    const { mode, summary, entries } = parseSavedPumbilityHtml(text);
    if (entries.length === 0) continue;
    parsedAny = true;
    imported.summary[mode] = summary;

    for (const [k, v] of Object.entries(imported.entriesByKey)) {
      v.pools = (v.pools || []).filter((m) => m !== mode);
      if (v.pools.length === 0) delete imported.entriesByKey[k];
    }
    for (const e of entries) {
      const existing = imported.entriesByKey[e.key];
      const pools = existing ? [...new Set([...existing.pools, mode])] : [mode];
      imported.entriesByKey[e.key] = {
        pumbility: e.pumbility,
        grade: e.grade,
        plate: e.plate,
        pools,
      };
    }
  }

  if (parsedAny) {
    state.localImport = imported;
    try {
      localStorage.setItem(IMPORT_STORAGE_KEY, JSON.stringify(imported));
    } catch {
      // Ignore storage quota errors
    }
    renderCharts();
  } else {
    alert("Could not find any pumbility.php entries in the selected HTML file(s).");
  }
  importInputEl.value = "";
}

/* ==================== WIRING & INIT ==================== */

function wireEvents() {
  for (const btn of document.querySelectorAll(".nav-tab")) {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  }

  for (const btn of document.querySelectorAll("#view-charts .tab")) {
    btn.addEventListener("click", () => {
      state.mode = btn.dataset.mode;
      for (const b of document.querySelectorAll("#view-charts .tab")) {
        b.classList.toggle("active", b === btn);
      }
      renderCharts();
    });
  }

  searchEl.addEventListener("input", () => {
    state.search = searchEl.value;
    renderCharts();
  });

  hideTop50El.addEventListener("change", () => {
    state.hideTop50 = hideTop50El.checked;
    renderCharts();
  });

  hideRiseEl.addEventListener("change", () => {
    state.hideRise = hideRiseEl.checked;
    state.cmpHideRise = hideRiseEl.checked;
    cmpHideRiseEl.checked = state.cmpHideRise;
    renderCharts();
  });

  sortByEl.addEventListener("change", () => {
    state.sortBy = sortByEl.value;
    state.sortDir = state.sortBy === "song_title" ? "asc" : "desc";
    renderCharts();
  });

  sortDirEl.addEventListener("click", () => {
    state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
    renderCharts();
  });

  for (const th of document.querySelectorAll("#view-charts th.sortable")) {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (state.sortBy === key) {
        state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
      } else {
        state.sortBy = key;
        state.sortDir = key === "song_title" ? "asc" : "desc";
      }
      renderCharts();
    });
  }

  importInputEl.addEventListener("change", () => handleImportFiles(importInputEl.files));

  resetImportEl.addEventListener("click", () => {
    state.localImport = null;
    try {
      localStorage.removeItem(IMPORT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    renderCharts();
  });

  // Progress tab events
  for (const btn of document.querySelectorAll(".pmode-tab")) {
    btn.addEventListener("click", () => {
      state.progressMode = btn.dataset.pmode;
      renderProgress();
    });
  }
  for (const btn of document.querySelectorAll("#history-filters .pill")) {
    btn.addEventListener("click", () => {
      state.historyFilter = btn.dataset.hfilter;
      for (const b of document.querySelectorAll("#history-filters .pill")) {
        b.classList.toggle("active", b === btn);
      }
      renderProgress();
    });
  }

  // Compare tab events
  cmpP1El.addEventListener("change", () => {
    state.cmpP1 = cmpP1El.value.trim() || "ME";
    renderCompare();
  });
  cmpP2El.addEventListener("change", () => {
    state.cmpP2 = cmpP2El.value.trim();
    renderCompare();
  });
  cmpSwapEl.addEventListener("click", () => {
    const tmp = state.cmpP1;
    state.cmpP1 = state.cmpP2 || "ME";
    state.cmpP2 = tmp;
    cmpP1El.value = state.cmpP1;
    cmpP2El.value = state.cmpP2;
    renderCompare();
  });
  cmpHideRiseEl.addEventListener("change", () => {
    state.cmpHideRise = cmpHideRiseEl.checked;
    state.hideRise = cmpHideRiseEl.checked;
    hideRiseEl.checked = state.hideRise;
    renderCompare();
  });
  cmpShowP1El.addEventListener("change", () => {
    state.cmpShowP1 = cmpShowP1El.checked;
    renderCompare();
  });
  for (const btn of document.querySelectorAll(".cmode-tab")) {
    btn.addEventListener("click", () => {
      state.cmpMode = btn.dataset.cmode;
      renderCompare();
    });
  }
  for (const btn of document.querySelectorAll("#cmp-filters .pill")) {
    btn.addEventListener("click", () => {
      state.cmpFilter = btn.dataset.cfilter;
      renderCompare();
    });
  }
  for (const btn of document.querySelectorAll("#sim-presets .pill")) {
    btn.addEventListener("click", () => {
      state.simPmin = btn.dataset.pmin === "" ? null : Number(btn.dataset.pmin);
      state.simPmax = btn.dataset.pmax === "" ? null : Number(btn.dataset.pmax);
      simPminEl.value = state.simPmin === null ? "" : String(state.simPmin);
      simPmaxEl.value = state.simPmax === null ? "" : String(state.simPmax);
      renderCompare();
    });
  }
  simPminEl.addEventListener("input", () => {
    const raw = simPminEl.value.trim();
    state.simPmin = raw === "" || Number.isNaN(Number(raw)) ? null : Number(raw);
    renderCompare();
  });
  simPmaxEl.addEventListener("input", () => {
    const raw = simPmaxEl.value.trim();
    state.simPmax = raw === "" || Number.isNaN(Number(raw)) ? null : Number(raw);
    renderCompare();
  });
}

async function init() {
  wireEvents();
  state.localImport = loadLocalImport();
  try {
    const resp = await fetch("data/charts.json", { cache: "no-cache" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    state.charts = payload.charts || [];
    state.serverMySummary = payload.my_summary || {};

    const hasPlayerPumbility = state.charts.some((c) => c.avg_player_pumbility != null);
    state.defaultSortBy = hasPlayerPumbility ? "avg_player_pumbility" : "avg_chart_pumbility";
    state.sortBy = state.defaultSortBy;
    sortByEl.value = state.sortBy;

    const when = payload.generated_at ? payload.generated_at.replace("T", " ").replace("Z", " UTC") : "unknown";
    metaEl.textContent = `${fmtInt(payload.total_charts)} charts · ${fmtInt(payload.total_players)} players · ${fmtInt(payload.total_scores)} scores · Updated ${when}`;

    buildLevelPills();
    applyUrlParams();
    state.initialized = true;
    switchTab(state.tab);
  } catch {
    metaEl.textContent = "Dataset not loaded";
    emptyStateEl.hidden = false;
    emptyMsgEl.textContent = "data/charts.json not found yet. Run the scraper and exporter first:";
  }
}

init();
