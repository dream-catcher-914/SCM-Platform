from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def test_healthz_reports_ok() -> None:
    client = TestClient(create_app(Settings(app_env="test")))

    response = client.get("/healthz")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "environment": "test"}
