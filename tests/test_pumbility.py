"""Tests for Pump It Up Phoenix 2 Pumbility formula."""

import pytest

from pump_tier_list.pumbility import (
    base_pumbility,
    chart_pumbility,
    effective_level,
    grade_from_score,
    grade_multiplier,
)


def test_effective_level():
    assert effective_level(20, "singles") == 21
    assert effective_level(20, "doubles") == 20
    assert effective_level(24, "singles") == 25
    assert effective_level(24, "doubles") == 24


def test_base_pumbility():
    assert base_pumbility(9, "singles") == 0
    assert base_pumbility(9, "doubles") == 0
    assert base_pumbility(10, "doubles") == 180
    assert base_pumbility(17, "singles") == 220
    assert base_pumbility(20, "doubles") == 230
    assert base_pumbility(20, "singles") == 235
    assert base_pumbility(21, "doubles") == 235
    assert base_pumbility(22, "singles") == 245
    assert base_pumbility(23, "doubles") == 245
    assert base_pumbility(23, "singles") == 250
    assert base_pumbility(24, "doubles") == 250
    assert base_pumbility(24, "singles") == 260
    assert base_pumbility(25, "doubles") == 260
    assert base_pumbility(25, "singles") == 270
    assert base_pumbility(26, "doubles") == 270
    assert base_pumbility(26, "singles") == 280
    assert base_pumbility(27, "doubles") == 280
    assert base_pumbility(28, "doubles") == 290
    assert base_pumbility(29, "doubles") == 300


def test_worked_examples_from_piuscores():
    assert chart_pumbility(24, "doubles", 970_000, grade="S", plate="MG") == 364.00
    assert chart_pumbility(17, "singles", 920_000, grade="AA", plate="FG") == 299.64
    assert chart_pumbility(22, "singles", 1_000_000, grade="SSS+", plate="PG") == 372.40
    assert chart_pumbility(10, "doubles", 900_000, grade="A+", plate="RG") == 243.00


def test_no_plate_and_guaranteed_pg():
    assert chart_pumbility(20, "singles", 995_000) == 352.50
    assert chart_pumbility(26, "singles", 995_000) == 420.00
    assert chart_pumbility(20, "singles", 1_000_000) == 357.20
    assert chart_pumbility(20, "singles", 991_195, grade="SSS") == 350.15


def test_grade_floors_and_multipliers():
    assert grade_from_score(1_000_000) == "SSS+"
    assert grade_from_score(995_000) == "SSS+"
    assert grade_from_score(994_999) == "SSS"
    assert grade_from_score(990_000) == "SSS"
    assert grade_from_score(985_000) == "SS+"
    assert grade_from_score(980_000) == "SS"
    assert grade_from_score(975_000) == "S+"
    assert grade_from_score(970_000) == "S"
    assert grade_from_score(960_000) == "AAA+"
    assert grade_from_score(950_000) == "AAA"
    assert grade_from_score(940_000) == "AA+"
    assert grade_from_score(920_000) == "AA"
    assert grade_from_score(900_000) == "A+"
    assert grade_from_score(800_000) == "A"
    assert grade_from_score(700_000) == "B"
    assert grade_from_score(600_000) == "C"
    assert grade_from_score(500_000) == "D"
    assert grade_from_score(499_999) == "F"

    assert grade_multiplier("AA", "doubles") == 1.37
    assert grade_multiplier("AA", "singles") == 1.36
    assert grade_multiplier("AA+", "doubles") == 1.39
    assert grade_multiplier("AA+", "singles") == 1.39
    assert grade_multiplier("F", "doubles") == 1.00
    assert grade_multiplier("F", "singles") == 0.90


def test_invalid_inputs():
    with pytest.raises(ValueError):
        effective_level(20, "coop")
    with pytest.raises(ValueError):
        grade_multiplier("Z", "singles")
