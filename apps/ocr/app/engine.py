"""Text recognition on a decoded image.

The models ship inside the `rapidocr` wheel (PP-OCR detection and recognition
in ONNX), so nothing is downloaded at build or run time.
"""

import io
from typing import Protocol

import numpy as np
from PIL import Image

from app.parsers import Line

__all__ = ["Engine", "Line", "RapidEngine", "reading_order"]


class Engine(Protocol):
    def read(self, image_bytes: bytes) -> list[Line]: ...


def reading_order(boxes: list[list[list[float]]], lines: list[Line]) -> list[Line]:
    """Sort recognized boxes top-to-bottom, then left-to-right within a row."""
    if not lines:
        return []
    tops = [min(point[1] for point in box) for box in boxes]
    bottoms = [max(point[1] for point in box) for box in boxes]
    lefts = [min(point[0] for point in box) for box in boxes]
    order = sorted(range(len(lines)), key=lambda i: (tops[i] + bottoms[i]) / 2)
    rows: list[list[int]] = []
    for index in order:
        centre = (tops[index] + bottoms[index]) / 2
        height = bottoms[index] - tops[index]
        if rows:
            last = rows[-1][0]
            last_centre = (tops[last] + bottoms[last]) / 2
            if abs(centre - last_centre) <= height / 2:
                rows[-1].append(index)
                continue
        rows.append([index])
    return [lines[i] for row in rows for i in sorted(row, key=lambda i: lefts[i])]


class RapidEngine:
    """RapidOCR over ONNX Runtime on CPU. Created once, shared by all requests."""

    def __init__(self) -> None:
        from rapidocr import RapidOCR

        self._ocr = RapidOCR(params={"Global.use_cls": False, "Global.log_level": "warning"})

    def read(self, image_bytes: bytes) -> list[Line]:
        with Image.open(io.BytesIO(image_bytes)) as image:
            pixels = np.asarray(image.convert("RGB"))
        result = self._ocr(pixels)
        if result.txts is None or result.boxes is None:
            return []
        lines = [(text, float(score)) for text, score in zip(result.txts, result.scores, strict=True)]
        return reading_order([box.tolist() for box in result.boxes], lines)
