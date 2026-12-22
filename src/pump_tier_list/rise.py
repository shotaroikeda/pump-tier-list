"""Official Pump It Up Phoenix 2 Steam-Link (R!SE Vol.1) song catalog."""

from __future__ import annotations

_QUOTE_TRANS = str.maketrans(
    {
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
    }
)


def _normalize_title(title: str) -> str:
    return " ".join(title.translate(_QUOTE_TRANS).strip().lower().split())


_RAW_RISE_SONGS = (
    # Phoenix 2 launch (10)
    "Antique Serenade",
    "Cynical",
    "Dizzy Dance, Street Light",
    "Ercitite",
    "King's Tomb",
    "Lucky Star",
    "Pull me up (Feat. Monya)",
    "Rise Up (feat. Miori Celesta)",
    "Unfelicitas",
    "We Love Your Step",
    # Phoenix 2 v1.02.0 (15)
    "Transmission",
    "Chess and Chase",
    "Sylaphz",
    "Pastry mix",
    "Love Witch",
    "Galactic Metronome",
    "Under the Christmas Stars",
    "Skybound",
    "DROP FRONT!ER",
    "Morrighan",
    "Galactic Terminus",
    "The Last Stand",
    "The Deconstruction",
    'Reincarnate in "A"',
    "Burning SuperNova feat. neur6sia",
    # Phoenix 2 v1.03.0 (4)
    "untitled",
    "Time wanderer",
    "Whitemare",
    "Eagle Strike",
)

RISE_SONGS: frozenset[str] = frozenset(_normalize_title(t) for t in _RAW_RISE_SONGS)


def is_rise_song(song_title: str) -> bool:
    """Return True if `song_title` belongs to the Steam-Link R!SE Vol.1 catalog."""
    if not song_title:
        return False
    return _normalize_title(song_title) in RISE_SONGS
