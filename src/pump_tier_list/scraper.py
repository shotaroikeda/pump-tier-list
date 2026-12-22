"""Resumable scraper for piugame.com Phoenix 2 leaderboards."""

from __future__ import annotations

import argparse
import base64
import getpass
import os
import re
import ssl
import time
from pathlib import Path
from typing import Optional
from urllib.parse import parse_qs, urljoin, urlparse

import httpx
import truststore
from bs4 import BeautifulSoup
from dotenv import load_dotenv

from pump_tier_list import db, pumbility

BASE_URL = "https://www.piugame.com"
OVER_RANKING_URL = f"{BASE_URL}/leaderboard/over_ranking.php"
OVER_RANKING_VIEW_URL = f"{BASE_URL}/leaderboard/over_ranking_view.php"
PUMBILITY_RANKING_URL = f"{BASE_URL}/leaderboard/pumbility_ranking.php"
MY_PUMBILITY_URL = f"{BASE_URL}/my_page/pumbility.php"
MY_BEST_SCORE_URL = f"{BASE_URL}/my_page/my_best_score.php"
RECENTLY_PLAYED_URL = f"{BASE_URL}/my_page/recently_played.php"
LOGIN_CHECK_URL = f"{BASE_URL}/bbs/login_check.php"

VALID_PLATES = {"RG", "FG", "TG", "MG", "SG", "EG", "UG", "PG"}

GRADE_FILENAME_MAP: dict[str, str] = {
    "sss_p": "SSS+",
    "sss": "SSS",
    "ss_p": "SS+",
    "ss": "SS",
    "s_p": "S+",
    "s": "S",
    "aaa_p": "AAA+",
    "aaa": "AAA",
    "aa_p": "AA+",
    "aa": "AA",
    "a_p": "A+",
    "a": "A",
    "b": "B",
    "c": "C",
    "d": "D",
    "f": "F",
}

BG_URL_RE = re.compile(r"url\(['\"]?([^'\")]+)['\"]?\)")
NUM_IMG_RE = re.compile(r"_num_(\d)\.png", re.IGNORECASE)
PAGE_NUM_RE = re.compile(r"[?&]page=(\d+)")
INT_RE = re.compile(r"[\d,]+(?:\.\d+)?")
PLAYER_TAG_RE = re.compile(r"#\d+")
LOGIN_ALERT_TEXT = "Please try again after logging in"


def _parse_int(text: str) -> Optional[int]:
    digits = re.sub(r"[^\d]", "", text)
    return int(digits) if digits else None


def _parse_float(text: str) -> Optional[float]:
    m = INT_RE.search(text)
    if not m:
        return None
    try:
        return float(m.group(0).replace(",", ""))
    except ValueError:
        return None


def _extract_bg_url(style: str) -> Optional[str]:
    if not style:
        return None
    m = BG_URL_RE.search(style)
    if not m:
        return None
    return urljoin(BASE_URL, m.group(1).strip())


def parse_grade_from_img_src(src: str) -> Optional[str]:
    if not src:
        return None
    stem = Path(urlparse(src).path).stem.lower()
    return GRADE_FILENAME_MAP.get(stem)


def parse_plate_from_img_src(src: str) -> Optional[str]:
    if not src:
        return None
    stem = Path(urlparse(src).path).stem.lower()
    if stem.startswith("s_"):
        stem = stem[2:]
    plate = stem.upper()
    return plate if plate in VALID_PLATES else None


def parse_grade_and_pass(src: str) -> tuple[Optional[str], bool]:
    """Parse (grade, is_pass) from a grade image src (handling x_* broken runs)."""
    if not src:
        return (None, False)
    stem = Path(urlparse(src).path).stem.lower()
    is_pass = True
    if stem.startswith("x_"):
        is_pass = False
        stem = stem[2:]
    return (GRADE_FILENAME_MAP.get(stem), is_pass)


def parse_logged_in_player_id(html: str) -> Optional[str]:
    """Extract canonical player ID (e.g. INVOKER#1554) from profile banner."""
    soup = BeautifulSoup(html, "lxml")
    el = soup.select_one(".subProfile_wrap .profile_name .t2")
    if el is None:
        return None
    raw = " ".join(el.get_text(" ", strip=True).split())
    if not raw:
        return None
    return re.sub(r"\s+#", "#", raw)


def _parse_stepball(node) -> tuple[Optional[str], Optional[int]]:
    """Extract (chart_type, level) from a stepBall_img_wrap element.

    Returns (None, None) for Co-op charts so they are ignored.
    """
    if node is None:
        return (None, None)

    raw_html = str(node).lower()
    if "co_op" in raw_html or "coop" in raw_html or "/c_bg" in raw_html or "/c_text" in raw_html:
        return (None, None)

    chart_type: Optional[str] = None
    if "/s_bg" in raw_html or "/s_text" in raw_html:
        chart_type = "singles"
    elif "/d_bg" in raw_html or "/d_text" in raw_html:
        chart_type = "doubles"

    digits: list[str] = []
    for img in node.select(".numw img"):
        src = img.get("src", "")
        m = NUM_IMG_RE.search(src)
        if m:
            digits.append(m.group(1))
    level = int("".join(digits)) if digits else None

    return (chart_type, level)


def _is_unauthenticated_html(html: str) -> bool:
    return (
        'alert("Please try again after logging in.")' in html
        or 'location.replace("/login.php' in html
        or '<div id="validation_check">' in html
    )


def _parse_max_page(soup: BeautifulSoup) -> Optional[int]:
    pages: list[int] = []
    for el in soup.select("a[href*='page='], button[onclick*='page=']"):
        target = el.get("href") or el.get("onclick") or ""
        m = PAGE_NUM_RE.search(target)
        if m:
            pages.append(int(m.group(1)))
    return max(pages) if pages else None


def parse_over_ranking_page(html: str, min_level: int = 20) -> tuple[list[dict], Optional[int]]:
    """Parse non-Co-op Lv.20+ chart entries and max page number from over_ranking.php."""
    soup = BeautifulSoup(html, "lxml")
    entries: list[dict] = []
    seen: set[str] = set()

    for a in soup.select("a[href*='over_ranking_view.php']"):
        href = a.get("href", "")
        qs = parse_qs(urlparse(href).query)
        chart_no_list = qs.get("no")
        if not chart_no_list:
            continue
        chart_no = chart_no_list[0].strip()
        if not chart_no or chart_no in seen:
            continue
        seen.add(chart_no)

        ball = a.select_one(".stepBall_img_wrap")
        if ball is None:
            parent_li = a.find_parent("li")
            ball = parent_li.select_one(".stepBall_img_wrap") if parent_li is not None else None

        chart_type, level = (None, None)
        if ball is not None:
            chart_type, level = _parse_stepball(ball)
            if chart_type is None or (level is not None and level < min_level):
                continue

        entries.append(
            {
                "chart_no": chart_no,
                "url": urljoin(BASE_URL, href),
                "chart_type": chart_type,
                "level": level,
            }
        )

    return (entries, _parse_max_page(soup))


def parse_over_ranking_view(html: str, chart_no: str, min_level: int = 20) -> Optional[dict]:
    """Parse chart metadata and top-300 scores from over_ranking_view.php.

    Returns None for Co-op charts or charts below `min_level`.
    """
    soup = BeautifulSoup(html, "lxml")
    wrap = soup.select_one(".overRangking_view_wrap")
    if wrap is None:
        return None

    chart_type, level = _parse_stepball(wrap.select_one(".stepBall_img_wrap"))
    if chart_type is None or level is None or level < min_level:
        return None

    title_el = wrap.select_one(".songName_w .tt")
    song_title = title_el.get_text(" ", strip=True) if title_el else ""

    img_el = wrap.select_one(".songImg_w .re.img")
    title_card_url = _extract_bg_url(img_el.get("style", "")) if img_el else None

    scores: list[dict] = []
    for idx, li in enumerate(wrap.select(".rangking_list_w ul.list > li"), start=1):
        name_el = li.select_one(".profile_name.pl0")
        tag_el = li.select_one(".profile_name.st1")
        if name_el is None:
            continue

        player_name = name_el.get_text(strip=True)
        player_tag = tag_el.get_text(strip=True) if tag_el else ""
        if not player_name:
            continue
        player_id = f"{player_name}{player_tag}"

        profile_title_el = li.select_one(".profile_title")
        profile_title = profile_title_el.get_text(strip=True) if profile_title_el else None

        score_el = li.select_one(".score .tt")
        score = _parse_int(score_el.get_text(strip=True)) if score_el else None
        if score is None:
            continue

        grade_img = li.select_one(".grade img")
        grade = parse_grade_from_img_src(grade_img.get("src", "")) if grade_img else None
        if grade is None:
            grade = pumbility.grade_from_score(score)

        num_el = li.select_one(".num .tt")
        rank = _parse_int(num_el.get_text(strip=True)) if num_el else None
        if rank is None:
            rank = idx

        date_el = li.select_one(".date .tt")
        played_at = date_el.get_text(strip=True) if date_el else None

        scores.append(
            {
                "player_id": player_id,
                "player_name": player_name,
                "player_tag": player_tag,
                "profile_title": profile_title,
                "rank": rank,
                "score": score,
                "grade": grade,
                "chart_pumbility": pumbility.chart_pumbility(level, chart_type, score, grade),
                "played_at": played_at,
            }
        )

    return {
        "chart_no": chart_no,
        "song_title": song_title,
        "chart_type": chart_type,
        "level": level,
        "title_card_url": title_card_url,
        "scores": scores,
    }


def _extract_player_identity(container) -> tuple[Optional[str], Optional[str], Optional[str]]:
    name_el = container.select_one(".profile_name.pl0")
    tag_el = container.select_one(".profile_name.st1")
    if name_el is not None:
        player_name = name_el.get_text(strip=True)
        player_tag = tag_el.get_text(strip=True) if tag_el else ""
        if player_name:
            return (player_name, player_tag, f"{player_name}{player_tag}")

    names = [el.get_text(strip=True) for el in container.select(".profile_name") if el.get_text(strip=True)]
    if len(names) >= 2 and PLAYER_TAG_RE.fullmatch(names[1]):
        return (names[0], names[1], f"{names[0]}{names[1]}")
    if len(names) == 1:
        m = re.match(r"^(.*?)(#\d+)$", names[0])
        if m:
            return (m.group(1).strip(), m.group(2), f"{m.group(1).strip()}{m.group(2)}")
        return (names[0], "", names[0])
    return (None, None, None)


def _extract_pumbility_value(container) -> Optional[float]:
    for selector in (
        ".score .tt",
        ".score",
        ".pumbility .tt",
        ".pumbility",
        ".point .tt",
        ".point",
        ".rating .tt",
        ".rating",
    ):
        el = container.select_one(selector)
        if el is not None:
            val = _parse_float(el.get_text("", strip=True))
            if val is not None:
                return val
    return None


def parse_pumbility_ranking_page(html: str, page: int = 1) -> tuple[list[dict], Optional[int]]:
    """Parse player leaderboard rows from pumbility_ranking.php.

    Prioritizes the live `.rating_rangking_list_w ul.list.pumbilitySt > li`
    layout (excluding `.my_pumblitiy_wrap ul.list.pumbilitySt2`), with
    fallbacks for other list/table layouts.
    """
    soup = BeautifulSoup(html, "lxml")
    players: list[dict] = []

    list_items = soup.select(".rating_rangking_list_w ul.list.pumbilitySt > li")
    if not list_items:
        list_items = soup.select(".rangking_list_w ul.list > li")
    if not list_items:
        list_items = soup.select(".pumbility_list_w ul.list > li, .ranking_list_w ul.list > li")

    if list_items:
        for idx, li in enumerate(list_items, start=1):
            player_name, player_tag, player_id = _extract_player_identity(li)
            if not player_id or not player_name:
                continue
            pumbility_val = _extract_pumbility_value(li)
            if pumbility_val is None:
                continue
            num_el = li.select_one(".num .tt")
            rank = _parse_int(num_el.get_text(strip=True)) if num_el else None
            if rank is None:
                rank = idx if page == 1 else None
            title_el = li.select_one(".profile_title")
            profile_title = title_el.get_text(strip=True) if title_el else None
            players.append(
                {
                    "player_id": player_id,
                    "player_name": player_name,
                    "player_tag": player_tag or "",
                    "profile_title": profile_title,
                    "leaderboard_rank": rank,
                    "leaderboard_pumbility": pumbility_val,
                }
            )
    else:
        for tr in soup.select("table tbody tr"):
            player_name, player_tag, player_id = _extract_player_identity(tr)
            if not player_id or not player_name:
                continue
            tds = tr.find_all("td")
            if len(tds) < 2:
                continue
            rank = _parse_int(tds[0].get_text(strip=True))
            pumbility_val = _extract_pumbility_value(tr)
            if pumbility_val is None:
                pumbility_val = _parse_float(tds[-1].get_text(strip=True))
            if pumbility_val is None:
                continue
            title_el = tr.select_one(".profile_title")
            profile_title = title_el.get_text(strip=True) if title_el else None
            players.append(
                {
                    "player_id": player_id,
                    "player_name": player_name,
                    "player_tag": player_tag or "",
                    "profile_title": profile_title,
                    "leaderboard_rank": rank,
                    "leaderboard_pumbility": pumbility_val,
                }
            )

    return (players, _parse_max_page(soup))


def parse_my_pumbility_page(html: str, mode: str) -> tuple[dict, list[dict]]:
    """Parse personal top-50 Pumbility entries from my_page/pumbility.php."""
    soup = BeautifulSoup(html, "lxml")
    total_el = soup.select_one(".pumbility_total_wrap .score")
    title_el = soup.select_one(".pumbility_total_wrap .title")
    total_pumbility = _parse_float(total_el.get_text("", strip=True)) if total_el else None
    rank_title = title_el.get_text(" ", strip=True) if title_el else None

    entries: list[dict] = []
    for li in soup.select(".rating_rangking_list_w ul.list2 > li"):
        chart_type, level = _parse_stepball(li.select_one(".stepBall_img_wrap"))
        if chart_type is None or level is None:
            continue

        top_el = li.select_one(".top-wrap")
        title_card_url = _extract_bg_url(top_el.get("style", "")) if top_el else None

        mid_el = li.select_one(".mid-wrap")
        song_label = mid_el.get_text(" ", strip=True) if mid_el else ""

        grade_img = li.select_one(".bottom-wrap .grade img")
        grade = parse_grade_from_img_src(grade_img.get("src", "")) if grade_img else None

        plate_img = li.select_one(".bottom-wrap .plate img")
        plate = parse_plate_from_img_src(plate_img.get("src", "")) if plate_img else None

        score_el = li.select_one(".bottom-wrap .score")
        pumb_val = _parse_float(score_el.get_text("", strip=True)) if score_el else None
        if pumb_val is None:
            continue

        entries.append(
            {
                "rank": len(entries) + 1,
                "song_label": song_label,
                "chart_type": chart_type,
                "level": level,
                "grade": grade,
                "plate": plate,
                "pumbility": pumb_val,
                "title_card_url": title_card_url,
            }
        )

    floor_pumbility = min((e["pumbility"] for e in entries), default=None)
    summary = {
        "mode": mode,
        "total_pumbility": total_pumbility,
        "rank_title": rank_title,
        "floor_pumbility": floor_pumbility,
        "entry_count": len(entries),
    }
    return (summary, entries)


def _parse_play_card_common(li) -> Optional[dict]:
    """Parse shared fields from `.recently_playeList > li` cards."""
    chart_type, level = _parse_stepball(li.select_one(".stepBall_img_wrap"))
    if chart_type is None or level is None:
        return None

    name_el = li.select_one(".song_name p")
    song_title = name_el.get_text(" ", strip=True) if name_el else ""
    if not song_title:
        return None

    bg_el = li.select_one(".in.bgfix")
    title_card_url = _extract_bg_url(bg_el.get("style", "")) if bg_el else None

    date_el = li.select_one(".recently_date_tt")
    played_at = date_el.get_text(" ", strip=True) if date_el else None

    tx_el = li.select_one(".con2 .tx")
    tx_text = tx_el.get_text(" ", strip=True) if tx_el else ""
    stage_break = "STAGE BREAK" in tx_text.upper()
    score = None if stage_break else _parse_int(tx_text)

    grade: Optional[str] = None
    plate: Optional[str] = None
    is_pass = False

    if not stage_break and score is not None:
        grade_img = None
        plate_img = None
        for img in li.select(".con2 img"):
            src = (img.get("src") or "").strip()
            if not src or "stepball" in src:
                continue
            if "/grade/" in src:
                grade_img = src
            elif "/plate/" in src:
                plate_img = src

        if grade_img:
            grade, is_pass = parse_grade_and_pass(grade_img)
            if grade is None:
                grade = pumbility.grade_from_score(score)
        else:
            # Missing grade image indicates a broken run
            is_pass = False
            grade = pumbility.grade_from_score(score)

        if plate_img:
            plate = parse_plate_from_img_src(plate_img)

    chart_pumb = (
        pumbility.chart_pumbility(level, chart_type, score, grade, plate)
        if is_pass and score is not None
        else 0.0
    )

    return {
        "song_title": song_title,
        "chart_type": chart_type,
        "level": level,
        "score": score,
        "grade": grade,
        "plate": plate,
        "is_pass": is_pass,
        "chart_pumbility": chart_pumb,
        "played_at": played_at,
        "title_card_url": title_card_url,
    }


def parse_my_best_score_page(html: str) -> tuple[list[dict], Optional[int]]:
    """Parse personal best score cards and max page from my_page/my_best_score.php."""
    soup = BeautifulSoup(html, "lxml")
    records: list[dict] = []
    for li in soup.select(".recently_playeList > li"):
        rec = _parse_play_card_common(li)
        if rec is None or rec["score"] is None:
            continue
        records.append(rec)
    return (records, _parse_max_page(soup))


def parse_recently_played_page(html: str) -> list[dict]:
    """Parse up to 50 recent play cards with judgments from my_page/recently_played.php."""
    soup = BeautifulSoup(html, "lxml")
    records: list[dict] = []
    for li in soup.select(".recently_playeList > li"):
        rec = _parse_play_card_common(li)
        if rec is None:
            continue
        judgments: dict[str, Optional[int]] = {
            "perfect": None,
            "great": None,
            "good": None,
            "bad": None,
            "miss": None,
        }
        for td in li.select(".con3 table.recently_play tbody td"):
            label = (td.get("data-th") or "").strip().lower()
            if label in judgments:
                judgments[label] = _parse_int(td.get_text(" ", strip=True))
        rec.update(judgments)
        rec["source"] = "recently_played"
        records.append(rec)
    return records


def _dump_debug(path: Path, html: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(html, encoding="utf-8")


def _apply_cookie_header(client: httpx.Client, cookie_header: str) -> None:
    if "=" not in cookie_header:
        client.cookies.set("PHPSESSID", cookie_header.strip(), domain="www.piugame.com")
        return
    for part in cookie_header.split(";"):
        part = part.strip()
        if not part or "=" not in part:
            continue
        k, v = part.split("=", 1)
        client.cookies.set(k.strip(), v.strip(), domain="www.piugame.com")


def create_authenticated_client(
    email: Optional[str] = None,
    password: Optional[str] = None,
    cookie: Optional[str] = None,
    debug: bool = False,
) -> httpx.Client:
    """Create an httpx.Client authenticated with piugame.com via SSO cookies."""
    client = httpx.Client(
        follow_redirects=True,
        timeout=30.0,
        verify=truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT),
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            )
        },
    )

    # Establish initial SSO cookies on piugame.com
    client.get(f"{BASE_URL}/")

    if cookie:
        _apply_cookie_header(client, cookie)
    elif email and password:
        client.post(
            LOGIN_CHECK_URL,
            data={
                "mb_id": email,
                "mb_password": password,
                "url": "/leaderboard/over_ranking.php",
            },
            headers={"Referer": f"{BASE_URL}/login.php"},
        )
    else:
        client.close()
        raise RuntimeError(
            "Missing credentials. Set PIU_EMAIL and PIU_PASSWORD (or PIU_COOKIE) in .env or CLI flags."
        )

    check = client.get(f"{OVER_RANKING_URL}?&&page=1")
    check.raise_for_status()
    if _is_unauthenticated_html(check.text):
        if debug:
            _dump_debug(Path("data/debug_login.html"), check.text)
        client.close()
        raise RuntimeError(
            "Authentication failed: piugame.com still redirected to login. "
            "Check PIU_EMAIL/PIU_PASSWORD (or pass --debug to inspect data/debug_login.html)."
        )

    return client


def _fetch_text(client: httpx.Client, url: str, delay: float, retries: int = 3) -> str:
    last_err: Optional[Exception] = None
    for attempt in range(1, retries + 1):
        try:
            resp = client.get(url)
            if resp.status_code in (429, 500, 502, 503, 504):
                wait = delay * (2 ** attempt) + 1.0
                print(f"HTTP {resp.status_code} for {url}; retrying in {wait:.1f}s...")
                time.sleep(wait)
                continue
            resp.raise_for_status()
            if delay > 0:
                time.sleep(delay)
            return resp.text
        except httpx.HTTPError as exc:
            last_err = exc
            wait = delay * (2 ** attempt) + 1.0
            print(f"Request error for {url} ({exc}); retrying in {wait:.1f}s...")
            time.sleep(wait)
    raise RuntimeError(f"Failed to fetch {url} after {retries} retries: {last_err}")


def _fetch_title_card_base64(
    client: httpx.Client,
    conn,
    url: str,
    mem_cache: dict[str, tuple[str, str]],
    delay: float,
) -> tuple[Optional[str], Optional[str]]:
    if not url:
        return (None, None)
    if url in mem_cache:
        return mem_cache[url]
    cached = db.get_cached_title_card(conn, url)
    if cached is not None:
        mem_cache[url] = cached
        return cached
    try:
        resp = client.get(url)
        resp.raise_for_status()
        mime = resp.headers.get("content-type", "image/png").split(";")[0].strip()
        b64 = base64.b64encode(resp.content).decode("ascii")
        mem_cache[url] = (mime, b64)
        if delay > 0:
            time.sleep(min(delay, 0.2))
        return (mime, b64)
    except httpx.HTTPError as exc:
        print(f"Warning: failed to fetch title card {url}: {exc}")
        return (None, None)


def scrape_players(
    client: httpx.Client,
    conn,
    max_players: int = 7000,
    delay: float = 0.3,
    debug: bool = False,
) -> int:
    """Scrape top `max_players` from pumbility_ranking.php into SQLite."""
    total_saved = 0
    seen_ids: set[str] = set()
    page = 1
    max_page: Optional[int] = None

    while total_saved < max_players:
        url = PUMBILITY_RANKING_URL if page == 1 else f"{PUMBILITY_RANKING_URL}?page={page}"
        html = _fetch_text(client, url, delay=delay)
        players, detected_max = parse_pumbility_ranking_page(html, page=page)
        if detected_max is not None:
            max_page = detected_max if max_page is None else max(max_page, detected_max)

        if not players:
            if page == 1 or debug:
                _dump_debug(Path("data/debug_pumbility_page.html"), html)
                print(
                    f"Warning: 0 players parsed on {url}. "
                    "Saved HTML to data/debug_pumbility_page.html for inspection."
                )
            break

        fresh = [p for p in players if p["player_id"] not in seen_ids]
        if not fresh:
            print(f"No new players on page {page}; stopping player scrape.")
            break

        for p in fresh:
            if p["leaderboard_rank"] is None:
                p["leaderboard_rank"] = len(seen_ids) + 1
            seen_ids.add(p["player_id"])

        remaining = max_players - total_saved
        batch = fresh[:remaining]
        total_saved += db.upsert_players(conn, batch)
        print(f"[players] page {page}: saved {len(batch)} (total {total_saved}/{max_players})")

        if max_page is None or page >= max_page:
            break
        page += 1

    return total_saved


def discover_charts(
    client: httpx.Client,
    delay: float = 0.3,
    limit_charts: Optional[int] = None,
    debug: bool = False,
) -> list[dict]:
    """Paginate through over_ranking.php and return discovered non-Co-op charts."""
    charts: list[dict] = []
    seen: set[str] = set()
    page = 1
    max_page: Optional[int] = None

    while True:
        url = f"{OVER_RANKING_URL}?&&page={page}"
        html = _fetch_text(client, url, delay=delay)
        entries, detected_max = parse_over_ranking_page(html)
        if detected_max is not None:
            max_page = detected_max if max_page is None else max(max_page, detected_max)

        if not entries:
            if page == 1 or debug:
                _dump_debug(Path("data/debug_over_ranking.html"), html)
            break

        new_count = 0
        for entry in entries:
            no = entry["chart_no"]
            if no in seen:
                continue
            seen.add(no)
            new_count += 1
            charts.append(entry)
            if limit_charts is not None and len(charts) >= limit_charts:
                return charts

        print(f"[catalog] page {page}: found {new_count} charts (total {len(charts)})")
        if new_count == 0 or (max_page is not None and page >= max_page):
            break
        page += 1

    return charts


def scrape_charts(
    client: httpx.Client,
    conn,
    delay: float = 0.3,
    limit_charts: Optional[int] = None,
    force: bool = False,
    debug: bool = False,
) -> int:
    """Discover charts and scrape top-300 scores + base64 title cards."""
    catalog = discover_charts(client, delay=delay, limit_charts=limit_charts, debug=debug)
    completed = set() if force else db.get_completed_chart_nos(conn)
    card_cache: dict[str, tuple[str, str]] = {}
    saved = 0

    for idx, entry in enumerate(catalog, start=1):
        chart_no = entry["chart_no"]
        if chart_no in completed:
            print(f"[charts] ({idx}/{len(catalog)}) skip completed {chart_no}")
            continue

        url = f"{OVER_RANKING_VIEW_URL}?no={chart_no}"
        html = _fetch_text(client, url, delay=delay)
        parsed = parse_over_ranking_view(html, chart_no=chart_no, min_level=20)
        if parsed is None:
            print(f"[charts] ({idx}/{len(catalog)}) skip Co-op or <Lv.20 {chart_no}")
            continue

        mime, b64 = _fetch_title_card_base64(
            client, conn, parsed.get("title_card_url"), card_cache, delay=delay
        )
        parsed["title_card_mime"] = mime
        parsed["title_card_base64"] = b64
        db.upsert_chart_with_scores(conn, parsed)
        saved += 1
        tag = f"{'S' if parsed['chart_type'] == 'singles' else 'D'}{parsed['level']}"
        print(
            f"[charts] ({idx}/{len(catalog)}) saved {tag} {parsed['song_title']} "
            f"({len(parsed['scores'])} scores)"
        )

    return saved


def scrape_my_pumbility(
    client: httpx.Client,
    conn,
    delay: float = 0.3,
    debug: bool = False,
) -> dict[str, int]:
    """Scrape personal top-50 Pumbility pages for all, singles, and doubles."""
    results: dict[str, int] = {}
    targets = [
        ("all", MY_PUMBILITY_URL),
        ("singles", f"{MY_PUMBILITY_URL}?t=s"),
        ("doubles", f"{MY_PUMBILITY_URL}?t=d"),
    ]
    for mode, url in targets:
        html = _fetch_text(client, url, delay=delay)
        if _is_unauthenticated_html(html):
            if debug:
                _dump_debug(Path(f"data/debug_my_pumbility_{mode}.html"), html)
            raise RuntimeError(f"Session expired or unauthenticated while fetching {url}")

        if mode == "all":
            pid = parse_logged_in_player_id(html)
            if pid:
                db.set_my_profile(conn, pid)

        summary, entries = parse_my_pumbility_page(html, mode=mode)
        if not entries and debug:
            _dump_debug(Path(f"data/debug_my_pumbility_{mode}.html"), html)
            print(f"Warning: 0 entries parsed from {url}; saved debug HTML.")

        count = db.replace_my_pumbility(conn, mode, summary, entries)
        results[mode] = count
        total = summary.get("total_pumbility")
        title = summary.get("rank_title") or ""
        floor = summary.get("floor_pumbility")
        print(
            f"[my_pumbility] {mode}: saved {count} entries "
            f"(total={total}, floor={floor}, title={title!r})"
        )
    return results


def scrape_my_history(
    client: httpx.Client,
    conn,
    delay: float = 0.3,
    debug: bool = False,
) -> dict[str, int]:
    """Scrape all pages of my_best_score.php and recently_played.php."""
    best_total = 0
    page = 1
    max_page: Optional[int] = None
    while True:
        url = MY_BEST_SCORE_URL if page == 1 else f"{MY_BEST_SCORE_URL}?&&page={page}"
        html = _fetch_text(client, url, delay=delay)
        if _is_unauthenticated_html(html):
            if debug:
                _dump_debug(Path("data/debug_my_best_score.html"), html)
            raise RuntimeError(f"Session expired or unauthenticated while fetching {url}")
        if page == 1:
            pid = parse_logged_in_player_id(html)
            if pid:
                db.set_my_profile(conn, pid)

        records, detected_max = parse_my_best_score_page(html)
        if detected_max is not None:
            max_page = detected_max if max_page is None else max(max_page, detected_max)
        if not records:
            if page == 1 and debug:
                _dump_debug(Path("data/debug_my_best_score.html"), html)
            break
        best_total += db.upsert_my_best_scores(conn, records)
        print(f"[my_best_score] page {page}/{max_page or page}: saved {len(records)} (total {best_total})")
        if max_page is None or page >= max_page:
            break
        page += 1

    recent_html = _fetch_text(client, RECENTLY_PLAYED_URL, delay=delay)
    if _is_unauthenticated_html(recent_html):
        if debug:
            _dump_debug(Path("data/debug_recently_played.html"), recent_html)
        raise RuntimeError(f"Session expired or unauthenticated while fetching {RECENTLY_PLAYED_URL}")
    recent_records = parse_recently_played_page(recent_html)
    recent_total = db.upsert_my_play_history(conn, recent_records)
    print(f"[recently_played] saved {recent_total} plays")

    return {"best_scores": best_total, "recently_played": recent_total}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Scrape Pump It Up Phoenix 2 leaderboards.")
    parser.add_argument("--db", type=Path, default=db.DEFAULT_DB_PATH, help="SQLite database path")
    parser.add_argument("--email", default=None, help="AM.PASS email (or set PIU_EMAIL)")
    parser.add_argument("--password", default=None, help="AM.PASS password (or set PIU_PASSWORD)")
    parser.add_argument("--cookie", default=None, help="Session cookie fallback (or set PIU_COOKIE)")
    parser.add_argument("--delay", type=float, default=0.3, help="Delay in seconds between requests")
    parser.add_argument("--max-players", type=int, default=7000, help="Max leaderboard players to scrape")
    parser.add_argument("--limit-charts", type=int, default=None, help="Limit number of charts to scrape")
    parser.add_argument("--skip-players", action="store_true", help="Skip pumbility_ranking.php scrape")
    parser.add_argument("--skip-charts", action="store_true", help="Skip over_ranking.php scrape")
    parser.add_argument(
        "--my-scores",
        action="store_true",
        help="Also scrape personal top-50 Pumbility (my_page/pumbility.php)",
    )
    parser.add_argument(
        "--only-my-scores",
        action="store_true",
        help="Scrape only personal top-50 Pumbility (skips global players and charts)",
    )
    parser.add_argument("--force", action="store_true", help="Re-scrape charts already in SQLite")
    parser.add_argument("--debug", action="store_true", help="Dump HTML on login or parse failures")
    return parser


def main(argv: Optional[list[str]] = None) -> None:
    load_dotenv()
    args = build_parser().parse_args(argv)

    email = args.email or os.getenv("PIU_EMAIL")
    password = args.password or os.getenv("PIU_PASSWORD")
    cookie = args.cookie or os.getenv("PIU_COOKIE")

    if not cookie and email and not password:
        password = getpass.getpass("AM.PASS password: ")

    conn = db.connect(args.db)
    client = None
    try:
        client = create_authenticated_client(
            email=email, password=password, cookie=cookie, debug=args.debug
        )
        if not args.only_my_scores and not args.skip_players:
            count = scrape_players(
                client, conn, max_players=args.max_players, delay=args.delay, debug=args.debug
            )
            print(f"Done players: {count} rows saved to {args.db}")
        if not args.only_my_scores and not args.skip_charts:
            count = scrape_charts(
                client,
                conn,
                delay=args.delay,
                limit_charts=args.limit_charts,
                force=args.force,
                debug=args.debug,
            )
            print(f"Done charts: {count} charts saved to {args.db}")
        if args.my_scores or args.only_my_scores:
            counts = scrape_my_pumbility(client, conn, delay=args.delay, debug=args.debug)
            print(f"Done my_pumbility: {counts} saved to {args.db}")
            hist_counts = scrape_my_history(client, conn, delay=args.delay, debug=args.debug)
            print(f"Done my_history: {hist_counts} saved to {args.db}")
    finally:
        if client is not None:
            client.close()
        conn.close()


if __name__ == "__main__":
    main()
