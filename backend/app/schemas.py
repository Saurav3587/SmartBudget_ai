from datetime import datetime
from pydantic import BaseModel, Field, EmailStr
from typing import Optional

# =========================
# AUTHENTICATION SCHEMAS
# =========================

class UserRegister(BaseModel):
    name: str
    email: EmailStr
    password: str


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserResponse(BaseModel):
    user_id: str
    name: str
    email: EmailStr

    class Config:
        from_attributes = True


class TokenResponse(BaseModel):
    access_token: str
    token_type: str
    user: UserResponse


# =========================
# INCOME SCHEMAS
# =========================

class IncomeCreate(BaseModel):
    amount: float = Field(gt=0)
    source: str = "Salary"


class IncomeResponse(BaseModel):
    id: int
    user_id: str
    amount: float
    source: str
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# =========================
# EXPENSE SCHEMAS
# =========================

class ExpenseCreate(BaseModel):
    amount: float = Field(gt=0)
    category: str
    description: Optional[str] = None


class ExpenseUpdate(BaseModel):
    category: Optional[str] = None
    amount: Optional[float] = None
    description: Optional[str] = None


class ExpenseResponse(BaseModel):
    id: int
    user_id: str
    amount: float
    category: str
    description: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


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

    class Config:
        from_attributes = True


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