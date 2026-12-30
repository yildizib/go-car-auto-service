import pytest

from app.parsers import Candidate, parse, parse_odometer, parse_plate, parse_vin


def test_turkish_plate_with_spaces_and_dashes_is_normalized() -> None:
    assert parse_plate([("34 abc 123", 0.9)]) == Candidate("34ABC123", 0.9)
    assert parse_plate([("34-ABC-123", 0.8)]) == Candidate("34ABC123", 0.8)


def test_turkish_plate_handles_dotted_and_dotless_i() -> None:
    result = parse_plate([("34 ıİ 123", 0.9)])
    assert result == Candidate("34II123", 0.9)


def test_turkish_pattern_beats_longer_noise_token() -> None:
    lines = [("XXXXXXXXXXXX", 0.95), ("34ABC123", 0.8)]
    assert parse_plate(lines) == Candidate("34ABC123", 0.8)


def test_turkish_plate_split_across_lines_is_joined_in_order() -> None:
    lines = [("34", 0.99), ("ABC", 0.97), ("123", 0.98)]
    assert parse_plate(lines) == Candidate("34ABC123", 0.97)


def test_foreign_plate_returns_longest_alnum_token_with_reduced_confidence() -> None:
    result = parse_plate([("B", 0.9), ("AB-CD 1234", 0.8)])
    assert result is not None
    assert result.value == "ABCD1234"
    assert result.confidence <= 0.7 * 0.8 + 1e-9


@pytest.mark.parametrize("text", ["00ABC12", "82ABC12"])
def test_plate_province_out_of_range_is_not_a_turkish_match(text: str) -> None:
    result = parse_plate([(text, 0.9)])
    assert result is not None
    assert result.value == text
    assert result.confidence <= 0.7 * 0.9 + 1e-9


def test_plate_too_short_is_none() -> None:
    assert parse_plate([("A1", 0.9)]) is None


def test_vin_repairs_o_i_q() -> None:
    result = parse_vin([("1HGCM82633AO04352", 0.9)])
    assert result == Candidate("1HGCM82633A004352", 0.9)
    assert result is not None and len(result.value) == 17
    repaired = parse_vin([("1HGCM8263IAQ04352", 0.9)])
    assert repaired == Candidate("1HGCM82631A004352", 0.9)


def test_vin_wrong_length_returns_none() -> None:
    assert parse_vin([("1HGCM82633A00435", 0.9)]) is None
    assert parse_vin([("1HGCM82633A0043521", 0.9)]) is None


def test_odometer_longest_digit_run_ignores_separators_and_units() -> None:
    assert parse_odometer([("123.456 km", 0.9)]) == Candidate("123456", 0.9)
    assert parse_odometer([("98 765 mi", 0.8)]) == Candidate("98765", 0.8)


def test_odometer_more_than_seven_digits_returns_none() -> None:
    assert parse_odometer([("12345678", 0.9)]) is None


def test_no_lines_returns_none_for_every_field() -> None:
    for field in ("plate", "vin", "odometer"):
        assert parse(field, []) is None


def test_control_characters_are_dropped() -> None:
    assert parse_plate([("34\x00AB\u202eC\n123", 0.9)]) == Candidate("34ABC123", 0.9)


def test_unknown_field_is_none() -> None:
    assert parse("colour", [("34ABC123", 0.9)]) is None
