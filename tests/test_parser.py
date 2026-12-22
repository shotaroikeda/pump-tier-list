"""Tests for HTML parsing, SQLite storage, and static export."""

import base64
import json
from pathlib import Path

from pump_tier_list import db, export, scraper

SAMPLE_OVER_RANKING_VIEW_HTML = """
<div class="overRangking_view_wrap">
  <div class="rangking_level_w">
    <div class="songImg_w">
      <div class="re img bgfix" style="background-image:url('https://www.piugame.com/data/song_img2/89f593a1785d3586bea230b42bc994d4.png?v=1')"></div>
    </div>
    <div class="songName_w"><p class="tt"> Hymn of Golden Glory - SHORT CUT -</p></div>
    <div class="level_w">
      <div class="stepBall_img_wrap">
        <div class="stepBall_in" style="background-image:url('https://www.piugame.com/l_img/p2/stepball/full/s_bg.png')">
          <div class="tw"><img src="https://www.piugame.com/l_img/p2/stepball/full/s_text.png" alt=""></div>
          <div class="numw">
            <div class="imG"><img src="https://www.piugame.com/l_img/p2/stepball/full/s_num_2.png" alt=""></div>
            <div class="imG"><img src="https://www.piugame.com/l_img/p2/stepball/full/s_num_0.png" alt=""></div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <div class="rangking_list_w">
    <ul class="list">
      <li>
        <div class="num"><div class="img_wrap"><img src="/l_img/goldmedal.png" /></div></div>
        <div class="name_w">
          <div class="profile_title en col7">SPECIALIST</div>
          <div class="profile_name en pl0">SKR</div>
          <div class="profile_name st1 en">#2789</div>
        </div>
        <div class="score"><i class="tt en">1,000,000</i></div>
        <div class="grade"><img src="https://www.piugame.com/l_img/p2/grade/sss_p.png" alt=""></div>
        <div class="date"><i class="tt">2026-10-27 09:34:30 (GMT+9)</i></div>
      </li>
      <li>
        <div class="num"><i class="tt">50</i></div>
        <div class="name_w">
          <div class="profile_title en col6">[S] EXPERT LV.1</div>
          <div class="profile_name en pl0">RANCHHODDAS</div>
          <div class="profile_name st1 en">#2260</div>
        </div>
        <div class="score"><i class="tt en">991,195</i></div>
        <div class="grade"><img src="https://www.piugame.com/l_img/p2/grade/sss.png" alt=""></div>
        <div class="date"><i class="tt">2026-10-25 17:14:50 (GMT+9)</i></div>
      </li>
    </ul>
  </div>
</div>
<ul><li><a href="https://am-pass.net">footer</a></li></ul>
"""

COOP_HTML = SAMPLE_OVER_RANKING_VIEW_HTML.replace("s_bg.png", "c_bg.png").replace("s_text.png", "c_text.png")
LOW_LEVEL_HTML = SAMPLE_OVER_RANKING_VIEW_HTML.replace("s_num_2.png", "s_num_1.png").replace("s_num_0.png", "s_num_9.png")

REAL_FIXTURE = Path(
    "/Users/shotaroikeda/.gemini/antigravity/brain/6aab1408-4cf2-4f15-9813-69a22c75a449/scratch/over_ranking_view.html"
)


def test_parse_over_ranking_view_minimal():
    parsed = scraper.parse_over_ranking_view(SAMPLE_OVER_RANKING_VIEW_HTML, chart_no="abc")
    assert parsed is not None
    assert parsed["chart_no"] == "abc"
    assert parsed["song_title"] == "Hymn of Golden Glory - SHORT CUT -"
    assert parsed["chart_type"] == "singles"
    assert parsed["level"] == 20
    assert parsed["title_card_url"].endswith("89f593a1785d3586bea230b42bc994d4.png?v=1")
    assert len(parsed["scores"]) == 2

    first = parsed["scores"][0]
    assert first["player_id"] == "SKR#2789"
    assert first["rank"] == 1
    assert first["score"] == 1_000_000
    assert first["grade"] == "SSS+"
    assert first["chart_pumbility"] == 357.20

    second = parsed["scores"][1]
    assert second["player_id"] == "RANCHHODDAS#2260"
    assert second["rank"] == 50
    assert second["score"] == 991_195
    assert second["grade"] == "SSS"
    assert second["chart_pumbility"] == 350.15


def test_skips_coop_and_below_level_20():
    assert scraper.parse_over_ranking_view(COOP_HTML, chart_no="coop") is None
    assert scraper.parse_over_ranking_view(LOW_LEVEL_HTML, chart_no="low") is None


def test_parse_grade_from_img_src():
    assert scraper.parse_grade_from_img_src("https://www.piugame.com/l_img/p2/grade/sss_p.png") == "SSS+"
    assert scraper.parse_grade_from_img_src("https://www.piugame.com/l_img/p2/grade/aa_p.png") == "AA+"
    assert scraper.parse_grade_from_img_src("https://www.piugame.com/l_img/p2/grade/a.png") == "A"
    assert scraper.parse_grade_from_img_src("https://www.piugame.com/l_img/p2/grade/f.png") == "F"


def test_is_unauthenticated_html():
    translated = '<script>let language = {"k": "Please try again after logging in."};</script>'
    assert scraper._is_unauthenticated_html(translated) is False
    alert_html = '<script>alert("Please try again after logging in.");</script>'
    assert scraper._is_unauthenticated_html(alert_html) is True
    redirect_html = '<script>document.location.replace("/login.php?login_url=/");</script>'
    assert scraper._is_unauthenticated_html(redirect_html) is True
    assert scraper._is_unauthenticated_html('<div id="validation_check"></div>') is True


def test_parse_over_ranking_page():
    html = """
    <div class="list">
      <a href="/leaderboard/over_ranking_view.php?no=TOKEN1">
        <div class="stepBall_img_wrap">
          <div class="stepBall_in" style="background-image:url('/l_img/p2/stepball/full/d_bg.png')">
            <div class="numw"><img src="d_num_2.png"><img src="d_num_4.png"></div>
          </div>
        </div>
      </a>
      <a href="/leaderboard/over_ranking_view.php?no=COOP1">
        <div class="stepBall_img_wrap">
          <div class="stepBall_in" style="background-image:url('/l_img/p2/stepball/full/c_bg.png')">
            <div class="tw"><img src="/l_img/p2/stepball/full/c_text.png"></div>
          </div>
        </div>
      </a>
      <a href="/leaderboard/over_ranking_view.php?no=LOW1">
        <div class="stepBall_img_wrap">
          <div class="stepBall_in" style="background-image:url('/l_img/p2/stepball/full/s_bg.png')">
            <div class="numw"><img src="s_num_1.png"><img src="s_num_9.png"></div>
          </div>
        </div>
      </a>
      <a href="/leaderboard/over_ranking_view.php?no=TOKEN2">next</a>
    </div>
    <div class="board_paging">
      <button type="button" onclick="location.href='?&&amp;page=1'" class="on">1</button>
      <button type="button" onclick="location.href='?&&amp;page=131'" class="icon"></button>
    </div>
    """
    entries, max_page = scraper.parse_over_ranking_page(html)
    assert max_page == 131
    assert len(entries) == 2
    assert entries[0]["chart_no"] == "TOKEN1"
    assert entries[0]["chart_type"] == "doubles"
    assert entries[0]["level"] == 24
    assert entries[1]["chart_no"] == "TOKEN2"


def test_parse_pumbility_ranking_page():
    html = """
    <div class="rating_ranking_wrap bg pumblitiySt">
      <div class="rating_rangking_list_w">
        <div class="my_pumblitiy_wrap">
          <ul class="list pumbilitySt2">
            <li>
              <div class="num"><i class="tt">1564</i></div>
              <div class="profile_name en pl0">MYSELF</div>
              <div class="profile_name st1 en">#9999</div>
              <div class="score"><i class="tt en">18,000<span class="pumbility-point-sub">.50</span></i></div>
            </li>
          </ul>
        </div>
        <ul class="list pumbilitySt">
          <li>
            <div class="num"><span class="medal_wrap"><img src="/l_img/goldmedal.png" /></span></div>
            <div class="profile_title en col8">ABYSS ABSOLUTE</div>
            <div class="profile_name en pl0">FEFEMZ</div>
            <div class="profile_name st1 en">#1489</div>
            <div class="score"><i class="tt en">21,543<span class="pumbility-point-sub">.21</span></i></div>
          </li>
          <li>
            <div class="num"><i class="tt">7000</i></div>
            <div class="profile_title en col3">[LEGACY] EXPERT LV.4</div>
            <div class="profile_name en pl0">W2SUNG</div>
            <div class="profile_name st1 en">#8008</div>
            <div class="score"><i class="tt en">13,346<span class="pumbility-point-sub">.21</span></i></div>
          </li>
        </ul>
      </div>
    </div>
    """
    players, max_page = scraper.parse_pumbility_ranking_page(html, page=1)
    assert max_page is None
    assert len(players) == 2
    assert players[0]["player_id"] == "FEFEMZ#1489"
    assert players[0]["leaderboard_rank"] == 1
    assert players[0]["leaderboard_pumbility"] == 21543.21
    assert players[1]["player_id"] == "W2SUNG#8008"
    assert players[1]["leaderboard_rank"] == 7000
    assert players[1]["leaderboard_pumbility"] == 13346.21


def test_real_downloaded_over_ranking_view():
    if not REAL_FIXTURE.exists():
        return
    html = REAL_FIXTURE.read_text(encoding="utf-8")
    parsed = scraper.parse_over_ranking_view(html, chart_no="djBQSnVaaXJ5OE82SUkyK0x2UjR1QT09")
    assert parsed is not None
    assert parsed["song_title"] == "Hymn of Golden Glory - SHORT CUT -"
    assert parsed["chart_type"] == "singles"
    assert parsed["level"] == 20
    assert len(parsed["scores"]) == 300
    assert parsed["scores"][0]["player_id"] == "SKR#2789"
    assert parsed["scores"][0]["score"] == 1_000_000
    assert parsed["scores"][0]["grade"] == "SSS+"
    assert parsed["scores"][0]["chart_pumbility"] == 357.20
    assert parsed["scores"][49]["player_id"] == "RANCHHODDAS#2260"
    assert parsed["scores"][49]["score"] == 991_195
    assert parsed["scores"][49]["grade"] == "SSS"
    assert parsed["scores"][49]["chart_pumbility"] == 350.15


def test_db_and_export_end_to_end(tmp_path: Path):
    db_path = tmp_path / "test.sqlite"
    out_dir = tmp_path / "web_data"
    fake_png = b"\x89PNG\r\n\x1a\nfake"
    fake_b64 = base64.b64encode(fake_png).decode("ascii")

    conn = db.connect(db_path)
    try:
        db.upsert_players(
            conn,
            [
                {
                    "player_id": "SKR#2789",
                    "player_name": "SKR",
                    "player_tag": "#2789",
                    "leaderboard_rank": 1,
                    "leaderboard_pumbility": 21000.0,
                }
            ],
        )
        parsed = scraper.parse_over_ranking_view(SAMPLE_OVER_RANKING_VIEW_HTML, chart_no="c1")
        assert parsed is not None
        parsed["title_card_mime"] = "image/png"
        parsed["title_card_base64"] = fake_b64
        db.upsert_chart_with_scores(conn, parsed)

        rows = conn.execute("SELECT * FROM v_full_scores ORDER BY rank ASC").fetchall()
        assert len(rows) == 2
        assert rows[0]["leaderboard_pumbility"] == 21000.0
        assert rows[0]["title_card_base64"] == fake_b64
        assert rows[1]["leaderboard_pumbility"] is None
    finally:
        conn.close()

    payload = export.export_static(db_path=db_path, out_dir=out_dir)
    assert payload["total_charts"] == 1
    assert payload["total_players"] == 2
    assert payload["total_scores"] == 2

    exported_json = json.loads((out_dir / "charts.json").read_text(encoding="utf-8"))
    chart = exported_json["charts"][0]
    assert chart["avg_chart_pumbility"] == 353.67
    assert chart["median_chart_pumbility"] == 353.67
    assert chart["avg_player_pumbility"] == 21000.0
    assert chart["median_player_pumbility"] == 21000.0
    assert chart["matched_player_count"] == 1
    assert chart["min_score"] == 991_195
    assert chart["max_score"] == 1_000_000
    assert chart["card"] is not None
    card_file = out_dir / chart["card"].removeprefix("data/")
    assert card_file.exists()
    assert card_file.read_bytes() == fake_png
    assert chart["card_key"] == "89f593a1785d3586bea230b42bc994d4.png"
    assert chart["my_pumbility"] is None
    assert chart["in_my_pools"] == []
    assert exported_json["my_summary"] == {}


SAMPLE_MY_PUMBILITY_HTML = """
<div class="pumbility_total_wrap">
  <div class="info-wrap">
    <div class="title">[D] ADVANCED Lv.9</div>
    <div class="score">17,551<span class="pumbility-point-sub">.97</span></div>
  </div>
</div>
<div class="rating_rangking_list_w top_songSt pumblitiySt mgT1">
  <ul class="list2">
    <li>
      <div class="top-wrap" style="background-image:url('https://www.piugame.com/data/song_img2/89f593a1785d3586bea230b42bc994d4.png?v=2')">
        <div class="stepBall_img_wrap">
          <div class="stepBall_in" style="background-image:url('https://www.piugame.com/l_img/p2/stepball/full/s_bg.png')">
            <div class="numw">
              <img src="https://www.piugame.com/l_img/p2/stepball/full/s_num_2.png">
              <img src="https://www.piugame.com/l_img/p2/stepball/full/s_num_0.png">
            </div>
          </div>
        </div>
      </div>
      <div class="mid-wrap">Hymn of Golden Glory - SHORT CUT -</div>
      <div class="bottom-wrap">
        <div class="in grade"><img src="https://www.piugame.com/l_img/p2/grade/s_p.png"></div>
        <div class="in plate"><img src="https://www.piugame.com/l_img/p2/plate/s_mg.png"></div>
        <div class="in score"><div>359<span class="pumbility-point-sub">.17</span></div></div>
      </div>
    </li>
  </ul>
</div>
"""

REAL_MY_PUMBILITY_D = Path(
    "/Users/shotaroikeda/.gemini/antigravity/brain/6aab1408-4cf2-4f15-9813-69a22c75a449/scratch/my_pumbility_d.html"
)


def test_parse_plate_from_img_src():
    assert scraper.parse_plate_from_img_src("https://www.piugame.com/l_img/p2/plate/s_mg.png") == "MG"
    assert scraper.parse_plate_from_img_src("https://www.piugame.com/l_img/p2/plate/s_pg.png") == "PG"
    assert scraper.parse_plate_from_img_src("https://www.piugame.com/l_img/p2/plate/unknown.png") is None


def test_parse_my_pumbility_and_export(tmp_path: Path):
    summary, entries = scraper.parse_my_pumbility_page(SAMPLE_MY_PUMBILITY_HTML, mode="singles")
    assert summary["total_pumbility"] == 17551.97
    assert summary["rank_title"] == "[D] ADVANCED Lv.9"
    assert summary["floor_pumbility"] == 359.17
    assert len(entries) == 1
    assert entries[0]["grade"] == "S+"
    assert entries[0]["plate"] == "MG"
    assert entries[0]["pumbility"] == 359.17

    db_path = tmp_path / "my.sqlite"
    out_dir = tmp_path / "out"
    conn = db.connect(db_path)
    try:
        parsed = scraper.parse_over_ranking_view(SAMPLE_OVER_RANKING_VIEW_HTML, chart_no="c1")
        assert parsed is not None
        db.upsert_chart_with_scores(conn, parsed)
        saved = db.replace_my_pumbility(conn, "singles", summary, entries)
        assert saved == 1
    finally:
        conn.close()

    payload = export.export_static(db_path=db_path, out_dir=out_dir)
    assert payload["my_summary"]["singles"]["total"] == 17551.97
    chart = payload["charts"][0]
    assert chart["my_pumbility"] == 359.17
    assert chart["my_grade"] == "S+"
    assert chart["my_plate"] == "MG"
    assert chart["in_my_pools"] == ["singles"]


def test_real_downloaded_my_pumbility_d():
    if not REAL_MY_PUMBILITY_D.exists():
        return
    html = REAL_MY_PUMBILITY_D.read_text(encoding="utf-8")
    summary, entries = scraper.parse_my_pumbility_page(html, mode="doubles")
    assert summary["total_pumbility"] == 17551.97
    assert summary["rank_title"] == "[D] ADVANCED Lv.9"
    assert len(entries) == 50
    assert entries[0]["song_label"] == "Imaginarized City - Reku Mochizuki"
    assert entries[0]["chart_type"] == "doubles"
    assert entries[0]["level"] == 23
    assert entries[0]["grade"] == "S+"
    assert entries[0]["plate"] == "MG"
    assert entries[0]["pumbility"] == 359.17


def test_export_resizes_to_webp_and_prunes_stale_cards(tmp_path: Path):
    import io
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (320, 180), color=(40, 120, 200)).save(buf, format="PNG")
    real_png_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    db_path = tmp_path / "thumb.sqlite"
    out_dir = tmp_path / "out"
    stale_card = out_dir / "cards" / "stale.png"
    stale_card.parent.mkdir(parents=True, exist_ok=True)
    stale_card.write_bytes(b"old")

    conn = db.connect(db_path)
    try:
        parsed = scraper.parse_over_ranking_view(SAMPLE_OVER_RANKING_VIEW_HTML, chart_no="c1")
        assert parsed is not None
        parsed["title_card_mime"] = "image/png"
        parsed["title_card_base64"] = real_png_b64
        db.upsert_chart_with_scores(conn, parsed)
    finally:
        conn.close()

    payload = export.export_static(db_path=db_path, out_dir=out_dir)
    card_rel = payload["charts"][0]["card"]
    assert card_rel is not None and card_rel.endswith(".webp")
    card_path = out_dir / card_rel.removeprefix("data/")
    assert card_path.exists()
    assert not stale_card.exists()

    with Image.open(card_path) as out_img:
        assert out_img.format == "WEBP"
        assert out_img.width <= 160
        assert out_img.height <= 90
