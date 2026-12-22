# Pump It Up Phoenix 2 Tier List

Simple scraper, SQLite dataset, and static webpage for sorting Pump It Up Phoenix 2 Lv.20+ Singles & Doubles charts (Co-op ignored) level-agnostically by average Pumbility.

Uses the **Phoenix 2** Pumbility formula from `https://piuscores.arroweclip.se/PumbilityCalculator/phoenix-2`.

## Setup

```bash
uv sync
cp .env.example .env
# Edit .env with your AM.PASS email & password (or PIU_COOKIE fallback)
```

## Run

Smoke test with 5 charts:

```bash
uv run piu-scrape --limit-charts 5
```

Full scrape (resumable; skips already completed charts):

```bash
uv run piu-scrape
```

Scrape your personal Top-50 Pumbility + full play history (`my_best_score.php` & `recently_played.php`):

```bash
uv run piu-scrape --only-my-scores
```

Export SQLite data (`data/piu.sqlite`) to static JSON (`charts.json`, `progress.json`, `players.json`) + deduplicated WebP thumbnails (`web/data/`):

```bash
uv run piu-export
```

Serve the static site locally:

```bash
python3 -m http.server --directory web 8000
```

Then open `http://localhost:8000`.
- **Charts tab:** Toggle **All S** / **All D** or individual Singles/Doubles level pills (**Shift+click** for range) to show Singles, Doubles, or combined charts, plus **Hide Top 50** and **Hide RISE** toggles. Click column headers to sort (default: **Med. Chart Pumbility**).
- **Progress tab:** Cumulative Top-50 Pumbility over time + recent plays with judgment breakdown.
- **Compare tab:** **"You are most like `<player>`"** top 10 similar players + searchable Player A vs Player B comparison dashboard with a **Show** filter (`All`, `Both have scores`, `Only B`, `Only A`).
- Mode, pills, filters, active tab, comparison players, and sort state sync to URL query params (e.g. `?mode=doubles&d=23,24,25&sort=median_chart_pumbility` or `?tab=compare&p1=ME&p2=...`) so views are directly shareable.
- **PIU Scores sync:** Invoker's scores load statically by default. Click **PIU Scores** in the header and paste your personal API token from `piuscores.arroweclip.se/Account` to pull your Phoenix 2 (and optional Phoenix 1) scores, profile, progress timeline, and similarity matches directly in the browser (stored locally in `localStorage`).

## GitHub Pages

1. In GitHub repo **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**.
2. Refresh data locally and push `web/data/` (exported cards are resized to `160×90` WebP thumbnails, keeping the static site small):

```bash
uv run piu-scrape --only-my-scores && uv run piu-export
git add web/data
git commit -m "Update leaderboard data"
git push
```

The workflow in `.github/workflows/pages.yml` automatically deploys `web/` to `https://shotaroikeda.github.io/pump-tier-list/`.

## Tests

```bash
uv run pytest -v
```
