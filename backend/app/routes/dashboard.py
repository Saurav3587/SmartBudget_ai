from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Expense, Income
from ..security import get_current_user

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/")
def get_dashboard(
    month: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    user_id = current_user["user_id"]

    income_query = db.query(Income).filter(Income.user_id == user_id)
    expense_query = db.query(Expense).filter(Expense.user_id == user_id)

    if month:
        try:
            start_date = datetime.strptime(month, "%Y-%m")
            if start_date.month == 12:
                end_date = datetime(start_date.year + 1, 1, 1)
            else:
                end_date = datetime(start_date.year, start_date.month + 1, 1)

            income_query = income_query.filter(
                Income.created_at >= start_date,
                Income.created_at < end_date
            )
            expense_query = expense_query.filter(
                Expense.created_at >= start_date,
                Expense.created_at < end_date
            )
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail="Invalid month format. Use YYYY-MM"
            )

    total_income = (
        income_query.with_entities(func.coalesce(func.sum(Income.amount), 0)).scalar()
    )
    total_expenses = (
        expense_query.with_entities(func.coalesce(func.sum(Expense.amount), 0)).scalar()
    )

    balance = float(total_income) - float(total_expenses)

    expense_categories = (
        expense_query.with_entities(
            Expense.category,
            func.sum(Expense.amount).label("total")
        )
        .group_by(Expense.category)
        .all()
    )

    category_breakdown = [
        {"category": category, "amount": float(total)}
        for category, total in expense_categories
    ]

    return {
        "month": month,
        "total_income": float(total_income),
        "total_expenses": float(total_expenses),
        "balance": float(balance),
        "savings": float(balance),
        "expense_categories": category_breakdown
    }
