"""Main FastAPI entry point for Twiggy Genie.

Serves:
- /api/*    REST Commerce, Auth, Eval Token, Streaming Agent, Group Orders, Live SSE Tracking
- /mcp      Official MCP Streamable HTTP Server (authenticated per user via Bearer token)
- /health   Healthcheck endpoint
- /         Built React frontend (when frontend/dist exists)
"""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import ROOT_DIR, get_settings
from .db import init_db
from .mcp_server import build_mcp_asgi_app, mcp as mcp_instance
from .routers import agent as agent_router
from .routers import auth as auth_router
from .routers import commerce as commerce_router
from .seed import seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    try:
        summary = seed_database()
        print(f"[Twiggy Genie] DB ready: {summary}")
    except Exception as e:
        print(f"[Twiggy Genie] Seed warning: {e}")

    async with mcp_instance.session_manager.run():
        yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Twiggy Genie API & MCP Server",
        version="1.0.0",
        description="Safe AI food-ordering commerce backend, remote MCP server (/mcp), and Genie agent.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list if "*" not in settings.cors_origin_list else ["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth_router.router)
    app.include_router(commerce_router.router)
    app.include_router(agent_router.router)

    @app.get("/health")
    def health():
        return {"status": "ok", "service": "twiggy-genie", "mcp_endpoint": "/mcp"}

    # Normalize /mcp (no trailing slash) to /mcp/ so MCP clients never hit a 307 POST redirect.
    @app.middleware("http")
    async def normalize_mcp_path(request, call_next):
        if request.url.path == "/mcp":
            scope = request.scope
            scope["path"] = "/mcp/"
            if "raw_path" in scope:
                scope["raw_path"] = b"/mcp/"
        return await call_next(request)

    # Mount authenticated Streamable HTTP MCP Server at /mcp
    app.mount("/mcp", build_mcp_asgi_app())

    # Serve built React SPA if present
    frontend_dist = ROOT_DIR / "frontend" / "dist"
    if frontend_dist.exists():
        assets_dir = frontend_dist / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}")
        async def serve_spa(full_path: str):
            if full_path.startswith(("api/", "mcp", "health", "docs", "openapi.json")):
                return JSONResponse({"detail": "Not found"}, status_code=404)
            candidate = frontend_dist / full_path
            if full_path and candidate.is_file():
                return FileResponse(str(candidate))
            return FileResponse(str(frontend_dist / "index.html"))

    return app


app = create_app()
