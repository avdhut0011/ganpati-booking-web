import os
import secrets
from pydantic_settings import BaseSettings, SettingsConfigDict

_BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_ENV_PATH = os.path.join(_BASE_DIR, ".env")

class Settings(BaseSettings):
    DATABASE_URL: str = f"sqlite:///{os.path.join(_BASE_DIR, 'ganpati.db')}"
    BACKUP_DIR: str = os.path.join(_BASE_DIR, "backups")
    PRODUCTION: bool = False
    AUTO_BACKUP: bool = True
    PG_DUMP_PATH: str = "pg_dump"
    JWT_SECRET: str = ""
    SETUP_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 1440
    UPLOAD_DIR: str = os.path.join(_BASE_DIR, "static", "uploads")
    PHOTOS_DIR: str = os.path.join(_BASE_DIR, "static", "uploads", "photos")
    PDFS_DIR: str = os.path.join(_BASE_DIR, "static", "uploads", "pdfs")
    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://localhost:3000", "http://localhost:8000"]
    USE_CLOUD_STORAGE: bool = False
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    AWS_REGION: str = "ap-south-1"
    AWS_S3_BUCKET_NAME: str = ""
    AWS_S3_CUSTOM_DOMAIN: str = ""
    AWS_CLOUDFRONT_DOMAIN: str = ""
    APP_TITLE: str = "गणपती बाप्पा बुकिंग सिस्टीम"
    GEMINI_API_KEY: str = ""

    model_config = SettingsConfigDict(
        env_file=_ENV_PATH if os.path.exists(_ENV_PATH) else ".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )

settings = Settings()
# Never sign sessions with the former source-controlled defaults.
if len(settings.JWT_SECRET) < 32 or settings.JWT_SECRET in {
    "generate-a-64-character-random-hex-string-for-production",
    "ganpati-bappa-morya-super-secret-key-2026",
    "ganpati-super-secure-production-secret-2026",
}:
    if settings.PRODUCTION:
        raise RuntimeError("Production requires a private JWT_SECRET of at least 32 characters")
    settings.JWT_SECRET = secrets.token_urlsafe(48)

if settings.PRODUCTION:
    if not settings.CORS_ORIGINS or any(origin == "*" for origin in settings.CORS_ORIGINS):
        raise RuntimeError("Set explicit production CORS origins")
    if settings.USE_CLOUD_STORAGE and not settings.AWS_S3_BUCKET_NAME:
        raise RuntimeError("Cloud storage requires an S3 bucket")

# Create upload directories on import
os.makedirs(settings.PHOTOS_DIR, exist_ok=True)
os.makedirs(settings.PDFS_DIR, exist_ok=True)

