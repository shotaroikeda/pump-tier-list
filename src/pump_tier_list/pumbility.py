"""Pump It Up Phoenix 2 Pumbility formula.

Reference: https://piuscores.arroweclip.se/PumbilityCalculator/phoenix-2
"""

from __future__ import annotations

from typing import Optional

SCORE_FLOORS: list[tuple[int, str]] = [
    (995_000, "SSS+"),
    (990_000, "SSS"),
    (985_000, "SS+"),
    (980_000, "SS"),
    (975_000, "S+"),
    (970_000, "S"),
    (960_000, "AAA+"),
    (950_000, "AAA"),
    (940_000, "AA+"),
    (920_000, "AA"),
    (900_000, "A+"),
    (800_000, "A"),
    (700_000, "B"),
    (600_000, "C"),
    (500_000, "D"),
]

DOUBLES_GRADE_MULTIPLIERS: dict[str, float] = {
    "F": 1.00,
    "D": 1.10,
    "C": 1.20,
    "B": 1.25,
    "A": 1.30,
    "A+": 1.35,
    "AA": 1.37,
    "AA+": 1.39,
    "AAA": 1.41,
    "AAA+": 1.43,
    "S": 1.45,
    "S+": 1.46,
    "SS": 1.47,
    "SS+": 1.48,
    "SSS": 1.49,
    "SSS+": 1.50,
}

SINGLES_GRADE_MULTIPLIERS: dict[str, float] = {
    **DOUBLES_GRADE_MULTIPLIERS,
    "F": 0.90,
    "D": 1.00,
    "C": 1.10,
    "B": 1.20,
    "A": 1.28,
    "A+": 1.33,
    "AA": 1.36,
}

PLATE_BONUSES_DOUBLES: dict[str, float] = {
    "RG": 0.000,
    "FG": 0.002,
    "TG": 0.004,
    "MG": 0.006,
    "SG": 0.008,
    "EG": 0.012,
    "UG": 0.016,
    "PG": 0.020,
}

PLATE_BONUSES_SINGLES: dict[str, float] = {
    **PLATE_BONUSES_DOUBLES,
    "EG": 0.014,
    "UG": 0.017,
}


def _normalize_chart_type(chart_type: str) -> str:
    value = chart_type.strip().lower()
    if value in ("singles", "single", "s"):
        return "singles"
    if value in ("doubles", "double", "d"):
        return "doubles"
    raise ValueError(f"Unsupported chart_type: {chart_type!r}")


def effective_level(level: int, chart_type: str) -> int:
    """Return Phoenix 2 effective level (Singles are priced one level higher)."""
    kind = _normalize_chart_type(chart_type)
    return level + 1 if kind == "singles" else level


def base_pumbility(level: int, chart_type: str) -> int:
    """Return Phoenix 2 base Pumbility for a chart level and type."""
    if level < 10:
        return 0
    eff = effective_level(level, chart_type)
    return 130 + 5 * eff + 5 * max(0, eff - 24)


def grade_from_score(score: int) -> str:
    """Return Phoenix 2 grade label for a numeric score (0..1,000,000)."""
    for floor, grade in SCORE_FLOORS:
        if score >= floor:
            return grade
    return "F"


def grade_multiplier(grade: str, chart_type: str) -> float:
    """Return Phoenix 2 grade multiplier for a grade and chart type."""
    kind = _normalize_chart_type(chart_type)
    key = grade.strip().upper()
    table = SINGLES_GRADE_MULTIPLIERS if kind == "singles" else DOUBLES_GRADE_MULTIPLIERS
    if key not in table:
        raise ValueError(f"Unsupported grade: {grade!r}")
    return table[key]


def plate_bonus(plate: str, chart_type: str) -> float:
    """Return Phoenix 2 additive plate bonus."""
    kind = _normalize_chart_type(chart_type)
    key = plate.strip().upper()
    table = PLATE_BONUSES_SINGLES if kind == "singles" else PLATE_BONUSES_DOUBLES
    if key not in table:
        raise ValueError(f"Unsupported plate: {plate!r}")
    return table[key]


def chart_pumbility(
    level: int,
    chart_type: str,
    score: int,
    grade: Optional[str] = None,
    plate: Optional[str] = None,
) -> float:
    """Compute Phoenix 2 single-chart Pumbility.

    When `plate` is omitted, no plate bonus is assumed except on a 1,000,000
    score, which guarantees Perfect Game (+0.020).
    """
    base = base_pumbility(level, chart_type)
    if base == 0:
        return 0.0

    resolved_grade = grade if grade is not None else grade_from_score(score)
    g_mult = grade_multiplier(resolved_grade, chart_type)

    if plate is not None:
        p_bonus = plate_bonus(plate, chart_type)
    elif score == 1_000_000:
        p_bonus = plate_bonus("PG", chart_type)
    else:
        p_bonus = 0.0

    return round(base * (g_mult + p_bonus), 2)
