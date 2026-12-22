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

Scrape only your personal Top-50 Pumbility (All / Singles / Doubles — 3 requests):

```bash
uv run piu-scrape --only-my-scores
```

Export SQLite data (`data/piu.sqlite`) to static JSON + deduplicated title cards (`web/data/`):

```bash
uv run piu-export
```

Serve the static site locally:

```bash
python3 -m http.server --directory web 8000
```

Then open `http://localhost:8000`.
- Click level pills to multi-select (or **Shift+click** for a range, e.g. `Lv.23` → Shift+click `Lv.25`).
- Toggle **Hide Top 50** to find charts outside your current Top 50.
- Mode, Singles/Doubles level pills, search, and sort state sync to URL query params (e.g. `?mode=doubles&d=23,24,25&sort=median_chart_pumbility`) so views are directly shareable.
- Other players can save their `my_page/pumbility.php` HTML (`All`, `?t=s`, `?t=d`) and load it with **Import HTML** in the header (direct browser requests are blocked by `piugame.com` CORS).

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
