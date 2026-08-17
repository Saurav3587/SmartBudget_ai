from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from fastapi import Query
from datetime import datetime

from ..database import get_db
from ..models import Expense
from ..schemas import ExpenseCreate, ExpenseResponse, ExpenseUpdate
from ..security import get_current_user


router = APIRouter(
    prefix="/api/expenses",
    tags=["Expenses"]
)


# ADD EXPENSE
@router.post("/", response_model=ExpenseResponse)
def create_expense(
    expense: ExpenseCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user)
):

    new_expense = Expense(
        user_id=current_user["user_id"],
        category=expense.category,
        amount=expense.amount,
        description=expense.description
    )

    db.add(new_expense)
    db.commit()
    db.refresh(new_expense)

    return new_expense


# GET ALL EXPENSES FOR CURRENT USER


@router.get("/", response_model=list[ExpenseResponse])
def get_expenses(
    month: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user)
):

    query = (
        db.query(Expense)
        .filter(
            Expense.user_id == current_user["user_id"]
        )
    )

    # =========================
    # MONTH FILTER
    # =========================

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
                Expense.created_at >= start_date,
                Expense.created_at < end_date
            )

        except ValueError:

            raise HTTPException(
                status_code=400,
                detail="Invalid month format. Use YYYY-MM"
            )

    expenses = (
        query
        .order_by(
            Expense.created_at.desc()
        )
        .all()
    )

    return expenses


# UPDATE EXPENSE
@router.put("/{expense_id}", response_model=ExpenseResponse)
def update_expense(
    expense_id: int,
    expense_data: ExpenseUpdate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user)
):

    expense = (
        db.query(Expense)
        .filter(
            Expense.id == expense_id,
            Expense.user_id == current_user["user_id"]
        )
        .first()
    )

    if not expense:
        raise HTTPException(
            status_code=404,
            detail="Expense not found"
        )

    if expense_data.category is not None:
        expense.category = expense_data.category

    if expense_data.amount is not None:
        expense.amount = expense_data.amount

    if expense_data.description is not None:
        expense.description = expense_data.description

    db.commit()
    db.refresh(expense)

    return expense

# DELETE EXPENSE
@router.delete("/{expense_id}")
def delete_expense(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user)
):

    expense = (
        db.query(Expense)
        .filter(
            Expense.id == expense_id,
            Expense.user_id == current_user["user_id"]
        )
        .first()
    )

    if not expense:
        raise HTTPException(
            status_code=404,
            detail="Expense not found"
        )

    db.delete(expense)
    db.commit()

    return {
        "message": "Expense deleted successfully"
    }