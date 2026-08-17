from pydantic import BaseModel, Field, EmailStr
from typing import Optional
from pydantic import BaseModel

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

    class Config:
        from_attributes = True