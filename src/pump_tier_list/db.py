"""SQLite storage layer for Pump It Up Phoenix 2 leaderboard data."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Iterable, Optional
from urllib.parse import urlparse

DEFAULT_DB_PATH = Path("data/piu.sqlite")

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS players (
    player_id TEXT PRIMARY KEY,
    player_name TEXT NOT NULL,
    player_tag TEXT NOT NULL,
    profile_title TEXT,
    leaderboard_rank INTEGER,
    leaderboard_pumbility REAL,
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS charts (
    chart_no TEXT PRIMARY KEY,
    song_title TEXT NOT NULL,
    chart_type TEXT NOT NULL CHECK(chart_type IN ('singles', 'doubles')),
    level INTEGER NOT NULL,
    title_card_url TEXT,
    title_card_mime TEXT,
    title_card_base64 TEXT,
    score_count INTEGER,
    scraped_at TEXT
);

CREATE TABLE IF NOT EXISTS scores (
    chart_no TEXT NOT NULL REFERENCES charts(chart_no) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
    rank INTEGER NOT NULL,
    score INTEGER NOT NULL,
    grade TEXT NOT NULL,
    chart_pumbility REAL NOT NULL,
    played_at TEXT,
    PRIMARY KEY (chart_no, player_id)
);

CREATE INDEX IF NOT EXISTS idx_scores_player ON scores(player_id);
CREATE INDEX IF NOT EXISTS idx_scores_chart ON scores(chart_no, rank);

CREATE TABLE IF NOT EXISTS my_pumbility_summary (
    mode TEXT PRIMARY KEY CHECK(mode IN ('all', 'singles', 'doubles')),
    total_pumbility REAL,
    rank_title TEXT,
    floor_pumbility REAL,
    entry_count INTEGER,
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS my_pumbility_entries (
    mode TEXT NOT NULL CHECK(mode IN ('all', 'singles', 'doubles')),
    rank INTEGER NOT NULL,
    chart_no TEXT REFERENCES charts(chart_no),
    song_label TEXT NOT NULL,
    chart_type TEXT NOT NULL CHECK(chart_type IN ('singles', 'doubles')),
    level INTEGER NOT NULL,
    grade TEXT,
    plate TEXT,
    pumbility REAL NOT NULL,
    title_card_url TEXT,
    updated_at TEXT,
    PRIMARY KEY (mode, rank)
);

CREATE VIEW IF NOT EXISTS v_full_scores AS
SELECT
    s.player_id,
    p.player_name,
    p.player_tag,
    c.song_title,
    c.chart_type,
    c.level,
    s.rank,
    s.score,
    s.grade,
    s.chart_pumbility,
    p.leaderboard_pumbility,
    p.leaderboard_rank,
    s.played_at,
    c.title_card_base64
FROM scores s
JOIN charts c ON c.chart_no = s.chart_no
JOIN players p ON p.player_id = s.player_id;
"""


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(db_path: Path = DEFAULT_DB_PATH) -> sqlite3.Connection:
    """Open SQLite database with WAL mode, foreign keys, and schema initialized."""
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript(SCHEMA_SQL)
    return conn


def upsert_players(conn: sqlite3.Connection, players: Iterable[dict]) -> int:
    """Upsert leaderboard players while preserving existing fields when null."""
    now = utc_now_iso()
    rows = [
        (
            p["player_id"],
            p["player_name"],
            p["player_tag"],
            p.get("profile_title"),
            p.get("leaderboard_rank"),
            p.get("leaderboard_pumbility"),
            now,
        )
        for p in players
    ]
    if not rows:
        return 0
    with conn:
        conn.executemany(
            """
            INSERT INTO players (
                player_id, player_name, player_tag, profile_title,
                leaderboard_rank, leaderboard_pumbility, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(player_id) DO UPDATE SET
                player_name = excluded.player_name,
                player_tag = excluded.player_tag,
                profile_title = COALESCE(excluded.profile_title, players.profile_title),
                leaderboard_rank = COALESCE(excluded.leaderboard_rank, players.leaderboard_rank),
                leaderboard_pumbility = COALESCE(excluded.leaderboard_pumbility, players.leaderboard_pumbility),
                updated_at = excluded.updated_at
            """,
            rows,
        )
    return len(rows)


def get_completed_chart_nos(conn: sqlite3.Connection) -> set[str]:
    """Return chart_no values already scraped with at least one score."""
    rows = conn.execute(
        "SELECT chart_no FROM charts WHERE score_count IS NOT NULL AND score_count > 0"
    ).fetchall()
    return {row["chart_no"] for row in rows}


def get_cached_title_card(conn: sqlite3.Connection, title_card_url: str) -> Optional[tuple[str, str]]:
    """Return (mime, base64) if this title card URL is already stored."""
    row = conn.execute(
        """
        SELECT title_card_mime, title_card_base64
        FROM charts
        WHERE title_card_url = ? AND title_card_base64 IS NOT NULL
        LIMIT 1
        """,
        (title_card_url,),
    ).fetchone()
    if row and row["title_card_base64"]:
        return (row["title_card_mime"] or "image/png", row["title_card_base64"])
    return None


def upsert_chart_with_scores(conn: sqlite3.Connection, chart: dict) -> None:
    """Atomically upsert a chart, its players (stubbed if needed), and its scores."""
    now = utc_now_iso()
    scores = chart.get("scores", [])

    with conn:
        conn.execute(
            """
            INSERT INTO charts (
                chart_no, song_title, chart_type, level,
                title_card_url, title_card_mime, title_card_base64,
                score_count, scraped_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(chart_no) DO UPDATE SET
                song_title = excluded.song_title,
                chart_type = excluded.chart_type,
                level = excluded.level,
                title_card_url = COALESCE(excluded.title_card_url, charts.title_card_url),
                title_card_mime = COALESCE(excluded.title_card_mime, charts.title_card_mime),
                title_card_base64 = COALESCE(excluded.title_card_base64, charts.title_card_base64),
                score_count = excluded.score_count,
                scraped_at = excluded.scraped_at
            """,
            (
                chart["chart_no"],
                chart["song_title"],
                chart["chart_type"],
                chart["level"],
                chart.get("title_card_url"),
                chart.get("title_card_mime"),
                chart.get("title_card_base64"),
                len(scores),
                now,
            ),
        )

        if scores:
            conn.executemany(
                """
                INSERT INTO players (
                    player_id, player_name, player_tag, profile_title, updated_at
                ) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(player_id) DO UPDATE SET
                    player_name = excluded.player_name,
                    player_tag = excluded.player_tag,
                    profile_title = COALESCE(excluded.profile_title, players.profile_title),
                    updated_at = excluded.updated_at
                """,
                [
                    (
                        s["player_id"],
                        s["player_name"],
                        s["player_tag"],
                        s.get("profile_title"),
                        now,
                    )
                    for s in scores
                ],
            )
            conn.execute("DELETE FROM scores WHERE chart_no = ?", (chart["chart_no"],))
            conn.executemany(
                """
                INSERT INTO scores (
                    chart_no, player_id, rank, score, grade, chart_pumbility, played_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        chart["chart_no"],
                        s["player_id"],
                        s["rank"],
                        s["score"],
                        s["grade"],
                        s["chart_pumbility"],
                        s.get("played_at"),
                    )
                    for s in scores
                ],
            )


def image_filename(url: Optional[str]) -> str:
    """Return the image basename from a title card URL for chart matching."""
    if not url:
        return ""
    return PurePosixPath(urlparse(url).path).name


def replace_my_pumbility(
    conn: sqlite3.Connection,
    mode: str,
    summary: dict,
    entries: list[dict],
) -> int:
    """Atomically replace a user's top-50 Pumbility snapshot for `mode`."""
    if mode not in ("all", "singles", "doubles"):
        raise ValueError(f"Unsupported mode: {mode!r}")

    now = utc_now_iso()
    chart_lookup: dict[tuple[str, str, int], str] = {}
    for row in conn.execute("SELECT chart_no, title_card_url, chart_type, level FROM charts"):
        key = (image_filename(row["title_card_url"]), row["chart_type"], row["level"])
        if key[0]:
            chart_lookup[key] = row["chart_no"]

    floor = summary.get("floor_pumbility")
    if floor is None and entries:
        floor = min(e["pumbility"] for e in entries)

    with conn:
        conn.execute(
            """
            INSERT INTO my_pumbility_summary (
                mode, total_pumbility, rank_title, floor_pumbility, entry_count, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(mode) DO UPDATE SET
                total_pumbility = excluded.total_pumbility,
                rank_title = excluded.rank_title,
                floor_pumbility = excluded.floor_pumbility,
                entry_count = excluded.entry_count,
                updated_at = excluded.updated_at
            """,
            (
                mode,
                summary.get("total_pumbility"),
                summary.get("rank_title"),
                floor,
                len(entries),
                now,
            ),
        )
        conn.execute("DELETE FROM my_pumbility_entries WHERE mode = ?", (mode,))
        if entries:
            conn.executemany(
                """
                INSERT INTO my_pumbility_entries (
                    mode, rank, chart_no, song_label, chart_type, level,
                    grade, plate, pumbility, title_card_url, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        mode,
                        e["rank"],
                        chart_lookup.get(
                            (image_filename(e.get("title_card_url")), e["chart_type"], e["level"])
                        ),
                        e["song_label"],
                        e["chart_type"],
                        e["level"],
                        e.get("grade"),
                        e.get("plate"),
                        e["pumbility"],
                        e.get("title_card_url"),
                        now,
                    )
                    for e in entries
                ],
            )
    return len(entries)
