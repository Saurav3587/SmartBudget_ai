import os
from datetime import datetime, timedelta, timezone

import bcrypt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import JWTError, jwt

load_dotenv()

SECRET_KEY = os.getenv("SECRET_KEY", "").strip()
if not SECRET_KEY:
    raise RuntimeError(
        "SECRET_KEY is not set. Add a long random value to backend/.env, "
        "e.g. python -c \"import secrets; print(secrets.token_urlsafe(64))\""
    )

ALGORITHM = os.getenv("ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", 60))

security_scheme = HTTPBearer()
security_scheme_optional = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    pwd_bytes = password.encode("utf-8")[:72]
    return bcrypt.hashpw(pwd_bytes, bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        pwd_bytes = plain_password.encode("utf-8")[:72]
        return bcrypt.checkpw(pwd_bytes, hashed_password.encode("utf-8"))
    except Exception:
        return False


def create_access_token(data: dict, expires_minutes: int | None = None) -> str:
    payload = data.copy()
    minutes = expires_minutes if expires_minutes and expires_minutes > 0 else ACCESS_TOKEN_EXPIRE_MINUTES
    payload["exp"] = datetime.now(timezone.utc) + timedelta(minutes=minutes)
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def _demo_identity() -> dict:
    return {
        "user_id": "demo_guest",
        "email": "demo@kuberix.ai",
        "is_demo": True,
    }


def _demo_mode_enabled() -> bool:
    # Off by default. Set ENABLE_DEMO_MODE=true explicitly for local demos only.
    return os.getenv("ENABLE_DEMO_MODE", "").strip().lower() in ("1", "true", "yes")


def _is_demo_token(token: str) -> bool:
    if not _demo_mode_enabled():
        return False
    return token in ("demo_guest_token", "demo-token", "demo_live_token") or token.startswith("demo_")


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security_scheme)
) -> dict:
    if _is_demo_token(credentials.credentials):
        return _demo_identity()

    try:
        payload = jwt.decode(
            credentials.credentials,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        # SmartBudget user IDs are strings such as SBABC1234.
        user_id = payload.get("sub")
        if not isinstance(user_id, str) or not user_id.strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid authentication token"
            )

        return {
            "user_id": user_id,
            "email": payload.get("email"),
            "phone": payload.get("phone"),
            "is_demo": False,
        }

    except HTTPException:
        raise
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token"
        )


def get_optional_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme_optional)
) -> dict:
    if not credentials or not credentials.credentials:
        if _demo_mode_enabled():
            return _demo_identity()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required"
        )
    try:
        return get_current_user(credentials)
    except Exception:
        if _demo_mode_enabled():
            return _demo_identity()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token"
        )
