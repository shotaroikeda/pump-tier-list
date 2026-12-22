const PIUSCORES_STORAGE_KEY = "piu_scores_sync_v1";
const PIUSCORES_API_BASE = "https://piuscores.arroweclip.se";

const PLATE_NAME_MAP = {
  "Rough Game": "RG",
  "Fair Game": "FG",
  "Talented Game": "TG",
  "Marvelous Game": "MG",
  "Superb Game": "SG",
  "Extreme Game": "EG",
  "Ultimate Game": "UG",
  "Perfect Game": "PG",
};

const SCORE_FLOORS = [
  [995000, "SSS+"],
  [990000, "SSS"],
  [985000, "SS+"],
  [980000, "SS"],
  [975000, "S+"],
  [970000, "S"],
  [960000, "AAA+"],
  [950000, "AAA"],
  [940000, "AA+"],
  [920000, "AA"],
  [900000, "A+"],
  [800000, "A"],
  [700000, "B"],
  [600000, "C"],
  [500000, "D"],
];

const DOUBLES_GRADE_MULTS = {
  F: 1.0,
  D: 1.1,
  C: 1.2,
  B: 1.25,
  A: 1.3,
  "A+": 1.35,
  AA: 1.37,
  "AA+": 1.39,
  AAA: 1.41,
  "AAA+": 1.43,
  S: 1.45,
  "S+": 1.46,
  SS: 1.47,
  "SS+": 1.48,
  SSS: 1.49,
  "SSS+": 1.5,
};

const SINGLES_GRADE_MULTS = {
  ...DOUBLES_GRADE_MULTS,
  F: 0.9,
  D: 1.0,
  C: 1.1,
  B: 1.2,
  A: 1.28,
  "A+": 1.33,
  AA: 1.36,
};

const DOUBLES_PLATE_BONUSES = {
  RG: 0.0,
  FG: 0.002,
  TG: 0.004,
  MG: 0.006,
  SG: 0.008,
  EG: 0.012,
  UG: 0.016,
  PG: 0.02,
};

const SINGLES_PLATE_BONUSES = {
  ...DOUBLES_PLATE_BONUSES,
  EG: 0.014,
  UG: 0.017,
};

const GAUSS_SIGMA = 10000.0;
const GAUSS_SHRINKAGE = 10;
const VALID_TABS = new Set(["charts", "tierlist", "progress", "compare"]);
const VALID_TL_SORTS = new Set(["median_desc", "median_asc", "median_mad_desc", "std_asc"]);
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
  piuscoresChartMap: new Map(),
  availableLevels: { singles: [], doubles: [] },
  serverMySummary: {},
  piuscoresData: null,
  piuscoresClusterCache: null,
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
  // Tier List tab
  tlMode: "all",
  tlLevels: { singles: new Set(), doubles: new Set() },
  tlLastLevel: { singles: null, doubles: null },
  tlSort: "median_desc",
  tlSearch: "",
  tlHideTop50: false,
};

const metaEl = document.getElementById("meta");
const myStatsEl = document.getElementById("my-stats");
const openPiuscoresEl = document.getElementById("open-piuscores");
const resetImportEl = document.getElementById("reset-import");
const psModalEl = document.getElementById("piuscores-modal");
const psCloseBtnEl = document.getElementById("ps-close-btn");
const psTokenEl = document.getElementById("ps-token");
const psIncludeP1El = document.getElementById("ps-include-p1");
const psRememberTokenEl = document.getElementById("ps-remember-token");
const psStatusEl = document.getElementById("ps-status");
const psAccountInfoEl = document.getElementById("ps-account-info");
const psSyncBtnEl = document.getElementById("ps-sync-btn");
const psClearBtnEl = document.getElementById("ps-clear-btn");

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

// Tier List tab refs
const tlSearchEl = document.getElementById("tl-search");
const tlHideTop50El = document.getElementById("tl-hide-top50");
const tlHideRiseEl = document.getElementById("tl-hide-rise");
const tlSortEl = document.getElementById("tl-sort");
const tlLevelPillsEl = document.getElementById("tl-level-pills");
const tlSummaryEl = document.getElementById("tl-summary");
const tlAxisEl = document.getElementById("tl-axis");
const tlGraphEl = document.getElementById("tl-graph");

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
  const summarySource = state.piuscoresData ? state.piuscoresData.summary : state.serverMySummary;
  if (!summarySource) return null;
  return summarySource[state.mode] || summarySource.all || null;
}

function getMyChartInfo(chart) {
  if (state.piuscoresData) {
    const idx = chart.piuscores_id ? state.piuscoresChartMap.get(chart.piuscores_id) : undefined;
    const entry = idx != null ? state.piuscoresData.p2Scores?.[String(idx)] : null;
    if (!entry || entry[4] === false) {
      return { pumbility: null, grade: null, plate: null, pools: [] };
    }
    return {
      pumbility: entry[1],
      grade: entry[2],
      plate: entry[3],
      pools: state.piuscoresData.p2Top50Pools?.[String(idx)] || [],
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
  resetImportEl.hidden = !state.piuscoresData;
  if (!summary || summary.total == null) {
    myStatsEl.innerHTML = `<span class="muted">No personal scores loaded</span>`;
    return;
  }
  const modeLabel = state.mode === "all" ? "All" : state.mode === "singles" ? "Singles" : "Doubles";
  let srcTag = "";
  if (state.piuscoresData) {
    const prof = state.piuscoresData.profile || {};
    const who = prof.gameTag || prof.username || "PIU Scores";
    srcTag = ` <span class="muted">(${escapeHtml(who)} · PIU Scores)</span>`;
  }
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

  const tlMode = params.get("tlMode");
  if (tlMode && VALID_MODES.has(tlMode)) state.tlMode = tlMode;
  const tlSort = params.get("tlSort");
  if (tlSort && VALID_TL_SORTS.has(tlSort)) state.tlSort = tlSort;
  if (state.tab === "tierlist") {
    for (const [param, type] of [
      ["s", "singles"],
      ["d", "doubles"],
    ]) {
      const raw = params.get(param);
      if (!raw) continue;
      const allowed = new Set(state.availableLevels[type]);
      for (const part of raw.split(",")) {
        const lvl = Number(part.trim());
        if (Number.isInteger(lvl) && allowed.has(lvl)) state.tlLevels[type].add(lvl);
      }
    }
    if (q) {
      state.tlSearch = q;
      tlSearchEl.value = q;
    }
    if (params.get("hideTop50") === "1" || params.get("hideTop50") === "true") {
      state.tlHideTop50 = true;
      tlHideTop50El.checked = true;
    }
    if (params.get("hideRise") === "1" || params.get("hideRise") === "true") {
      tlHideRiseEl.checked = true;
    }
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
  } else if (state.tab === "tierlist") {
    if (state.tlMode !== "all") params.set("tlMode", state.tlMode);
    const sLevels = [...state.tlLevels.singles].sort((a, b) => a - b);
    if (sLevels.length > 0) params.set("s", sLevels.join(","));
    const dLevels = [...state.tlLevels.doubles].sort((a, b) => a - b);
    if (dLevels.length > 0) params.set("d", dLevels.join(","));
    if (state.tlSort !== "median_desc") params.set("tlSort", state.tlSort);
    const tq = state.tlSearch.trim();
    if (tq) params.set("q", tq);
    if (state.tlHideTop50) params.set("hideTop50", "1");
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
  document.getElementById("view-tierlist").hidden = state.tab !== "tierlist";
  document.getElementById("view-progress").hidden = state.tab !== "progress";
  document.getElementById("view-compare").hidden = state.tab !== "compare";

  if (state.tab === "charts") {
    renderCharts();
  } else if (state.tab === "tierlist") {
    buildTierListPills();
    renderTierList();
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

/* ==================== TAB 2: TIER LIST GRAPH ==================== */

function tierColor(frac) {
  const stops = [
    [0.0, [34, 197, 94]],   // emerald (easiest)
    [0.35, [56, 189, 248]], // sky
    [0.7, [245, 158, 11]],  // amber
    [1.0, [239, 68, 68]],   // red (hardest)
  ];
  const t = Math.max(0, Math.min(1, frac));
  for (let i = 0; i < stops.length - 1; i++) {
    const [a, ca] = stops[i];
    const [b, cb] = stops[i + 1];
    if (t >= a && t <= b) {
      const u = (t - a) / (b - a || 1);
      const r = Math.round(ca[0] + (cb[0] - ca[0]) * u);
      const g = Math.round(ca[1] + (cb[1] - ca[1]) * u);
      const bl = Math.round(ca[2] + (cb[2] - ca[2]) * u);
      return `rgb(${r}, ${g}, ${bl})`;
    }
  }
  return "rgb(56, 189, 248)";
}

function buildTierListPills() {
  tlLevelPillsEl.innerHTML = "";
  for (const type of ["singles", "doubles"]) {
    const levels = state.availableLevels[type] || [];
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
      state.tlLevels[type].clear();
      state.tlLastLevel[type] = null;
      updateTierListActivePills();
      renderTierList();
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
        if (ev.shiftKey && state.tlLastLevel[type] != null) {
          const lo = Math.min(state.tlLastLevel[type], lvl);
          const hi = Math.max(state.tlLastLevel[type], lvl);
          for (const candidate of levels) {
            if (candidate >= lo && candidate <= hi) state.tlLevels[type].add(candidate);
          }
        } else if (state.tlLevels[type].has(lvl)) {
          state.tlLevels[type].delete(lvl);
        } else {
          state.tlLevels[type].add(lvl);
        }
        state.tlLastLevel[type] = lvl;
        updateTierListActivePills();
        renderTierList();
      });
      group.appendChild(btn);
    }

    tlLevelPillsEl.appendChild(group);
  }
  updateTierListActivePills();
}

function updateTierListActivePills() {
  for (const btn of document.querySelectorAll(".tl-mode-tab")) {
    btn.classList.toggle("active", btn.dataset.tlmode === state.tlMode);
  }
  for (const group of tlLevelPillsEl.querySelectorAll(".pill-group")) {
    const type = group.dataset.group;
    group.hidden = state.tlMode !== "all" && state.tlMode !== type;
    for (const btn of group.querySelectorAll(".pill")) {
      if (!btn.dataset.level) {
        btn.classList.toggle("active", state.tlLevels[type].size === 0);
      } else {
        btn.classList.toggle("active", state.tlLevels[type].has(Number(btn.dataset.level)));
      }
    }
  }
}

function renderTierList() {
  renderMyBar();
  syncUrlParams();
  updateTierListActivePills();
  tlSortEl.value = state.tlSort;
  tlHideRiseEl.checked = state.hideRise;
  tlHideTop50El.checked = state.tlHideTop50;

  const summarySource = state.piuscoresData ? state.piuscoresData.summary : state.serverMySummary;
  const activeFloor = summarySource?.[state.tlMode]?.floor ?? summarySource?.all?.floor ?? null;
  const q = state.tlSearch.trim().toLowerCase();

  const items = [];
  for (const c of state.charts) {
    if (state.tlMode !== "all" && c.chart_type !== state.tlMode) continue;
    const activeSet = state.tlLevels[c.chart_type];
    if (activeSet && activeSet.size > 0 && !activeSet.has(c.level)) continue;
    if (c.median_chart_pumbility == null) continue;
    if (state.hideRise && c.is_rise) continue;
    if (q && !c.song_title.toLowerCase().includes(q)) continue;

    const my = getMyChartInfo(c);
    const inPool = my.pools.includes(state.tlMode);
    if (state.tlHideTop50 && inPool) continue;

    const med = c.median_chart_pumbility;
    const avg = c.avg_chart_pumbility ?? med;
    const mad = c.mad_chart_pumbility ?? 0;
    const std = c.std_chart_pumbility ?? 0;
    items.push({ c, my, inPool, med, avg, mad, std });
  }

  items.sort((a, b) => {
    if (state.tlSort === "median_mad_desc") {
      return (
        (b.med - b.mad) - (a.med - a.mad) ||
        (b.avg - b.std) - (a.avg - a.std) ||
        b.med - a.med ||
        a.c.song_title.localeCompare(b.c.song_title)
      );
    }
    if (state.tlSort === "median_asc") {
      return a.med - b.med || a.avg - b.avg || a.c.song_title.localeCompare(b.c.song_title);
    }
    if (state.tlSort === "std_asc") {
      return a.std - b.std || b.med - a.med || a.c.song_title.localeCompare(b.c.song_title);
    }
    // Default: median_desc (highest -> lowest median chart Pumbility)
    return b.med - a.med || b.avg - a.avg || a.c.song_title.localeCompare(b.c.song_title);
  });

  const parts = [state.tlMode === "all" ? "All" : state.tlMode === "singles" ? "Singles" : "Doubles"];
  for (const type of ["singles", "doubles"]) {
    if (state.tlMode !== "all" && state.tlMode !== type) continue;
    if (state.tlLevels[type].size > 0) {
      const p = type === "singles" ? "S" : "D";
      parts.push([...state.tlLevels[type]].sort((a, b) => a - b).map((l) => `${p}${l}`).join(", "));
    }
  }
  const dirLabel =
    state.tlSort === "median_desc" || state.tlSort === "median_mad_desc"
      ? "High ↑ · Low ↓"
      : "Low ↑ · High ↓";
  tlSummaryEl.textContent = `${parts.join(" · ")} · ${items.length} charts (${dirLabel})`;

  if (items.length === 0) {
    tlAxisEl.innerHTML = "";
    tlGraphEl.innerHTML = `<div class="tl-empty">No charts match the current filters.</div>`;
    return;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  for (const it of items) {
    const spread = Math.max(it.mad, it.std);
    minX = Math.min(minX, it.med - spread);
    maxX = Math.max(maxX, it.med + spread);
    if (it.my.pumbility != null) {
      minX = Math.min(minX, it.my.pumbility);
      maxX = Math.max(maxX, it.my.pumbility);
    }
  }
  if (activeFloor != null && activeFloor >= minX - 15 && activeFloor <= maxX + 15) {
    minX = Math.min(minX, activeFloor);
    maxX = Math.max(maxX, activeFloor);
  }
  minX = Math.floor(minX - 2);
  maxX = Math.ceil(maxX + 2);
  const span = Math.max(1, maxX - minX);
  const pctOf = (v) => Math.max(0, Math.min(100, ((v - minX) / span) * 100));

  const ticks = [];
  for (let i = 0; i <= 4; i++) {
    ticks.push(minX + (span * i) / 4);
  }
  const tickLabelsHtml = ticks
    .map((v, i) => `<span class="tl-tick-label" style="left:${(i * 25).toFixed(1)}%">${v.toFixed(0)}</span>`)
    .join("");
  const gridlinesHtml = ticks
    .map((_, i) => `<span class="tl-gridline" style="left:${(i * 25).toFixed(1)}%"></span>`)
    .join("");
  const floorLineHtml =
    activeFloor != null && activeFloor >= minX && activeFloor <= maxX
      ? `<span class="tl-floor-line" style="left:${pctOf(activeFloor).toFixed(2)}%" title="My Top-50 Floor: ${fmtNum(activeFloor)}"></span>`
      : "";

  tlAxisEl.innerHTML = `
    <span class="tl-axis-title">Chart (${dirLabel})</span>
    <div class="tl-axis-track">${tickLabelsHtml}</div>
    <span class="tl-axis-right">Median (± MAD / Std)</span>`;

  const denom = Math.max(1, items.length - 1);
  tlGraphEl.innerHTML = items
    .map((it, idx) => {
      const cPrefix = it.c.chart_type === "singles" ? "S" : "D";
      const color = tierColor(idx / denom);
      const medX = pctOf(it.med);
      const madL = pctOf(it.med - it.mad);
      const madR = pctOf(it.med + it.mad);
      const stdL = pctOf(it.med - it.std);
      const stdR = pctOf(it.med + it.std);
      const myHtml =
        it.my.pumbility != null
          ? `<span class="tl-my-dot" style="left:${pctOf(it.my.pumbility).toFixed(2)}%"></span>`
          : "";
      const thumb = it.c.card
        ? `<img class="tl-thumb" src="${escapeHtml(it.c.card)}" alt="" loading="lazy" />`
        : `<span class="tl-thumb" aria-hidden="true"></span>`;
      const myLine =
        it.my.pumbility != null
          ? `\nMy Pumbility: ${fmtNum(it.my.pumbility)} (${[it.my.grade, it.my.plate].filter(Boolean).join(" ") || "PB"})`
          : "";
      const tip =
        `#${idx + 1} ${it.c.song_title} ${cPrefix}${it.c.level}\n` +
        `Median: ${fmtNum(it.med)} | Avg: ${fmtNum(it.avg)}\n` +
        `MAD-σ: ±${fmtNum(it.mad)} | Std: ±${fmtNum(it.std)} (Var: ${(it.std * it.std).toFixed(1)})\n` +
        `Scores: ${it.c.score_count}` +
        myLine;

      return `
        <div class="tl-row${it.inPool ? " in-top50" : ""}" title="${escapeHtml(tip)}">
          <div class="tl-label">
            <span class="tl-rank">${idx + 1}</span>
            ${thumb}
            <span class="tl-song">${escapeHtml(it.c.song_title)}</span>
            ${riseTag(it.c.is_rise)}
            <span class="badge tl-badge ${it.c.chart_type === "singles" ? "badge-singles" : "badge-doubles"}">${cPrefix}${it.c.level}</span>
          </div>
          <div class="tl-track">
            ${gridlinesHtml}
            ${floorLineHtml}
            <span class="tl-whisker" style="left:${stdL.toFixed(2)}%;width:${Math.max(0.2, stdR - stdL).toFixed(2)}%"></span>
            <span class="tl-mad-bar" style="left:${madL.toFixed(2)}%;width:${Math.max(0.3, madR - madL).toFixed(2)}%;background:${color}"></span>
            <span class="tl-dot" style="left:${medX.toFixed(2)}%;background:${color}"></span>
            ${myHtml}
          </div>
          <div class="tl-stats">
            <div class="tl-med-val" style="color:${color}">${fmtNum(it.med)}</div>
            <div class="tl-spread-val">±${it.mad.toFixed(1)} · σ ${it.std.toFixed(1)}</div>
          </div>
        </div>`;
    })
    .join("");
}

/* ==================== TAB 3: PROGRESS ==================== */

async function ensureProgressLoaded() {
  if (state.piuscoresData?.progress) {
    renderProgress();
    return;
  }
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
  const data = state.piuscoresData?.progress || state.progressData;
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

function getActiveClusterData() {
  if (!state.playersData) return null;
  if (!state.piuscoresData) return state.playersData.cluster || null;
  if (state.piuscoresClusterCache) return state.piuscoresClusterCache;

  const ps = state.piuscoresData;
  const myTag = (ps.profile?.gameTag || "").trim();
  const myScores = {};

  for (const [idxStr, vals] of Object.entries(ps.p2Scores || {})) {
    const score = vals[0];
    if (score != null && score > 0) myScores[Number(idxStr)] = score;
  }
  for (const [idxStr, vals] of Object.entries(ps.p1Scores || {})) {
    const idx = Number(idxStr);
    const score = vals[0];
    if (score != null && score > (myScores[idx] || 0)) myScores[idx] = score;
  }

  const myChartCount = Object.keys(myScores).length;
  const myPumb = ps.summary?.all?.total ?? null;
  const myTop50Set = new Set();
  for (const [idxStr, pools] of Object.entries(ps.p2Top50Pools || {})) {
    if (pools.includes("all")) myTop50Set.add(Number(idxStr));
  }

  const invTwoSigmaSq = 1.0 / (2.0 * GAUSS_SIGMA * GAUSS_SIGMA);
  const candidates = [];
  let totalPlayers = 0;

  for (const [pid, rank, pumb] of state.playersData.players || []) {
    if (myTag && pid === myTag) continue;
    const peerList = state.playersData.top50?.[pid];
    if (!peerList || peerList.length === 0) continue;
    totalPlayers++;

    let kSum = 0;
    let nShared = 0;
    let sharedTop50 = 0;
    let newCount = 0;
    for (const [idx, pScore, pPumb] of peerList) {
      if (myTop50Set.has(idx)) {
        sharedTop50++;
        const myP2 = ps.p2Scores?.[String(idx)];
        if (myP2 && pPumb > myP2[1]) newCount++;
      } else {
        newCount++;
      }
      const myScore = myScores[idx];
      if (myScore != null && pScore > 0) {
        const diff = pScore - myScore;
        kSum += Math.exp(-(diff * diff) * invTwoSigmaSq);
        nShared++;
      }
    }
    if (nShared === 0) continue;
    const simVal = Number((kSum / (nShared + GAUSS_SHRINKAGE)).toFixed(3));
    if (simVal > 0) {
      candidates.push([pid, rank, pumb, simVal, nShared, sharedTop50, newCount]);
    }
  }

  candidates.sort((a, b) => (b[3] !== a[3] ? b[3] - a[3] : a[0].localeCompare(b[0])));
  const similar = candidates.slice(0, 10).map(([pid, rank, pumb, sim, nShared, sharedTop50, newCount]) => ({
    player_id: pid,
    leaderboard_rank: rank,
    leaderboard_pumbility: pumb,
    similarity: sim,
    shared_charts: nShared,
    shared_top50: sharedTop50,
    new_chart_count: newCount,
  }));

  state.piuscoresClusterCache = {
    my_player_id: myTag || ps.profile?.username || null,
    my_pumbility: myPumb,
    my_chart_count: myChartCount,
    total_players: totalPlayers,
    sigma: GAUSS_SIGMA,
    shrinkage: GAUSS_SHRINKAGE,
    similar,
    candidates,
  };
  return state.piuscoresClusterCache;
}

function getPlayerScoreMap(playerId) {
  const data = state.playersData;
  const map = new Map();
  if (!data) return map;

  const psTag = state.piuscoresData?.profile?.gameTag;
  const isMe =
    playerId === "ME" ||
    (psTag && playerId === psTag) ||
    (!state.piuscoresData && data.me?.player_id && playerId === data.me.player_id);

  if (isMe) {
    if (state.piuscoresData) {
      for (const [idxStr, vals] of Object.entries(state.piuscoresData.p2Scores || {})) {
        if (vals[4] === false) continue;
        map.set(Number(idxStr), {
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
        for (const [idxStr, vals] of Object.entries(state.piuscoresData.p1Scores || {})) {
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
  const ps = state.piuscoresData;
  const psTag = ps?.profile?.gameTag;
  const isMe =
    playerId === "ME" ||
    (psTag && playerId === psTag) ||
    (!ps && data?.me?.player_id && playerId === data.me.player_id);

  if (isMe) {
    if (ps) {
      const who = ps.profile?.gameTag || ps.profile?.username || "PIU Scores";
      const sum = ps.summary?.[state.cmpMode] || ps.summary?.all || {};
      return {
        label: `ME (${who})`,
        rank: sum.rank ?? ps.summary?.all?.rank ?? null,
        pumbility: sum.total ?? null,
      };
    }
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
  const cl = getActiveClusterData();
  if (!cl) return [];
  const myPumb = cl.my_pumbility ?? state.piuscoresData?.summary?.all?.total ?? state.playersData?.me?.total_all ?? null;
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
  const cl = getActiveClusterData();
  if (!cl) return;

  const myPumb = cl.my_pumbility ?? state.piuscoresData?.summary?.all?.total ?? state.playersData?.me?.total_all ?? null;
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

/* ==================== PIU SCORES API SYNC ==================== */

function gradeFromScore(score) {
  for (const [floor, grade] of SCORE_FLOORS) {
    if (score >= floor) return grade;
  }
  return "F";
}

function normalizePlate(rawPlate) {
  if (!rawPlate) return null;
  if (PLATE_NAME_MAP[rawPlate]) return PLATE_NAME_MAP[rawPlate];
  const upper = String(rawPlate).trim().toUpperCase();
  return Object.values(PLATE_NAME_MAP).includes(upper) ? upper : null;
}

function computePhoenix2Pumbility(level, chartType, score, grade, plate) {
  if (!level || level < 10) return 0.0;
  const isSingles = chartType === "singles";
  const eff = isSingles ? level + 1 : level;
  const base = 130 + 5 * eff + 5 * Math.max(0, eff - 24);
  const resolvedGrade = grade || gradeFromScore(score);
  const gTable = isSingles ? SINGLES_GRADE_MULTS : DOUBLES_GRADE_MULTS;
  const gMult = gTable[resolvedGrade] ?? gTable.F;
  const pTable = isSingles ? SINGLES_PLATE_BONUSES : DOUBLES_PLATE_BONUSES;
  let pBonus = 0.0;
  if (plate && pTable[plate] != null) {
    pBonus = pTable[plate];
  } else if (score === 1000000) {
    pBonus = pTable.PG;
  }
  return Math.round(base * (gMult + pBonus) * 100) / 100;
}

function loadPiuscoresStorage() {
  try {
    const raw = localStorage.getItem(PIUSCORES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function savePiuscoresStorage(payload) {
  try {
    localStorage.setItem(PIUSCORES_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function clearPiuscoresStorage() {
  try {
    localStorage.removeItem(PIUSCORES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  state.piuscoresData = null;
  state.piuscoresClusterCache = null;
  psTokenEl.value = "";
  setPsStatus("Cleared local PIU Scores data. Showing Invoker's default dataset.");
  updatePsModalAccount();
  refreshActiveView();
}

function setPsStatus(msg, kind = "") {
  psStatusEl.textContent = msg;
  psStatusEl.className = `modal-status${kind ? ` ${kind}` : ""}`;
}

function updatePsModalAccount() {
  const ps = state.piuscoresData;
  if (!ps) {
    psAccountInfoEl.hidden = true;
    psAccountInfoEl.textContent = "";
    return;
  }
  const prof = ps.profile || {};
  const who = [prof.gameTag, prof.username].filter(Boolean).join(" / ") || "Connected";
  const synced = ps.syncedAt ? ps.syncedAt.replace("T", " ").slice(0, 16) + " UTC" : "";
  const p2Count = Object.keys(ps.p2Scores || {}).length;
  const p1Count = Object.keys(ps.p1Scores || {}).length;
  psAccountInfoEl.hidden = false;
  psAccountInfoEl.innerHTML =
    `<strong>${escapeHtml(who)}</strong>` +
    (ps.summary?.all?.total != null ? ` · Pumbility <strong>${fmtNum(ps.summary.all.total)}</strong>` : "") +
    `<br/>${p2Count} P2 Lv.20+ charts · ${p1Count} P1 Lv.20+ charts` +
    (synced ? ` · Synced ${escapeHtml(synced)}` : "");
}

function refreshActiveView() {
  renderMyBar();
  if (state.tab === "charts") {
    renderCharts();
  } else if (state.tab === "tierlist") {
    renderTierList();
  } else if (state.tab === "progress") {
    ensureProgressLoaded();
  } else if (state.tab === "compare") {
    ensurePlayersLoaded();
  }
}

async function psFetchJson(url, headers) {
  let resp;
  try {
    resp = await fetch(url, { headers });
  } catch {
    throw new Error("Network error reaching piuscores.arroweclip.se.");
  }
  if (resp.status === 401 || resp.status === 403) {
    throw new Error("Invalid or expired API token (HTTP " + resp.status + ").");
  }
  if (resp.status === 429) {
    throw new Error("Rate limited by PIU Scores (HTTP 429). Wait a moment and retry.");
  }
  if (!resp.ok) {
    throw new Error(`PIU Scores API error (HTTP ${resp.status}).`);
  }
  return resp.json();
}

async function psFetchAllPages(startUrl, headers, onPage) {
  const all = [];
  let url = startUrl;
  let pages = 0;
  while (url && pages < 50) {
    const data = await psFetchJson(url, headers);
    const items = data?.data || [];
    all.push(...items);
    pages++;
    if (onPage) onPage(pages, all.length);
    url = data?.next || null;
  }
  return all;
}

function buildTimelineFromScores(rows) {
  const sorted = [...rows]
    .filter((r) => !r.isBroken && r.recordedAt && r.pumbility > 0)
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));

  const running = new Map();
  let prevTotal = 0;
  const points = [];
  for (const r of sorted) {
    if (r.pumbility <= (running.get(r.chartId) ?? -1)) continue;
    running.set(r.chartId, r.pumbility);
    const top50 = [...running.values()].sort((a, b) => b - a).slice(0, 50);
    const total = Math.round(top50.reduce((s, v) => s + v, 0) * 100) / 100;
    if (total > prevTotal) {
      prevTotal = total;
      const chart = r.idx != null ? state.charts[r.idx] : null;
      points.push({
        date: r.recordedAt,
        total,
        count: top50.length,
        song_title: chart ? chart.song_title : `Chart ${r.chartId.slice(0, 8)}`,
        chart_type: r.chartType,
        level: chart ? chart.level : 0,
        score: r.score,
        grade: r.grade,
        plate: r.plate,
        chart_pumbility: Math.round(r.pumbility * 100) / 100,
      });
    }
  }
  return points;
}

async function syncFromPiuscores(rawToken, includeP1, rememberToken) {
  const token = rawToken.trim();
  if (!token) {
    setPsStatus("Please enter your PIU Scores personal API token.", "error");
    return;
  }
  const headers = { Authorization: `Basic ${btoa("me:" + token)}` };
  psSyncBtnEl.disabled = true;
  setPsStatus("Connecting to PIU Scores...");
  try {
    const tasks = [
      psFetchJson(`${PIUSCORES_API_BASE}/api/v2/players/me`, headers),
      psFetchJson(`${PIUSCORES_API_BASE}/api/v2/players/me/stats?mix=Phoenix2`, headers),
      psFetchAllPages(`${PIUSCORES_API_BASE}/api/v2/players/me/scores?mix=Phoenix2&chartType=Single&limit=500`, headers),
      psFetchAllPages(`${PIUSCORES_API_BASE}/api/v2/players/me/scores?mix=Phoenix2&chartType=Double&limit=500`, headers),
      psFetchJson(`${PIUSCORES_API_BASE}/api/v2/players/me/journal?mix=Phoenix2&limit=100`, headers).catch(() => ({ data: [] })),
    ];
    if (includeP1) {
      tasks.push(
        psFetchAllPages(`${PIUSCORES_API_BASE}/api/v2/players/me/scores?mix=Phoenix&minLevel=18&limit=500`, headers)
      );
    }

    setPsStatus("Fetching profile, Phoenix 2 scores" + (includeP1 ? ", and Phoenix 1 scores..." : "..."));
    const results = await Promise.all(tasks);
    const [profile, stats, p2Singles, p2Doubles, journalPage] = results;
    const p1Raw = includeP1 ? results[5] || [] : [];

    const allP2Rows = [
      ...p2Singles.map((s) => ({
        chartId: s.chartId,
        idx: state.piuscoresChartMap.get(s.chartId) ?? null,
        chartType: "singles",
        score: s.score,
        grade: s.letterGrade || (s.score != null ? gradeFromScore(s.score) : null),
        plate: s.isBroken ? null : normalizePlate(s.plate),
        isBroken: Boolean(s.isBroken),
        pumbility: s.isBroken ? 0 : Number(s.pumbility || 0),
        recordedAt: s.recordedAt || null,
      })),
      ...p2Doubles.map((s) => ({
        chartId: s.chartId,
        idx: state.piuscoresChartMap.get(s.chartId) ?? null,
        chartType: "doubles",
        score: s.score,
        grade: s.letterGrade || (s.score != null ? gradeFromScore(s.score) : null),
        plate: s.isBroken ? null : normalizePlate(s.plate),
        isBroken: Boolean(s.isBroken),
        pumbility: s.isBroken ? 0 : Number(s.pumbility || 0),
        recordedAt: s.recordedAt || null,
      })),
    ];

    const p2Scores = {};
    for (const r of allP2Rows) {
      if (r.idx == null || r.score == null || r.score <= 0) continue;
      const key = String(r.idx);
      const pumb = Math.round(r.pumbility * 100) / 100;
      const prev = p2Scores[key];
      if (!prev || r.score > prev[0]) {
        p2Scores[key] = [r.score, pumb, r.grade, r.plate, !r.isBroken, r.recordedAt];
      }
    }

    // Compute exact Top-50 pools across ALL passing P2 scores
    const passingAll = allP2Rows.filter((r) => !r.isBroken && r.pumbility > 0).sort((a, b) => b.pumbility - a.pumbility);
    const passingS = passingAll.filter((r) => r.chartType === "singles");
    const passingD = passingAll.filter((r) => r.chartType === "doubles");
    const topAll = passingAll.slice(0, 50);
    const topS = passingS.slice(0, 50);
    const topD = passingD.slice(0, 50);

    const p2Top50Pools = {};
    const addPool = (list, mode) => {
      for (const r of list) {
        if (r.idx == null) continue;
        const key = String(r.idx);
        if (!p2Top50Pools[key]) p2Top50Pools[key] = [];
        if (!p2Top50Pools[key].includes(mode)) p2Top50Pools[key].push(mode);
      }
    };
    addPool(topAll, "all");
    addPool(topS, "singles");
    addPool(topD, "doubles");

    const floorOf = (list) => (list.length > 0 ? Math.round(list[list.length - 1].pumbility * 100) / 100 : null);
    const summary = {
      all: {
        total: stats?.pumbility ?? null,
        rank: stats?.estimatedPumbilityRank ?? null,
        title: stats?.estimatedPumbilityRank ? `Est. #${stats.estimatedPumbilityRank}` : null,
        floor: floorOf(topAll),
        count: topAll.length,
      },
      singles: {
        total: stats?.singlesPumbility ?? null,
        rank: stats?.estimatedSinglesPumbilityRank ?? null,
        title: stats?.estimatedSinglesPumbilityRank ? `Est. #${stats.estimatedSinglesPumbilityRank}` : null,
        floor: floorOf(topS),
        count: topS.length,
      },
      doubles: {
        total: stats?.doublesPumbility ?? null,
        rank: stats?.estimatedDoublesPumbilityRank ?? null,
        title: stats?.estimatedDoublesPumbilityRank ? `Est. #${stats.estimatedDoublesPumbilityRank}` : null,
        floor: floorOf(topD),
        count: topD.length,
      },
    };

    const p1Scores = {};
    for (const s of p1Raw) {
      const idx = state.piuscoresChartMap.get(s.chartId);
      if (idx == null || !s.score || s.score <= 0) continue;
      const chart = state.charts[idx];
      const isPass = !s.isBroken;
      const grade = s.letterGrade || gradeFromScore(s.score);
      const plate = isPass ? normalizePlate(s.plate) : null;
      const pumb = isPass ? computePhoenix2Pumbility(chart.level, chart.chart_type, s.score, grade, plate) : 0.0;
      const key = String(idx);
      const prev = p1Scores[key];
      if (!prev || s.score > prev[0]) {
        p1Scores[key] = [s.score, pumb, grade, plate, isPass, s.recordedAt || null];
      }
    }

    const journalItems = journalPage?.data || [];
    const recentPlays = journalItems
      .map((j) => {
        const idx = state.piuscoresChartMap.get(j.chartId);
        const chart = idx != null ? state.charts[idx] : null;
        if (!chart) return null;
        const isPass = !j.isBroken;
        const grade = j.letterGrade || (j.score != null ? gradeFromScore(j.score) : null);
        const plate = isPass ? normalizePlate(j.plate) : null;
        const judg = j.judgments || null;
        return {
          played_at: j.occurredAt || null,
          song_title: chart.song_title,
          chart_type: chart.chart_type,
          level: chart.level,
          score: j.score ?? null,
          grade,
          plate,
          is_pass: isPass,
          chart_pumbility: isPass && j.score != null ? computePhoenix2Pumbility(chart.level, chart.chart_type, j.score, grade, plate) : 0.0,
          perfect: judg?.perfects ?? null,
          great: judg?.greats ?? null,
          good: judg?.goods ?? null,
          bad: judg?.bads ?? null,
          miss: judg?.misses ?? null,
          source: "recently_played",
        };
      })
      .filter(Boolean);

    const timelines = {
      all: buildTimelineFromScores(passingAll),
      singles: buildTimelineFromScores(passingS),
      doubles: buildTimelineFromScores(passingD),
    };
    const dates = allP2Rows.map((r) => r.recordedAt).filter(Boolean).sort();
    const passedTotal = allP2Rows.filter((r) => !r.isBroken).length;

    const payload = {
      syncedAt: new Date().toISOString(),
      token: rememberToken ? token : null,
      includeP1,
      profile: {
        userId: profile?.userId || null,
        username: profile?.username || null,
        gameTag: profile?.gameTag || null,
        country: profile?.country || null,
      },
      summary,
      p2Scores,
      p2Top50Pools,
      p1Scores,
      progress: {
        summary: {
          total_plays: recentPlays.length || allP2Rows.length,
          total_best_scores: allP2Rows.length,
          passed_plays: recentPlays.length ? recentPlays.filter((p) => p.is_pass).length : passedTotal,
          first_date: dates[0] || null,
          last_date: dates[dates.length - 1] || null,
        },
        timelines,
        recent_plays: recentPlays,
      },
    };

    state.piuscoresData = payload;
    state.piuscoresClusterCache = null;
    const saved = savePiuscoresStorage(payload);
    updatePsModalAccount();
    setPsStatus(
      saved
        ? `Synced ${Object.keys(p2Scores).length} P2 Lv.20+ charts${includeP1 ? ` and ${Object.keys(p1Scores).length} P1 charts` : ""}.`
        : "Synced in memory (localStorage quota exceeded).",
      "ok"
    );
    refreshActiveView();
  } catch (err) {
    setPsStatus(err instanceof Error ? err.message : "Sync failed.", "error");
  } finally {
    psSyncBtnEl.disabled = false;
  }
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

  openPiuscoresEl.addEventListener("click", () => {
    const ps = state.piuscoresData;
    if (ps?.token) psTokenEl.value = ps.token;
    if (ps && typeof ps.includeP1 === "boolean") psIncludeP1El.checked = ps.includeP1;
    setPsStatus("");
    updatePsModalAccount();
    psModalEl.showModal();
  });
  psCloseBtnEl.addEventListener("click", () => psModalEl.close());
  psModalEl.addEventListener("click", (ev) => {
    if (ev.target === psModalEl) psModalEl.close();
  });
  psSyncBtnEl.addEventListener("click", () =>
    syncFromPiuscores(psTokenEl.value, psIncludeP1El.checked, psRememberTokenEl.checked)
  );
  psClearBtnEl.addEventListener("click", clearPiuscoresStorage);
  resetImportEl.addEventListener("click", clearPiuscoresStorage);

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

  // Tier List tab events
  for (const btn of document.querySelectorAll(".tl-mode-tab")) {
    btn.addEventListener("click", () => {
      state.tlMode = btn.dataset.tlmode;
      updateTierListActivePills();
      renderTierList();
    });
  }
  tlSearchEl.addEventListener("input", () => {
    state.tlSearch = tlSearchEl.value;
    renderTierList();
  });
  tlHideTop50El.addEventListener("change", () => {
    state.tlHideTop50 = tlHideTop50El.checked;
    renderTierList();
  });
  tlHideRiseEl.addEventListener("change", () => {
    state.hideRise = tlHideRiseEl.checked;
    hideRiseEl.checked = state.hideRise;
    state.cmpHideRise = state.hideRise;
    cmpHideRiseEl.checked = state.hideRise;
    renderTierList();
  });
  tlSortEl.addEventListener("change", () => {
    state.tlSort = tlSortEl.value;
    renderTierList();
  });
}

async function init() {
  wireEvents();
  state.piuscoresData = loadPiuscoresStorage();
  try {
    const resp = await fetch("data/charts.json", { cache: "no-cache" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    state.charts = payload.charts || [];
    state.piuscoresChartMap.clear();
    state.charts.forEach((c, idx) => {
      if (c.piuscores_id) state.piuscoresChartMap.set(c.piuscores_id, idx);
    });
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
