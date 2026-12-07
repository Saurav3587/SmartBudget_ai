import os
import ssl
import urllib.parse
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker

_BACKEND_ENV = Path(__file__).resolve().parents[1] / ".env"
if _BACKEND_ENV.exists():
    load_dotenv(_BACKEND_ENV)
else:
    load_dotenv()


def _prepare_database_config(raw_url: str) -> tuple[str, dict]:
    """Normalize MySQL/TiDB Cloud/PostgreSQL URLs and attach TLS settings when needed."""
    url = (raw_url or "sqlite:///./smartbudget.db").strip()
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql://", 1)
    elif url.startswith("mysql://"):
        url = url.replace("mysql://", "mysql+pymysql://", 1)

    if url.startswith("sqlite"):
        return url, {"connect_args": {"check_same_thread": False}}

    parsed = urllib.parse.urlsplit(url)
    query_pairs = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
    ssl_param_names = {"ssl-mode", "ssl_mode", "ssl_ca", "ssl_verify_cert", "ssl_verify_identity"}

    needs_tls = "tidbcloud.com" in (parsed.hostname or "").lower()
    ca_path = os.getenv("DATABASE_SSL_CA", "").strip()

    filtered_query = []
    for k, v in query_pairs:
        kl = k.lower()
        if kl in ssl_param_names:
            if kl == "ssl_ca" and v and Path(v).exists():
                ca_path = v
            elif kl in ("ssl-mode", "ssl_mode", "ssl_verify_cert", "ssl_verify_identity"):
                if v.lower() not in ("disabled", "false", "0", "no"):
                    needs_tls = True
        else:
            filtered_query.append((k, v))

    clean_url = urllib.parse.urlunsplit((
        parsed.scheme,
        parsed.netloc,
        parsed.path,
        urllib.parse.urlencode(filtered_query),
        parsed.fragment,
    ))

    kwargs: dict = {
        "pool_pre_ping": True,
        "pool_recycle": 280,
    }

    if url.startswith("mysql+pymysql") and (needs_tls or ca_path):
        if not ca_path:
            for candidate in (
                "/etc/ssl/certs/ca-certificates.crt",
                "/etc/pki/tls/certs/ca-bundle.crt",
                "/etc/ssl/cert.pem",
            ):
                if Path(candidate).exists():
                    ca_path = candidate
                    break
        ctx = ssl.create_default_context(cafile=ca_path if ca_path and Path(ca_path).exists() else None)
        kwargs["connect_args"] = {"ssl": ctx}

    return clean_url, kwargs


def _ensure_mysql_database_exists(clean_url: str, kwargs: dict) -> None:
    """Auto-create the target MySQL/TiDB schema if it does not exist yet."""
    if not clean_url.startswith("mysql+pymysql"):
        return
    parsed = urllib.parse.urlsplit(clean_url)
    db_name = parsed.path.lstrip("/")
    if not db_name or not db_name.replace("_", "").replace("-", "").isalnum():
        return
    server_url = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, "/", parsed.query, ""))
    tmp_engine = create_engine(server_url, **kwargs)
    try:
        with tmp_engine.connect() as conn:
            conn.execute(text(f"CREATE DATABASE IF NOT EXISTS `{db_name}`"))
            conn.commit()
    except Exception:
        pass
    finally:
        tmp_engine.dispose()


DATABASE_URL, engine_kwargs = _prepare_database_config(os.getenv("DATABASE_URL", "sqlite:///./smartbudget.db"))
_ensure_mysql_database_exists(DATABASE_URL, engine_kwargs)

engine = create_engine(
    DATABASE_URL,
    **engine_kwargs
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()


def ensure_user_schema():
    """Safely add phone login/signup column and make email nullable on existing databases."""
    inspector = inspect(engine)
    if "users" not in inspector.get_table_names():
        return

    columns = {col["name"]: col for col in inspector.get_columns("users")}
    dialect = engine.dialect.name

    with engine.begin() as conn:
        if "phone" not in columns:
            if dialect == "sqlite":
                conn.execute(text("ALTER TABLE users ADD COLUMN phone VARCHAR(20)"))
                conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_phone ON users (phone)"))
            else:
                conn.execute(text("ALTER TABLE users ADD COLUMN phone VARCHAR(20) NULL"))
                conn.execute(text("CREATE UNIQUE INDEX ix_users_phone ON users (phone)"))

        if "profile_photo" not in columns:
            if dialect == "sqlite":
                conn.execute(text("ALTER TABLE users ADD COLUMN profile_photo TEXT"))
            else:
                conn.execute(text("ALTER TABLE users ADD COLUMN profile_photo MEDIUMTEXT NULL"))

        if dialect == "mysql" and "email" in columns and not columns["email"].get("nullable", True):
            conn.execute(text("ALTER TABLE users MODIFY COLUMN email VARCHAR(150) NULL"))


def get_db():
    db = SessionLocal()

    try:
        yield db
    finally:
        db.close()