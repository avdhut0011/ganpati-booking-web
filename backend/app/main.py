from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from app.config import settings
from app.database import engine
from app.upgrade import upgrade, version, MIGRATIONS
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError, IntegrityError
from fastapi.responses import JSONResponse
from app.services import backup
from contextlib import asynccontextmanager
from threading import Event, Thread
from app.routers import bookings, admin as admin_router, stalls, setup
from app.routers import files, operations, dashboard
from pathlib import Path
import os
import sys

@asynccontextmanager
async def lifespan(app):
    stop = Event()
    if settings.AUTO_BACKUP:
        thread = Thread(target=backup.worker, args=(stop,), daemon=True, name="daily-backup")
        thread.start()
    try:
        yield
    finally:
        stop.set()
        if settings.AUTO_BACKUP:
            thread.join(timeout=5)


app = FastAPI(title=settings.APP_TITLE, version="1.0.0", lifespan=lifespan,
              openapi_url=None if settings.PRODUCTION else "/openapi.json")

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

# Create DB tables
upgrade(engine)

@app.exception_handler(IntegrityError)
async def database_conflict(request, exc):
    code = getattr(exc.orig, "pgcode", None)
    sqlite_code = getattr(exc.orig, "sqlite_errorname", None)
    if code == "23505" or sqlite_code in {"SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_PRIMARYKEY"}:
        return JSONResponse(status_code=409, content={"detail": "Record already exists. Refresh before retrying."})
    raise exc


@app.get("/api/health/live", include_in_schema=False)
def live():
    return {"status": "ok"}


@app.get("/api/health/ready", include_in_schema=False)
def ready():
    try:
        with engine.connect() as conn:
            if version(conn) != len(MIGRATIONS):
                raise RuntimeError("Schema pending")
            conn.execute(text("SELECT statue_key FROM bookings LIMIT 1"))
        for directory in (settings.PHOTOS_DIR, settings.PDFS_DIR):
            if not Path(directory).is_dir() or not os.access(directory, os.W_OK):
                raise RuntimeError("Storage unavailable")
    except (SQLAlchemyError, RuntimeError, OSError):
        raise HTTPException(503, "Service not ready")
    return {"status": "ready", "schema": len(MIGRATIONS)}


app.include_router(dashboard.router)
app.include_router(files.router)
app.include_router(operations.router)

# Include Routers
app.include_router(bookings.router)
app.include_router(admin_router.router)
app.include_router(stalls.router)
app.include_router(setup.router)

# Locate React Dist directory (supporting PyInstaller sys._MEIPASS)
if hasattr(sys, '_MEIPASS'):
    frontend_dist = os.path.join(sys._MEIPASS, 'frontend_dist')
else:
    frontend_dist = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'frontend', 'dist'))

if os.path.exists(frontend_dist):
    app.mount("/assets", StaticFiles(directory=os.path.join(frontend_dist, "assets")), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        # Prevent API routes from falling through to HTML index
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        root = Path(frontend_dist).resolve()
        file_path = (root / full_path).resolve()
        if not file_path.is_relative_to(root) or full_path.startswith("uploads/"):
            raise HTTPException(404, "File not found")
        if full_path and file_path.is_file():
            return FileResponse(file_path)
        return FileResponse(os.path.join(frontend_dist, "index.html"))
else:
    @app.get("/")
    def root():
        return {"message": "गणपती बाप्पा मोरया! 🌺 API is running."}
