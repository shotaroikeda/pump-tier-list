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
  charts: [],
  availableLevels: { singles: [], doubles: [] },
  serverMySummary: {},
  localImport: null, // { summary: {all,singles,doubles}, entriesByKey: { [key]: {pumbility,grade,plate,pools} } }
  mode: "all",
  levels: { singles: new Set(), doubles: new Set() },
  lastLevel: { singles: null, doubles: null },
  search: "",
  hideTop50: false,
  defaultSortBy: "avg_chart_pumbility",
  sortBy: "avg_chart_pumbility",
  sortDir: "desc",
};

const metaEl = document.getElementById("meta");
const myStatsEl = document.getElementById("my-stats");
const importInputEl = document.getElementById("import-html");
const resetImportEl = document.getElementById("reset-import");
const emptyStateEl = document.getElementById("empty-state");
const emptyMsgEl = document.getElementById("empty-message");
const tableWrapEl = document.getElementById("table-wrap");
const rowsEl = document.getElementById("chart-rows");
const levelPillsEl = document.getElementById("level-pills");
const searchEl = document.getElementById("search");
const hideTop50El = document.getElementById("hide-top50");
const sortByEl = document.getElementById("sort-by");
const sortDirEl = document.getElementById("sort-dir");

const fmtInt = (val) => (val == null ? "—" : val.toLocaleString("en-US"));
const fmtNum = (val) =>
  val == null ? "—" : val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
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
      render();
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
        render();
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
  for (const th of document.querySelectorAll("th.sortable")) {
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

  const mode = params.get("mode");
  if (mode && VALID_MODES.has(mode)) {
    state.mode = mode;
    for (const btn of document.querySelectorAll(".tab")) {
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

  const hideTop50 = params.get("hideTop50");
  if (hideTop50 === "1" || hideTop50 === "true") {
    state.hideTop50 = true;
    hideTop50El.checked = true;
  }
}

function syncUrlParams() {
  if (!state.initialized) return;
  const params = new URLSearchParams();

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

  const qs = params.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  history.replaceState(null, "", nextUrl);
}

function render() {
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
    if (query && !c.song_title.toLowerCase().includes(query)) continue;

    const myInfo = getMyChartInfo(c);
    const inActivePool = myInfo.pools.includes(state.mode);
    if (state.hideTop50 && inActivePool) continue;

    rows.push({
      chart: c,
      myInfo,
      inActivePool,
    });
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
      const prefix = c.chart_type === "singles" ? "S" : "D";
      const badgeClass = c.chart_type === "singles" ? "badge-singles" : "badge-doubles";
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
              <span class="song-title">${escapeHtml(c.song_title)}</span>
            </div>
          </td>
          <td class="col-lvl"><span class="badge ${badgeClass}">${prefix}${c.level}</span></td>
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
    if (!raw) return null;
    return JSON.parse(raw);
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

    // Clear previous entries belonging to this mode before inserting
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
    render();
  } else {
    alert("Could not find any pumbility.php entries in the selected HTML file(s).");
  }
  importInputEl.value = "";
}

function wireEvents() {
  for (const btn of document.querySelectorAll(".tab")) {
    btn.addEventListener("click", () => {
      state.mode = btn.dataset.mode;
      for (const b of document.querySelectorAll(".tab")) {
        b.classList.toggle("active", b === btn);
      }
      render();
    });
  }

  searchEl.addEventListener("input", () => {
    state.search = searchEl.value;
    render();
  });

  hideTop50El.addEventListener("change", () => {
    state.hideTop50 = hideTop50El.checked;
    render();
  });

  sortByEl.addEventListener("change", () => {
    state.sortBy = sortByEl.value;
    state.sortDir = state.sortBy === "song_title" ? "asc" : "desc";
    render();
  });

  sortDirEl.addEventListener("click", () => {
    state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
    render();
  });

  for (const th of document.querySelectorAll("th.sortable")) {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (state.sortBy === key) {
        state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
      } else {
        state.sortBy = key;
        state.sortDir = key === "song_title" ? "asc" : "desc";
      }
      render();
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
    render();
  });
}

async function init() {
  wireEvents();
  state.localImport = loadLocalImport();
  try {
    const resp = await fetch("data/charts.json");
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
    render();
  } catch {
    metaEl.textContent = "Dataset not loaded";
    emptyStateEl.hidden = false;
    emptyMsgEl.textContent = "data/charts.json not found yet. Run the scraper and exporter first:";
  }
}

init();
