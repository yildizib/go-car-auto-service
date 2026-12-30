"""Turn raw OCR lines into a single candidate for one intake field.

Pure functions: no I/O, no logging. Every returned value is built only from
`[A-Z0-9]` characters, so whatever the recognizer produced (control
characters, bidi marks, text that looks like an instruction) never reaches the
caller as anything but a plain identifier.
"""

import re
from dataclasses import dataclass

Line = tuple[str, float]

TURKISH_PLATE = re.compile(r"^(0[1-9]|[1-7]\d|8[01])[A-Z]{1,3}\d{2,4}$")
FREE_PLATE_MIN = 4
FREE_PLATE_MAX = 10
FREE_PLATE_FACTOR = 0.7
VIN_LENGTH = 17
VIN_ALPHABET = re.compile(r"^[A-HJ-NPR-Z0-9]{17}$")
VIN_REPAIRS = str.maketrans({"O": "0", "I": "1", "Q": "0"})
ODOMETER_MAX_DIGITS = 7
DIGIT_SEPARATORS = re.compile(r"(?<=\d)[ .,](?=\d)")
NOT_ALNUM = re.compile(r"[^A-Z0-9]")


@dataclass(frozen=True)
class Candidate:
    value: str
    confidence: float


def _alnum(text: str) -> str:
    # Python upper-cases `ı` to `I` but leaves `İ`; fold both before filtering.
    return NOT_ALNUM.sub("", text.replace("İ", "I").upper())


def parse_plate(lines: list[Line]) -> Candidate | None:
    turkish: Candidate | None = None
    free: Candidate | None = None
    for text, score in lines:
        value = _alnum(text)
        if value.startswith("TR") and TURKISH_PLATE.match(value[2:]):
            value = value[2:]
        if TURKISH_PLATE.match(value):
            if turkish is None or score > turkish.confidence:
                turkish = Candidate(value, score)
        elif FREE_PLATE_MIN <= len(value) <= FREE_PLATE_MAX:
            better = (
                free is None
                or len(value) > len(free.value)
                or (len(value) == len(free.value) and score * FREE_PLATE_FACTOR > free.confidence)
            )
            if better:
                free = Candidate(value, score * FREE_PLATE_FACTOR)
    return turkish or _joined_turkish_plate(lines) or free


def _joined_turkish_plate(lines: list[Line]) -> Candidate | None:
    # Recognizers often return `34`, `ABC`, `123` as separate boxes; try
    # neighbouring pairs and triples in reading order.
    for size in (2, 3):
        for start in range(len(lines) - size + 1):
            window = lines[start : start + size]
            value = _alnum("".join(text for text, _ in window))
            if TURKISH_PLATE.match(value):
                return Candidate(value, min(score for _, score in window))
    return None


def parse_vin(lines: list[Line]) -> Candidate | None:
    best: Candidate | None = None
    for text, score in lines:
        value = _alnum(text).translate(VIN_REPAIRS)
        if len(value) == VIN_LENGTH and VIN_ALPHABET.match(value):
            if best is None or score > best.confidence:
                best = Candidate(value, score)
    return best


def parse_odometer(lines: list[Line]) -> Candidate | None:
    best: Candidate | None = None
    for text, score in lines:
        joined = DIGIT_SEPARATORS.sub("", text)
        for run in re.findall(r"\d+", joined):
            longer = best is None or len(run) > len(best.value)
            tie = best is not None and len(run) == len(best.value) and score > best.confidence
            if longer or tie:
                best = Candidate(run, score)
    if best is None or len(best.value) > ODOMETER_MAX_DIGITS:
        return None
    return best


def parse(field: str, lines: list[Line]) -> Candidate | None:
    if field == "plate":
        return parse_plate(lines)
    if field == "vin":
        return parse_vin(lines)
    if field == "odometer":
        return parse_odometer(lines)
    return None
