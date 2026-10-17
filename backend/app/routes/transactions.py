from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Income, Expense
from ..security import get_current_user


router = APIRouter(
    prefix="/api/transactions",
    tags=["Transactions"]
)


@router.get("/")
def get_transactions(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]

    incomes = (
        db.query(Income)
        .filter(Income.user_id == user_id)
        .all()
    )

    expenses = (
        db.query(Expense)
        .filter(Expense.user_id == user_id)
        .all()
    )

    transactions = []

    # Add income transactions
    for income in incomes:

        transactions.append({
            "id": income.id,
            "type": "income",
            "title": income.source or "Income",
            "description": "Income received",
            "amount": income.amount,
            "created_at": income.created_at.isoformat()
            if income.created_at is not None
            else None
        })

    # Add expense transactions
    for expense in expenses:

        transactions.append({
            "id": expense.id,
            "type": "expense",
            "title": expense.category,
            "description": expense.description or "No description",
            "amount": expense.amount,
            "created_at": expense.created_at.isoformat()
            if expense.created_at is not None
            else None
        })

    # Sort newest first
    transactions.sort(
        key=lambda item: item["created_at"] or "",
        reverse=True
    )

    return {
        "total": len(transactions),
        "transactions": transactions
    }