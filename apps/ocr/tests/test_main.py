from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_ok() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ocr_stub_returns_no_candidate() -> None:
    response = client.post("/ocr", json={"assetId": "a", "field": "plate"})
    assert response.status_code == 200
    assert response.json() == {"candidate": None, "confidence": None}


def test_ocr_rejects_unknown_field() -> None:
    response = client.post("/ocr", json={"assetId": "a", "field": "colour"})
    assert response.status_code == 422
