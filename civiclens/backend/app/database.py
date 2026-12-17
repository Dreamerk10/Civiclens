from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import get_settings

settings = get_settings()

_connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=_connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def ensure_schema(target_engine: Engine) -> None:
    """Idempotently add new columns/indexes to existing SQLite/Postgres databases."""
    inspector = inspect(target_engine)
    tables = set(inspector.get_table_names())

    def add_missing(table: str, columns: list[tuple[str, str]]) -> None:
        if table not in tables:
            return
        existing = {c["name"] for c in inspector.get_columns(table)}
        with target_engine.begin() as conn:
            for col_name, ddl in columns:
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {ddl}"))

    add_missing(
        "users",
        [
            ("referral_code", "VARCHAR(16)"),
            ("referred_by_id", "INTEGER"),
            ("ward", "VARCHAR(80) NOT NULL DEFAULT 'Ward 9'"),
            ("city", "VARCHAR(80) NOT NULL DEFAULT 'Raipur'"),
            ("state", "VARCHAR(80) NOT NULL DEFAULT 'Chhattisgarh'"),
            ("segment", "VARCHAR(20) NOT NULL DEFAULT 'individual'"),
            ("org_name", "VARCHAR(120) NOT NULL DEFAULT ''"),
            ("points_balance", "INTEGER NOT NULL DEFAULT 0"),
            ("lifetime_points", "INTEGER NOT NULL DEFAULT 0"),
            ("fraud_strikes", "INTEGER NOT NULL DEFAULT 0"),
            ("is_flagged", "BOOLEAN NOT NULL DEFAULT 0"),
            ("public_anonymous", "BOOLEAN NOT NULL DEFAULT 0"),
        ],
    )
    add_missing(
        "reports",
        [
            ("image_sha256", "VARCHAR(64) NOT NULL DEFAULT ''"),
            ("image_dhash", "VARCHAR(16) NOT NULL DEFAULT ''"),
            ("after_image_path", "VARCHAR(255)"),
            ("is_duplicate", "BOOLEAN NOT NULL DEFAULT 0"),
            ("duplicate_of_id", "INTEGER"),
            ("ward", "VARCHAR(80) NOT NULL DEFAULT 'Ward 9'"),
            ("city", "VARCHAR(80) NOT NULL DEFAULT 'Raipur'"),
            ("state", "VARCHAR(80) NOT NULL DEFAULT 'Chhattisgarh'"),
        ],
    )

    if "users" in tables:
        with target_engine.begin() as conn:
            rows = conn.execute(text("SELECT id FROM users WHERE referral_code IS NULL OR referral_code = ''")).fetchall()
            for (uid,) in rows:
                conn.execute(
                    text("UPDATE users SET referral_code = :code WHERE id = :uid"),
                    {"code": f"CL{uid:04X}7A", "uid": uid},
                )
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_referral_code ON users(referral_code)"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
