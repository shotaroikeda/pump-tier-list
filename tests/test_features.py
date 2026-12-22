"""Tests for RISE catalog, personal play history, K-Means clustering, and exports."""

import json
from pathlib import Path

from pump_tier_list import cluster, db, export, rise, scraper

SCRATCH = Path("/Users/shotaroikeda/.gemini/antigravity/brain/6aab1408-4cf2-4f15-9813-69a22c75a449/scratch")


def test_rise_song_catalog():
    assert rise.is_rise_song("DROP FRONT!ER") is True
    assert rise.is_rise_song("King’s Tomb") is True
    assert rise.is_rise_song("Reincarnate in “A”") is True
    assert rise.is_rise_song("untitled") is True
    assert rise.is_rise_song("  eagle strike ") is True
    assert rise.is_rise_song("Rolling Christmas") is False
    assert rise.is_rise_song("1948") is False


def test_parse_grade_and_pass():
    assert scraper.parse_grade_and_pass("https://www.piugame.com/l_img/p2/grade/ss.png") == ("SS", True)
    assert scraper.parse_grade_and_pass("https://www.piugame.com/l_img/p2/grade/x_a_p.png") == ("A+", False)
    assert scraper.parse_grade_and_pass("https://www.piugame.com/l_img/p2/grade/sss_p.png") == ("SSS+", True)
    assert scraper.parse_grade_and_pass("") == (None, False)


def test_parse_real_my_best_score_and_recently_played():
    best_path = SCRATCH / "my_best_score.html"
    recent_path = SCRATCH / "my_recently_played.html"
    if not best_path.exists() or not recent_path.exists():
        return

    best_html = best_path.read_text(encoding="utf-8")
    assert scraper.parse_logged_in_player_id(best_html) == "INVOKER#1554"
    records, max_page = scraper.parse_my_best_score_page(best_html)
    assert max_page == 25
    assert len(records) == 12
    # First card: Dement ~After Legend~ D24 (missing grade img -> broken run)
    assert records[0]["song_title"] == "Dement ~After Legend~"
    assert records[0]["chart_type"] == "doubles"
    assert records[0]["level"] == 24
    assert records[0]["score"] == 938_103
    assert records[0]["is_pass"] is False
    assert records[0]["chart_pumbility"] == 0.0
    # Second card: Super Stylin' D21 SS MG (passing)
    assert records[1]["song_title"] == "Super Stylin'"
    assert records[1]["grade"] == "SS"
    assert records[1]["plate"] == "MG"
    assert records[1]["is_pass"] is True
    assert records[1]["chart_pumbility"] > 300

    recent_html = recent_path.read_text(encoding="utf-8")
    recent = scraper.parse_recently_played_page(recent_html)
    # 3 of the 50 plays are UCS charts (u_text.png), which are properly skipped
    assert len(recent) == 47
    assert recent[0]["song_title"] == "Dement ~After Legend~"
    assert recent[0]["is_pass"] is False
    assert recent[0]["score"] is None
    assert recent[0]["perfect"] == 1104
    assert recent[1]["song_title"] == "Super Stylin'"
    assert recent[1]["is_pass"] is True
    assert recent[1]["grade"] == "S+"
    assert recent[1]["plate"] == "TG"


def test_cluster_and_full_export(tmp_path: Path):
    db_path = tmp_path / "full.sqlite"
    out_dir = tmp_path / "out"
    conn = db.connect(db_path)
    try:
        db.set_my_profile(conn, "ME_ID#0001")
        charts = [
            {
                "chart_no": f"c{i}",
                "song_title": "DROP FRONT!ER" if i == 0 else f"Song {i}",
                "chart_type": "doubles" if i % 2 == 0 else "singles",
                "level": 20 + (i % 5),
                "title_card_url": f"https://www.piugame.com/data/song_img2/img{i}.png",
                "scores": [],
            }
            for i in range(18)
        ]

        players = [
            {
                "player_id": f"P{p}#100{p}",
                "player_name": f"P{p}",
                "player_tag": f"#100{p}",
                "leaderboard_rank": p + 1,
                "leaderboard_pumbility": 17000.0 + p * 100.0,
            }
            for p in range(12)
        ]
        players.append(
            {
                "player_id": "ME_ID#0001",
                "player_name": "ME_ID",
                "player_tag": "#0001",
                "leaderboard_rank": 99,
                "leaderboard_pumbility": 17500.0,
            }
        )
        db.upsert_players(conn, players)

        for ci, ch in enumerate(charts):
            ch["scores"] = [
                {
                    "player_id": f"P{p}#100{p}",
                    "player_name": f"P{p}",
                    "player_tag": f"#100{p}",
                    "rank": p + 1,
                    "score": 970_000 + p * 500,
                    "grade": "S",
                    "chart_pumbility": 340.0 + ci + (p * 0.5),
                    "played_at": "2026-12-01 12:00:00 (GMT+9)",
                }
                for p in range(12)
            ]
            db.upsert_chart_with_scores(conn, ch)

        best_records = [
            {
                "song_title": ch["song_title"],
                "chart_type": ch["chart_type"],
                "level": ch["level"],
                "score": 975_000,
                "grade": "S+",
                "plate": "MG",
                "is_pass": True,
                "chart_pumbility": 342.0 + ci,
                "played_at": f"2026-11-{ci + 1:02d} 18:00:00 (GMT+9)",
                "title_card_url": ch["title_card_url"],
            }
            for ci, ch in enumerate(charts[:16])
        ]
        db.upsert_my_best_scores(conn, best_records)

        cl = cluster.compute_similar_players(conn, top_n=10, min_charts=10, n_clusters=3)
        assert cl["my_player_id"] == "ME_ID#0001"
        assert cl["my_pumbility"] == 17500.0
        assert len(cl["similar"]) == 10
        assert len(cl["candidates"]) >= 10
        assert all(p["player_id"] != "ME_ID#0001" for p in cl["similar"])
        assert all(0.0 <= p["similarity"] <= 100.0 for p in cl["similar"])
    finally:
        conn.close()

    export.export_static(db_path=db_path, out_dir=out_dir)

    charts_json = json.loads((out_dir / "charts.json").read_text(encoding="utf-8"))
    rise_flags = {c["song_title"]: c["is_rise"] for c in charts_json["charts"]}
    assert rise_flags["DROP FRONT!ER"] is True
    assert rise_flags["Song 1"] is False

    progress_json = json.loads((out_dir / "progress.json").read_text(encoding="utf-8"))
    all_tl = progress_json["timelines"]["all"]
    assert len(all_tl) == 16
    assert all(all_tl[i]["total"] < all_tl[i + 1]["total"] for i in range(len(all_tl) - 1))

    players_json = json.loads((out_dir / "players.json").read_text(encoding="utf-8"))
    assert len(players_json["cluster"]["similar"]) == 10
    assert "P0#1000" in players_json["top50"]
