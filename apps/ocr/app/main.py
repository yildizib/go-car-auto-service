"""OCR service stub. Slice 4 replaces the body of `ocr` with PaddleOCR."""

from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field

app = FastAPI(title="Go Electric OCR", version="0.0.0")


class OcrRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    asset_id: str = Field(alias="assetId", min_length=1)
    field: Literal["plate", "vin", "odometer"]


class OcrResponse(BaseModel):
    candidate: str | None = None
    confidence: float | None = None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/ocr")
def ocr(_request: OcrRequest) -> OcrResponse:
    return OcrResponse()
