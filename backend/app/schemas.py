import re
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, EmailStr, field_validator
from typing import Optional

# =========================
# AUTHENTICATION SCHEMAS
# =========================

def validate_password_complexity(v: str) -> str:
    if not re.search(r"[A-Za-z]", v):
        raise ValueError("Password must include at least one alphabet letter")
    if not re.search(r"\d", v):
        raise ValueError("Password must include at least one number")
    if not re.search(r"[^A-Za-z0-9\s]", v):
        raise ValueError("Password must include at least one special character")
    return v


class UserRegister(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    phone: str = Field(min_length=10, max_length=20)
    password: str = Field(min_length=8, max_length=12)

    @field_validator("password")
    @classmethod
    def check_password_complexity(cls, v: str) -> str:
        return validate_password_complexity(v)


class UserLogin(BaseModel):
    identifier: Optional[str] = Field(default=None, max_length=150)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(default=None, max_length=20)
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class UserResponse(BaseModel):
    user_id: str
    name: str
    email: Optional[EmailStr] = None
    phone: Optional[str] = None
    profile_photo: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class UserProfileUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    phone: str = Field(min_length=10, max_length=20)


class UserPhotoUpdate(BaseModel):
    profile_photo: Optional[str] = Field(default=None, max_length=1_500_000)

    @field_validator("profile_photo")
    @classmethod
    def validate_photo_data_url(cls, v: Optional[str]) -> Optional[str]:
        if v is None or not v.strip():
            return None
        cleaned = v.strip()
        if not re.fullmatch(
            r"data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+",
            cleaned,
        ):
            raise ValueError("Profile photo must be a valid base64 image")
        return cleaned


class UserPasswordUpdate(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=12)

    @field_validator("new_password")
    @classmethod
    def check_new_password_complexity(cls, v: str) -> str:
        return validate_password_complexity(v)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str
    user: UserResponse


class ForgotPasswordRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=150)


class ResetPasswordRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=150)
    otp: str = Field(min_length=6, max_length=6)
    new_password: str = Field(min_length=8, max_length=12)

    @field_validator("otp")
    @classmethod
    def check_otp_digits(cls, v: str) -> str:
        cleaned = v.strip()
        if not re.fullmatch(r"\d{6}", cleaned):
            raise ValueError("Reset code must be a 6-digit number")
        return cleaned

    @field_validator("new_password")
    @classmethod
    def check_reset_password_complexity(cls, v: str) -> str:
        return validate_password_complexity(v)


# =========================
# INCOME SCHEMAS
# =========================

class IncomeCreate(BaseModel):
    amount: float = Field(gt=0)
    source: str = Field(default="Salary", min_length=1, max_length=100)


class IncomeResponse(BaseModel):
    id: int
    user_id: str
    amount: float
    source: str
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# =========================
# EXPENSE SCHEMAS
# =========================

class ExpenseCreate(BaseModel):
    amount: float = Field(gt=0)
    category: str = Field(min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=255)


class ExpenseUpdate(BaseModel):
    category: Optional[str] = Field(default=None, min_length=1, max_length=100)
    amount: Optional[float] = Field(default=None, gt=0)
    description: Optional[str] = Field(default=None, max_length=255)


class ExpenseResponse(BaseModel):
    id: int
    user_id: str
    amount: float
    category: str
    description: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# =========================================================
# HOLDINGS SCHEMAS
# =========================================================

class HoldingCreate(BaseModel):

    asset_name: str = Field(
        min_length=1,
        max_length=150
    )

    asset_symbol: str = Field(
        min_length=1,
        max_length=50
    )

    asset_type: str = "Stock"

    quantity: float = Field(
        gt=0
    )

    average_buy_price: float = Field(
        gt=0
    )


class HoldingUpdate(BaseModel):

    quantity: Optional[float] = Field(
        default=None,
        gt=0
    )

    average_buy_price: Optional[float] = Field(
        default=None,
        gt=0
    )


class HoldingResponse(BaseModel):

    id: int
    user_id: str

    asset_name: str
    asset_symbol: str
    asset_type: str

    quantity: float
    average_buy_price: float
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# =========================================================
# AI ADVISOR SCHEMAS
# =========================================================

class ChatMessage(BaseModel):
    role: str = "user"  # "user" or "assistant"
    content: str


class AdvisorChatRequest(BaseModel):
    message: Optional[str] = Field(default=None, max_length=1500)
    question: Optional[str] = Field(default=None, max_length=1500)
    history: Optional[list[ChatMessage]] = Field(default_factory=list)
    client_financial_context: Optional[dict] = None
    total_income: Optional[float] = None
    total_expenses: Optional[float] = None
    net_savings: Optional[float] = None

    def get_query(self) -> str:
        return (self.message or self.question or "").strip()


class AdvisorChatResponse(BaseModel):
    reply: str
    source: str
    metrics_summary: Optional[dict] = None
