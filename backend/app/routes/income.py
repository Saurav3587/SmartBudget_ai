from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Income
from ..schemas import IncomeCreate, IncomeResponse
from ..security import get_current_user
from ..utils import parse_month_range

router = APIRouter(prefix="/api/income", tags=["Income"])


@router.post("/", response_model=IncomeResponse)
def add_income(
    income: IncomeCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    source = income.source.strip() or "Salary"
    new_income = Income(
        user_id=current_user["user_id"],
        amount=income.amount,
        source=source
    )
    db.add(new_income)
    db.commit()
    db.refresh(new_income)
    return new_income


@router.get("/", response_model=list[IncomeResponse])
def get_incomes(
    month: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    query = (
        db.query(Income)
        .filter(
            Income.user_id == current_user["user_id"]
        )
    )

    start_date, end_date = parse_month_range(month)
    if start_date and end_date:
        query = query.filter(
            Income.created_at >= start_date,
            Income.created_at < end_date
        )

    incomes = (
        query
        .order_by(
            Income.created_at.desc()
        )
        .all()
    )

    return incomes


@router.delete("/{income_id}")
def delete_income(
    income_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    income = (
        db.query(Income)
        .filter(
            Income.id == income_id,
            Income.user_id == current_user["user_id"]
        )
        .first()
    )

    if not income:
        raise HTTPException(
            status_code=404,
            detail="Income not found"
        )

    db.delete(income)
    db.commit()
    return {"message": "Income deleted successfully"}

