from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Income
from ..schemas import IncomeCreate, IncomeResponse
from ..security import get_current_user

router = APIRouter(prefix="/api/income", tags=["Income"])


@router.post("/", response_model=IncomeResponse)
def add_income(
    income: IncomeCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    new_income = Income(
        user_id=current_user["user_id"],
        amount=income.amount,
        source=income.source
    )
    db.add(new_income)
    db.commit()
    db.refresh(new_income)
    return new_income
