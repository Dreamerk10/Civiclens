from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", extra="ignore")

    app_name: str = "CivicLens API"
    # PostgreSQL in production; SQLite keeps local demos zero-setup.
    database_url: str = "sqlite:///./civiclens.db"
    secret_key: str = "change-me-in-production-please-use-a-long-random-string"
    access_token_minutes: int = 60 * 24 * 7

    upload_dir: Path = BASE_DIR / "uploads"
    max_upload_mb: int = 8

    # AI model artifacts produced by `python -m ml.train` (ONNX, served with onnxruntime)
    model_path: Path = BASE_DIR / "model" / "model.onnx"
    labels_path: Path = BASE_DIR / "model" / "labels.json"
    # Below this confidence the report goes to the triage desk for a human.
    min_confidence: float = 0.55

    # Escalation
    escalation_interval_seconds: int = 60
    manual_escalation_cooldown_minutes: int = 60

    cors_origins: str = "*"
    seed_demo_data: bool = True

    # Real-time email notifications (optional; disabled when smtp_host is empty)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "noreply@civiclens.app"
    smtp_tls: bool = True
    smtp_use_ssl: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
