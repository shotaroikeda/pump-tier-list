"""Export SQLite leaderboard data to static JSON files + WebP thumbnails."""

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

from pump_tier_list import cluster, db, rise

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


def _build_progress_payload(conn) -> dict:
    best_rows = conn.execute(
        """
        SELECT chart_key, song_title, chart_type, level, score, grade, plate,
               is_pass, chart_pumbility, played_at
        FROM my_best_scores
        WHERE played_at IS NOT NULL AND is_pass = 1
        ORDER BY played_at ASC
        """
    ).fetchall()

    timelines: dict[str, list[dict]] = {"all": [], "singles": [], "doubles": []}
    for mode in ("all", "singles", "doubles"):
        running_best: dict[tuple[str, str, int], float] = {}
        prev_total = 0.0
        for row in best_rows:
            if mode != "all" and row["chart_type"] != mode:
                continue
            key = (row["chart_key"], row["chart_type"], int(row["level"]))
            val = float(row["chart_pumbility"])
            if val <= running_best.get(key, -1.0):
                continue
            running_best[key] = val
            top50 = sorted(running_best.values(), reverse=True)[:50]
            total = round(sum(top50), 2)
            if total > prev_total:
                prev_total = total
                timelines[mode].append(
                    {
                        "date": row["played_at"],
                        "total": total,
                        "count": len(top50),
                        "song_title": row["song_title"],
                        "chart_type": row["chart_type"],
                        "level": int(row["level"]),
                        "score": int(row["score"]),
                        "grade": row["grade"],
                        "plate": row["plate"],
                        "chart_pumbility": round(val, 2),
                    }
                )

    history_rows = conn.execute(
        """
        SELECT played_at, song_title, chart_type, level, score, grade, plate,
               is_pass, chart_pumbility, perfect, great, good, bad, miss, source
        FROM my_play_history
        ORDER BY played_at DESC
        """
    ).fetchall()

    recent_plays = [
        {
            "played_at": r["played_at"],
            "song_title": r["song_title"],
            "chart_type": r["chart_type"],
            "level": int(r["level"]),
            "score": int(r["score"]) if r["score"] is not None else None,
            "grade": r["grade"],
            "plate": r["plate"],
            "is_pass": bool(r["is_pass"]),
            "chart_pumbility": round(float(r["chart_pumbility"]), 2),
            "perfect": r["perfect"],
            "great": r["great"],
            "good": r["good"],
            "bad": r["bad"],
            "miss": r["miss"],
            "source": r["source"],
        }
        for r in history_rows
    ]

    total_best = conn.execute("SELECT COUNT(*) FROM my_best_scores").fetchone()[0]
    passed_count = sum(1 for r in history_rows if r["is_pass"])
    dates = [r["played_at"] for r in history_rows if r["played_at"]]

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "summary": {
            "total_plays": len(recent_plays),
            "total_best_scores": total_best,
            "passed_plays": passed_count,
            "first_date": min(dates) if dates else None,
            "last_date": max(dates) if dates else None,
        },
        "timelines": timelines,
        "recent_plays": recent_plays,
    }


def _build_players_payload(
    conn,
    chart_nos: list[str],
    my_summary: dict[str, dict],
) -> dict:
    chart_idx_map = {cno: i for i, cno in enumerate(chart_nos)}
    cluster_data = cluster.compute_similar_players(conn, chart_nos=chart_nos, top_n=10)

    # Build ME's scores & top-50 pools
    my_scores: dict[int, list] = {}
    for row in conn.execute(
        """
        SELECT chart_no, score, grade, plate, chart_pumbility
        FROM my_best_scores
        WHERE is_pass = 1 AND chart_no IS NOT NULL
        """
    ).fetchall():
        idx = chart_idx_map.get(row["chart_no"])
        if idx is None:
            continue
        pumb = round(float(row["chart_pumbility"]), 2)
        prev = my_scores.get(idx)
        if prev is None or pumb > prev[1]:
            my_scores[idx] = [int(row["score"]), pumb, row["grade"], row["plate"]]

    for row in conn.execute(
        """
        SELECT chart_no, grade, plate, pumbility
        FROM my_pumbility_entries
        WHERE chart_no IS NOT NULL
        """
    ).fetchall():
        idx = chart_idx_map.get(row["chart_no"])
        if idx is None:
            continue
        pumb = round(float(row["pumbility"]), 2)
        prev = my_scores.get(idx)
        if prev is None:
            my_scores[idx] = [None, pumb, row["grade"], row["plate"]]
        elif pumb > prev[1]:
            my_scores[idx] = [prev[0], pumb, row["grade"], row["plate"]]

    my_legacy_scores: dict[int, list] = {}
    for row in conn.execute(
        """
        SELECT chart_no, score, grade, plate, chart_pumbility, is_pass
        FROM my_legacy_scores
        WHERE chart_no IS NOT NULL AND score IS NOT NULL AND score > 0
        """
    ).fetchall():
        idx = chart_idx_map.get(row["chart_no"])
        if idx is None:
            continue
        pumb = round(float(row["chart_pumbility"]), 2)
        prev = my_legacy_scores.get(idx)
        if prev is None or int(row["score"]) > prev[0]:
            my_legacy_scores[idx] = [
                int(row["score"]),
                pumb,
                row["grade"],
                row["plate"],
                bool(row["is_pass"]),
            ]

    my_top50: dict[str, list[list]] = {"all": [], "singles": [], "doubles": []}
    for mode in ("all", "singles", "doubles"):
        for row in conn.execute(
            """
            SELECT chart_no, pumbility, grade, plate
            FROM my_pumbility_entries
            WHERE mode = ? AND chart_no IS NOT NULL
            ORDER BY rank ASC
            """,
            (mode,),
        ).fetchall():
            idx = chart_idx_map.get(row["chart_no"])
            if idx is not None:
                my_top50[mode].append(
                    [idx, round(float(row["pumbility"]), 2), row["grade"], row["plate"]]
                )

    # Compact players index + top50 scraped scores per player
    top50_map: dict[str, list[list]] = {}
    raw_by_player: dict[str, list[tuple[int, int, float, str]]] = defaultdict(list)
    for row in conn.execute(
        """
        SELECT player_id, chart_no, score, chart_pumbility, grade
        FROM scores
        """
    ).fetchall():
        idx = chart_idx_map.get(row["chart_no"])
        if idx is None:
            continue
        raw_by_player[row["player_id"]].append(
            (idx, int(row["score"]), round(float(row["chart_pumbility"]), 2), row["grade"])
        )

    for pid, slist in raw_by_player.items():
        slist.sort(key=lambda item: (-item[2], -item[1]))
        top50_map[pid] = [list(item) for item in slist[:50]]

    players_list = []
    for row in conn.execute(
        """
        SELECT player_id, leaderboard_rank, leaderboard_pumbility
        FROM players
        ORDER BY
            CASE WHEN leaderboard_rank IS NULL THEN 1 ELSE 0 END,
            leaderboard_rank ASC,
            player_id ASC
        """
    ).fetchall():
        pid = row["player_id"]
        if pid not in top50_map:
            continue
        players_list.append(
            [
                pid,
                row["leaderboard_rank"],
                round(float(row["leaderboard_pumbility"]), 2)
                if row["leaderboard_pumbility"] is not None
                else None,
            ]
        )

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "chart_nos": chart_nos,
        "me": {
            "player_id": cluster_data.get("my_player_id"),
            "total_all": my_summary.get("all", {}).get("total"),
            "total_singles": my_summary.get("singles", {}).get("total"),
            "total_doubles": my_summary.get("doubles", {}).get("total"),
            "top50": my_top50,
            "scores": {str(k): v for k, v in my_scores.items()},
            "legacy_scores": {str(k): v for k, v in my_legacy_scores.items()},
        },
        "cluster": cluster_data,
        "players": players_list,
        "top50": top50_map,
    }


def export_static(db_path: Path = db.DEFAULT_DB_PATH, out_dir: Path = Path("web/data")) -> dict:
    """Export charts, progress history, and player comparison JSON + WebP thumbnails."""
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
                c.piuscores_id,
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

        # Fallback PB for passing charts outside Top-50 pools (does NOT add to in_my_pools)
        for brow in conn.execute(
            """
            SELECT chart_no, grade, plate, chart_pumbility
            FROM my_best_scores
            WHERE is_pass = 1 AND chart_no IS NOT NULL
            """
        ).fetchall():
            cno = brow["chart_no"]
            if cno not in my_by_chart:
                my_by_chart[cno] = {
                    "mode": "best",
                    "pumbility": round(float(brow["chart_pumbility"]), 2),
                    "grade": brow["grade"],
                    "plate": brow["plate"],
                }

        charts: list[dict] = []
        chart_nos: list[str] = []
        active_cards: set[str] = set()
        for row in rows:
            card_path = _write_card_image(
                cards_dir, row["title_card_mime"], row["title_card_base64"]
            )
            if card_path:
                active_cards.add(Path(card_path).name)
            cno = row["chart_no"]
            chart_nos.append(cno)
            my_entry = my_by_chart.get(cno)
            in_my_pools = sorted(pools_by_chart.get(cno, set()))
            cp_vals = chart_pumb_vals[cno]
            if cp_vals:
                med_cp = statistics.median(cp_vals)
                mad_cp = round(statistics.median(abs(v - med_cp) for v in cp_vals) * 1.4826, 2)
                std_cp = round(statistics.stdev(cp_vals), 2) if len(cp_vals) > 1 else 0.0
                med_cp_rounded = round(med_cp, 2)
            else:
                med_cp_rounded = None
                mad_cp = None
                std_cp = None
            charts.append(
                {
                    "chart_no": cno,
                    "song_title": row["song_title"],
                    "chart_type": row["chart_type"],
                    "level": row["level"],
                    "piuscores_id": row["piuscores_id"],
                    "is_rise": rise.is_rise_song(row["song_title"]),
                    "card": card_path,
                    "card_key": db.image_filename(row["title_card_url"]) or None,
                    "score_count": row["score_count"],
                    "matched_player_count": row["matched_player_count"],
                    "avg_chart_pumbility": (
                        round(row["avg_chart_pumbility"], 2)
                        if row["avg_chart_pumbility"] is not None
                        else None
                    ),
                    "median_chart_pumbility": med_cp_rounded,
                    "mad_chart_pumbility": mad_cp,
                    "std_chart_pumbility": std_cp,
                    "avg_player_pumbility": (
                        round(row["avg_player_pumbility"], 2)
                        if row["avg_player_pumbility"] is not None
                        else None
                    ),
                    "median_player_pumbility": (
                        round(statistics.median(player_pumb_vals[cno]), 2)
                        if player_pumb_vals[cno]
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

        progress_payload = _build_progress_payload(conn)
        (out_dir / "progress.json").write_text(
            json.dumps(progress_payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

        players_payload = _build_players_payload(conn, chart_nos=chart_nos, my_summary=my_summary)
        (out_dir / "players.json").write_text(
            json.dumps(players_payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

        return payload
    finally:
        conn.close()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Export SQLite data to static web/data/*.json.")
    parser.add_argument("--db", type=Path, default=db.DEFAULT_DB_PATH, help="SQLite database path")
    parser.add_argument("--out", type=Path, default=Path("web/data"), help="Output directory")
    return parser


def main(argv: Optional[list[str]] = None) -> None:
    args = build_parser().parse_args(argv)
    payload = export_static(db_path=args.db, out_dir=args.out)
    sizes = []
    for name in ("charts.json", "progress.json", "players.json"):
        p = args.out / name
        if p.exists():
            sizes.append(f"{name}={p.stat().st_size / 1024:.0f}KB")
    print(
        f"Exported {payload['total_charts']} charts, "
        f"{payload['total_players']} players, "
        f"{payload['total_scores']} scores ({', '.join(sizes)})"
    )


if __name__ == "__main__":
    main()
