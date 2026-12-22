from fastapi import FastAPI

from app import __version__
from app.core.config import Settings, get_settings


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the FastAPI application. Run with: uvicorn app.main:create_app --factory"""
    settings = settings or get_settings()

    app = FastAPI(
        title=settings.app_name,
        version=__version__,
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
        redoc_url=None,
    )
    app.state.settings = settings

    @app.get("/healthz", tags=["system"])
    async def healthz() -> dict[str, str]:
        """Liveness check: the process is up and serving requests."""
        return {"status": "ok", "environment": settings.app_env}

    return app
