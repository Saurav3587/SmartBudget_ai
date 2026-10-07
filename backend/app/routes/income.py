from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query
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

    if month:
        try:
            start_date = datetime.strptime(
                month,
                "%Y-%m"
            )

            if start_date.month == 12:
                end_date = datetime(
                    start_date.year + 1,
                    1,
                    1
                )
            else:
                end_date = datetime(
                    start_date.year,
                    start_date.month + 1,
                    1
                )

            query = query.filter(
                Income.created_at >= start_date,
                Income.created_at < end_date
            )

        except ValueError:
            raise HTTPException(
                status_code=400,
                detail="Invalid month format. Use YYYY-MM"
            )

    incomes = (
        query
        .order_by(
            Income.created_at.desc()
        )
        .all()
    )

    return incomes

