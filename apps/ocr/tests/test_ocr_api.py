import io
import logging

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from app.engine import Line
from app.main import app, get_engine


class FakeEngine:
    def __init__(self, lines: list[Line]) -> None:
        self.lines = lines
        self.calls = 0

    def read(self, image_bytes: bytes) -> list[Line]:
        self.calls += 1
        return self.lines


def png_bytes(size: tuple[int, int] = (64, 32)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, "white").save(buffer, "PNG")
    return buffer.getvalue()


def post(client: TestClient, field: str = "plate", content: bytes | None = None):
    return client.post(
        "/ocr",
        data={"field": field},
        files={"file": ("scan.png", content if content is not None else png_bytes(), "image/png")},
    )


@pytest.fixture
def client():
    with_engine = TestClient(app)
    yield with_engine
    app.dependency_overrides.clear()


def use(engine: FakeEngine) -> None:
    app.dependency_overrides[get_engine] = lambda: engine


def test_returns_candidate_for_plate(client: TestClient) -> None:
    use(FakeEngine([("34 abc 123", 0.91)]))
    response = post(client)
    assert response.status_code == 200
    assert response.json() == {"candidate": "34ABC123", "confidence": 0.91}


def test_returns_null_candidate_when_nothing_found(client: TestClient) -> None:
    use(FakeEngine([]))
    response = post(client, "odometer")
    assert response.status_code == 200
    assert response.json() == {"candidate": None, "confidence": None}


def test_rejects_unknown_field_422(client: TestClient) -> None:
    engine = FakeEngine([("34ABC123", 0.9)])
    use(engine)
    assert post(client, "colour").status_code == 422
    assert engine.calls == 0


def test_rejects_undecodable_bytes_422_invalid_image(client: TestClient) -> None:
    engine = FakeEngine([("34ABC123", 0.9)])
    use(engine)
    response = post(client, content=b"not an image")
    assert response.status_code == 422
    assert response.json() == {"code": "invalid_image"}
    assert engine.calls == 0


def test_rejects_empty_file_422_invalid_image(client: TestClient) -> None:
    use(FakeEngine([]))
    response = post(client, content=b"")
    assert response.status_code == 422
    assert response.json() == {"code": "invalid_image"}


def test_rejects_over_limit_422_too_large(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OCR_MAX_BYTES", "100")
    engine = FakeEngine([])
    use(engine)
    response = post(client, content=png_bytes((200, 200)) + b"0" * 200)
    assert response.status_code == 422
    assert response.json() == {"code": "too_large"}
    assert engine.calls == 0


def test_health_is_503_until_engine_ready(client: TestClient) -> None:
    assert client.get("/health").status_code == 503
    use(FakeEngine([]))
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_never_logs_recognized_text(client: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    use(FakeEngine([("34ABC123", 0.9)]))
    with caplog.at_level(logging.DEBUG):
        assert post(client).status_code == 200
    assert "34ABC123" not in caplog.text
    assert "34 ABC 123" not in caplog.text


@pytest.mark.models
def test_real_models_read_a_rendered_plate(client: TestClient) -> None:
    from app.engine import RapidEngine

    image = Image.new("RGB", (640, 200), "white")
    ImageDraw.Draw(image).text((40, 40), "34 ABC 123", fill="black", font=ImageFont.load_default(size=110))
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    engine = RapidEngine()
    app.dependency_overrides[get_engine] = lambda: engine
    response = post(client, content=buffer.getvalue())
    assert response.status_code == 200
    assert response.json()["candidate"] == "34ABC123"
