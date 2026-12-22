"""Export SQLite leaderboard data to static JSON + compressed thumbnail images."""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import statistics
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from PIL import Image, UnidentifiedImageError

from pump_tier_list import db

MIME_EXT_MAP: dict[str, str] = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
}

THUMB_SIZE = (160, 90)
THUMB_QUALITY = 80


def _write_card_image(cards_dir: Path, mime: Optional[str], b64: Optional[str]) -> Optional[str]:
    if not b64:
        return None
    digest = hashlib.md5(b64.encode("ascii")).hexdigest()
    webp_name = f"{digest}.webp"
    webp_path = cards_dir / webp_name
    if webp_path.exists():
        return f"data/cards/{webp_name}"

    raw = base64.b64decode(b64)
    cards_dir.mkdir(parents=True, exist_ok=True)
    try:
        with Image.open(io.BytesIO(raw)) as img:
            if img.mode in ("RGBA", "LA", "P"):
                img = img.convert("RGBA")
            elif img.mode != "RGB":
                img = img.convert("RGB")
            img.thumbnail(THUMB_SIZE, Image.Resampling.LANCZOS)
            img.save(webp_path, format="WEBP", quality=THUMB_QUALITY, method=4)
        return f"data/cards/{webp_name}"
    except (UnidentifiedImageError, OSError):
        ext = MIME_EXT_MAP.get((mime or "image/png").lower(), "png")
        fallback_name = f"{digest}.{ext}"
        fallback_path = cards_dir / fallback_name
        if not fallback_path.exists():
            fallback_path.write_bytes(raw)
        return f"data/cards/{fallback_name}"


def export_static(db_path: Path = db.DEFAULT_DB_PATH, out_dir: Path = Path("web/data")) -> dict:
    """Export charts sorted level-agnostically by average Pumbility."""
    out_dir = Path(out_dir)
    cards_dir = out_dir / "cards"
    out_dir.mkdir(parents=True, exist_ok=True)

    conn = db.connect(db_path)
    try:
        rows = conn.execute(
            """
            SELECT
                c.chart_no,
                c.song_title,
                c.chart_type,
                c.level,
                c.title_card_url,
                c.title_card_mime,
                c.title_card_base64,
                COUNT(s.player_id) AS score_count,
                AVG(s.chart_pumbility) AS avg_chart_pumbility,
                AVG(p.leaderboard_pumbility) AS avg_player_pumbility,
                COUNT(p.leaderboard_pumbility) AS matched_player_count,
                AVG(s.score) AS avg_score,
                MIN(s.score) AS min_score,
                MAX(s.score) AS max_score
            FROM charts c
            LEFT JOIN scores s ON s.chart_no = c.chart_no
            LEFT JOIN players p ON p.player_id = s.player_id
            WHERE c.level >= 20 AND c.chart_type IN ('singles', 'doubles')
            GROUP BY c.chart_no
            ORDER BY
                CASE WHEN AVG(s.chart_pumbility) IS NULL THEN 1 ELSE 0 END,
                AVG(s.chart_pumbility) DESC,
                c.level DESC,
                c.song_title ASC
            """
        ).fetchall()

        total_players = conn.execute("SELECT COUNT(*) FROM players").fetchone()[0]
        total_scores = conn.execute("SELECT COUNT(*) FROM scores").fetchone()[0]

        chart_pumb_vals: dict[str, list[float]] = defaultdict(list)
        player_pumb_vals: dict[str, list[float]] = defaultdict(list)
        for vrow in conn.execute(
            """
            SELECT s.chart_no, s.chart_pumbility, p.leaderboard_pumbility
            FROM scores s
            LEFT JOIN players p ON p.player_id = s.player_id
            """
        ).fetchall():
            cno = vrow["chart_no"]
            if vrow["chart_pumbility"] is not None:
                chart_pumb_vals[cno].append(vrow["chart_pumbility"])
            if vrow["leaderboard_pumbility"] is not None:
                player_pumb_vals[cno].append(vrow["leaderboard_pumbility"])

        my_summary: dict[str, dict] = {}
        for srow in conn.execute(
            "SELECT mode, total_pumbility, rank_title, floor_pumbility, entry_count "
            "FROM my_pumbility_summary"
        ).fetchall():
            my_summary[srow["mode"]] = {
                "total": srow["total_pumbility"],
                "title": srow["rank_title"],
                "floor": srow["floor_pumbility"],
                "count": srow["entry_count"],
            }

        my_by_chart: dict[str, dict] = {}
        pools_by_chart: dict[str, set[str]] = {}
        for erow in conn.execute(
            "SELECT mode, chart_no, grade, plate, pumbility "
            "FROM my_pumbility_entries WHERE chart_no IS NOT NULL"
        ).fetchall():
            cno = erow["chart_no"]
            pools_by_chart.setdefault(cno, set()).add(erow["mode"])
            prev = my_by_chart.get(cno)
            if prev is None or (prev["mode"] == "all" and erow["mode"] in ("singles", "doubles")):
                my_by_chart[cno] = {
                    "mode": erow["mode"],
                    "pumbility": erow["pumbility"],
                    "grade": erow["grade"],
                    "plate": erow["plate"],
                }

        charts: list[dict] = []
        active_cards: set[str] = set()
        for row in rows:
            card_path = _write_card_image(
                cards_dir, row["title_card_mime"], row["title_card_base64"]
            )
            if card_path:
                active_cards.add(Path(card_path).name)
            my_entry = my_by_chart.get(row["chart_no"])
            in_my_pools = sorted(pools_by_chart.get(row["chart_no"], set()))
            charts.append(
                {
                    "chart_no": row["chart_no"],
                    "song_title": row["song_title"],
                    "chart_type": row["chart_type"],
                    "level": row["level"],
                    "card": card_path,
                    "card_key": db.image_filename(row["title_card_url"]) or None,
                    "score_count": row["score_count"],
                    "matched_player_count": row["matched_player_count"],
                    "avg_chart_pumbility": (
                        round(row["avg_chart_pumbility"], 2)
                        if row["avg_chart_pumbility"] is not None
                        else None
                    ),
                    "median_chart_pumbility": (
                        round(statistics.median(chart_pumb_vals[row["chart_no"]]), 2)
                        if chart_pumb_vals[row["chart_no"]]
                        else None
                    ),
                    "avg_player_pumbility": (
                        round(row["avg_player_pumbility"], 2)
                        if row["avg_player_pumbility"] is not None
                        else None
                    ),
                    "median_player_pumbility": (
                        round(statistics.median(player_pumb_vals[row["chart_no"]]), 2)
                        if player_pumb_vals[row["chart_no"]]
                        else None
                    ),
                    "avg_score": round(row["avg_score"]) if row["avg_score"] is not None else None,
                    "min_score": row["min_score"],
                    "max_score": row["max_score"],
                    "my_pumbility": my_entry["pumbility"] if my_entry else None,
                    "my_grade": my_entry["grade"] if my_entry else None,
                    "my_plate": my_entry["plate"] if my_entry else None,
                    "in_my_pools": in_my_pools,
                }
            )

        if cards_dir.exists():
            for existing in cards_dir.iterdir():
                if existing.is_file() and existing.name not in active_cards:
                    existing.unlink()

        payload = {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "total_charts": len(charts),
            "total_players": total_players,
            "total_scores": total_scores,
            "my_summary": my_summary,
            "charts": charts,
        }
        (out_dir / "charts.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        return payload
    finally:
        conn.close()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Export SQLite data to static web/data/charts.json.")
    parser.add_argument("--db", type=Path, default=db.DEFAULT_DB_PATH, help="SQLite database path")
    parser.add_argument("--out", type=Path, default=Path("web/data"), help="Output directory")
    return parser


def main(argv: Optional[list[str]] = None) -> None:
    args = build_parser().parse_args(argv)
    payload = export_static(db_path=args.db, out_dir=args.out)
    print(
        f"Exported {payload['total_charts']} charts, "
        f"{payload['total_players']} players, "
        f"{payload['total_scores']} scores to {args.out / 'charts.json'}"
    )


if __name__ == "__main__":
    main()
