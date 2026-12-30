"""Go Electric OCR service: one image in, one candidate out.

Stateless and offline. The service never stores an image, never logs an image
or recognized text, and has no media mount. The API server decides whether a
candidate is used; this service only reads text.
"""

import io
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

from app.engine import Engine, RapidEngine
from app.parsers import parse

DEFAULT_MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 40_000_000


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    application.state.engine = RapidEngine()
    yield


app = FastAPI(title="Go Electric OCR", version="0.1.0", lifespan=lifespan)
app.state.engine = None


def get_engine() -> Engine:
    engine: Engine | None = app.state.engine
    if engine is None:
        raise HTTPException(status_code=503, detail="engine not ready")
    return engine


class OcrResponse(BaseModel):
    candidate: str | None = None
    confidence: float | None = None


def max_bytes() -> int:
    return int(os.environ.get("OCR_MAX_BYTES", DEFAULT_MAX_BYTES))


def decodable(data: bytes) -> bool:
    try:
        with Image.open(io.BytesIO(data)) as image:
            width, height = image.size
            if width * height > MAX_PIXELS:
                return False
            image.verify()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return False
    return True


@app.get("/health")
def health(_engine: Annotated[Engine, Depends(get_engine)]) -> dict[str, str]:
    return {"status": "ok"}


@app.post("/ocr", response_model=OcrResponse)
def ocr(
    engine: Annotated[Engine, Depends(get_engine)],
    file: Annotated[UploadFile, File()],
    field: Annotated[Literal["plate", "vin", "odometer"], Form()],
) -> OcrResponse | JSONResponse:
    limit = max_bytes()
    data = file.file.read(limit + 1)
    if len(data) > limit:
        return JSONResponse({"code": "too_large"}, status_code=422)
    if not data or not decodable(data):
        return JSONResponse({"code": "invalid_image"}, status_code=422)
    found = parse(field, engine.read(data))
    if found is None:
        return OcrResponse()
    return OcrResponse(candidate=found.value, confidence=round(found.confidence, 4))
