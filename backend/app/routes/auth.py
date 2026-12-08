import hashlib
import hmac
import re
import secrets
import string
from datetime import datetime, timedelta, timezone

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    status
)

from sqlalchemy.orm import Session

from ..database import get_db
from ..models import PasswordResetOTP, User
from ..schemas import (
    UserRegister,
    UserLogin,
    UserResponse,
    UserProfileUpdate,
    UserPhotoUpdate,
    UserPasswordUpdate,
    TokenResponse,
    ForgotPasswordRequest,
    ResetPasswordRequest,
)

from ..security import (
    SECRET_KEY,
    get_current_user,
    hash_password,
    verify_password,
    create_access_token
)
from ..services.email_service import (
    is_brevo_configured,
    send_password_reset_email,
)
from ..rate_limit import limiter


router = APIRouter(
    prefix="/api/auth",
    tags=["Authentication"]
)


def generate_user_id():
    alphabet = string.ascii_uppercase + string.digits
    random_part = "".join(secrets.choice(alphabet) for _ in range(8))
    return f"SB{random_part}"


def normalize_phone(raw: str | None) -> str | None:
    if raw is None:
        return None
    cleaned = re.sub(r"[\s\-()]+", "", raw.strip())
    if not cleaned:
        return None
    if not re.fullmatch(r"\+?\d{10,15}", cleaned):
        raise HTTPException(
            status_code=400,
            detail="Enter a valid phone number (10 to 15 digits)"
        )
    return cleaned


def _find_user_by_identifier(db: Session, identifier: str) -> User | None:
    ident = (identifier or "").strip()
    if not ident:
        raise HTTPException(
            status_code=400,
            detail="Please enter your email ID or phone number",
        )
    if "@" in ident:
        return db.query(User).filter(User.email == ident.lower()).first()
    normalized_phone = normalize_phone(ident)
    if not normalized_phone:
        return None
    return db.query(User).filter(User.phone == normalized_phone).first()


def _mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    if not domain:
        return "***"
    prefix = local[:2] if len(local) > 2 else local[:1]
    return f"{prefix}***@{domain}"


def _hash_reset_otp(user_id: str, otp: str) -> str:
    msg = f"{user_id}:{otp.strip()}".encode("utf-8")
    return hmac.new(SECRET_KEY.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def _naive_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED
)
@limiter.limit("5/minute")
def register(
    request: Request,
    user: UserRegister,
    db: Session = Depends(get_db)
):
    normalized_email = user.email.strip().lower()
    normalized_phone = normalize_phone(user.phone)
    cleaned_name = user.name.strip()

    if not cleaned_name:
        raise HTTPException(
            status_code=400,
            detail="Name is required"
        )

    if not normalized_phone:
        raise HTTPException(
            status_code=400,
            detail="Phone number is required"
        )

    existing_email = db.query(User).filter(
        User.email == normalized_email
    ).first()
    if existing_email:
        raise HTTPException(
            status_code=400,
            detail="Email is already registered"
        )

    existing_phone = db.query(User).filter(
        User.phone == normalized_phone
    ).first()
    if existing_phone:
        raise HTTPException(
            status_code=400,
            detail="Phone number is already registered"
        )

    # Generate a unique SmartBudget ID
    while True:
        new_user_id = generate_user_id()

        existing_id = db.query(User).filter(
            User.user_id == new_user_id
        ).first()

        if not existing_id:
            break

    new_user = User(
        user_id=new_user_id,
        name=cleaned_name,
        email=normalized_email,
        phone=normalized_phone,
        password_hash=hash_password(
            user.password
        )
    )

    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    token = create_access_token(
        {
            "sub": new_user.user_id,
            "email": new_user.email,
            "phone": new_user.phone,
        }
    )

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": new_user
    }


@router.post(
    "/login",
    response_model=TokenResponse
)
@limiter.limit("5/minute")
def login(
    request: Request,
    credentials: UserLogin,
    db: Session = Depends(get_db)
):
    user = None

    if credentials.email:
        normalized_email = credentials.email.strip().lower()
        user = db.query(User).filter(User.email == normalized_email).first()
    elif credentials.phone:
        normalized_phone = normalize_phone(credentials.phone)
        if normalized_phone:
            user = db.query(User).filter(User.phone == normalized_phone).first()
    elif credentials.identifier:
        user = _find_user_by_identifier(db, credentials.identifier)
    else:
        raise HTTPException(
            status_code=400,
            detail="Please enter your email address or phone number"
        )

    if not user:
        raise HTTPException(
            status_code=401,
            detail="Invalid credentials"
        )

    if not verify_password(
        credentials.password,
        user.password_hash
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid credentials"
        )

    expires_minutes = 60 * 24 * 30 if credentials.remember_me else None
    token = create_access_token(
        {
            "sub": user.user_id,
            "email": user.email,
            "phone": user.phone,
        },
        expires_minutes=expires_minutes,
    )

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user
    }


@router.get(
    "/me",
    response_model=UserResponse
)
def get_me(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    if current_user.get("is_demo"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Demo session is not a registered account"
        )

    user = db.query(User).filter(
        User.user_id == current_user["user_id"]
    ).first()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account not found"
        )

    return user


@router.put(
    "/profile",
    response_model=UserResponse
)
def update_profile(
    profile: UserProfileUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    if current_user.get("is_demo"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required"
        )

    user = db.query(User).filter(
        User.user_id == current_user["user_id"]
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")

    cleaned_name = profile.name.strip()
    if not cleaned_name:
        raise HTTPException(status_code=400, detail="Name is required")

    normalized_email = profile.email.strip().lower()
    normalized_phone = normalize_phone(profile.phone)

    if db.query(User).filter(User.email == normalized_email, User.user_id != user.user_id).first():
        raise HTTPException(status_code=400, detail="Email is already registered to another account")

    if db.query(User).filter(User.phone == normalized_phone, User.user_id != user.user_id).first():
        raise HTTPException(status_code=400, detail="Phone number is already registered to another account")

    user.name = cleaned_name
    user.email = normalized_email
    user.phone = normalized_phone
    db.commit()
    db.refresh(user)
    return user


@router.put("/password")
def update_password(
    payload: UserPasswordUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    if current_user.get("is_demo"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required"
        )

    user = db.query(User).filter(
        User.user_id == current_user["user_id"]
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")

    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"message": "Password updated successfully"}


@router.put(
    "/profile-photo",
    response_model=UserResponse
)
def update_profile_photo(
    payload: UserPhotoUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    if current_user.get("is_demo"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required"
        )

    user = db.query(User).filter(
        User.user_id == current_user["user_id"]
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")

    user.profile_photo = payload.profile_photo
    db.commit()
    db.refresh(user)
    return user


@router.delete(
    "/profile-photo",
    response_model=UserResponse
)
def remove_profile_photo(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    if current_user.get("is_demo"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required"
        )

    user = db.query(User).filter(
        User.user_id == current_user["user_id"]
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")

    user.profile_photo = None
    db.commit()
    db.refresh(user)
    return user


@router.post("/forgot-password")
@limiter.limit("3/minute")
def forgot_password(
    request: Request,
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
):
    if not is_brevo_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email reset service is not configured yet. Set BREVO_API_KEY and BREVO_SENDER_EMAIL.",
        )

    user = _find_user_by_identifier(db, payload.identifier)
    if not user or not user.email:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found matching that email ID or phone number",
        )

    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    latest_otp = (
        db.query(PasswordResetOTP)
        .filter(
            PasswordResetOTP.user_id == user.user_id,
            PasswordResetOTP.used.is_(False),
        )
        .order_by(PasswordResetOTP.id.desc())
        .first()
    )
    if latest_otp is not None:
        created = _naive_utc(latest_otp.created_at)
        if created and (now_utc - created).total_seconds() < 45:
            wait_sec = max(1, int(45 - (now_utc - created).total_seconds()))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {wait_sec}s before requesting another reset code",
            )

    # Invalidate older active reset codes for this user
    db.query(PasswordResetOTP).filter(
        PasswordResetOTP.user_id == user.user_id,
        PasswordResetOTP.used.is_(False),
    ).update({"used": True}, synchronize_session=False)

    otp_code = "".join(secrets.choice("0123456789") for _ in range(6))
    reset_entry = PasswordResetOTP(
        user_id=user.user_id,
        email=user.email,
        otp_hash=_hash_reset_otp(user.user_id, otp_code),
        attempts=0,
        used=False,
        expires_at=now_utc + timedelta(minutes=10),
    )
    db.add(reset_entry)
    db.flush()

    try:
        send_password_reset_email(
            recipient_email=user.email,
            recipient_name=user.name,
            otp_code=otp_code,
        )
    except RuntimeError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    db.commit()
    return {
        "message": f"6-digit reset code sent to {_mask_email(user.email)}",
        "masked_email": _mask_email(user.email),
        "expires_in_minutes": 10,
    }


@router.post("/reset-password")
@limiter.limit("5/minute")
def reset_password(
    request: Request,
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
):
    user = _find_user_by_identifier(db, payload.identifier)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found matching that email ID or phone number",
        )

    otp_row = (
        db.query(PasswordResetOTP)
        .filter(
            PasswordResetOTP.user_id == user.user_id,
            PasswordResetOTP.used.is_(False),
        )
        .order_by(PasswordResetOTP.id.desc())
        .first()
    )
    if not otp_row:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active reset code found. Please request a new code.",
        )

    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    expires_at = _naive_utc(otp_row.expires_at)
    if expires_at and now_utc > expires_at:
        otp_row.used = True
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reset code has expired. Please request a new one.",
        )

    if otp_row.attempts >= 5:
        otp_row.used = True
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Too many incorrect attempts. Please request a new reset code.",
        )

    expected_hash = _hash_reset_otp(user.user_id, payload.otp)
    if not secrets.compare_digest(expected_hash, otp_row.otp_hash):
        otp_row.attempts += 1
        if otp_row.attempts >= 5:
            otp_row.used = True
        db.commit()
        remaining = max(0, 5 - otp_row.attempts)
        msg = (
            "Invalid reset code. Please request a new one."
            if remaining == 0
            else f"Invalid reset code ({remaining} attempts remaining)"
        )
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)

    user.password_hash = hash_password(payload.new_password)
    db.query(PasswordResetOTP).filter(
        PasswordResetOTP.user_id == user.user_id,
        PasswordResetOTP.used.is_(False),
    ).update({"used": True}, synchronize_session=False)
    db.commit()

    return {"message": "Password reset successfully. You can now sign in."}