from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Expense
from ..schemas import ExpenseCreate, ExpenseResponse, ExpenseUpdate
from ..security import get_current_user
from ..utils import parse_month_range

router = APIRouter(prefix="/api/expenses", tags=["Expenses"])


# ADD EXPENSE
@router.post("/", response_model=ExpenseResponse)
def create_expense(
    expense: ExpenseCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    category = expense.category.strip()
    if not category:
        raise HTTPException(status_code=400, detail="Category is required")
    description = expense.description.strip() if expense.description else None

    new_expense = Expense(
        user_id=current_user["user_id"],
        category=category,
        amount=expense.amount,
        description=description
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
    current_user: dict = Depends(get_current_user)
):
    query = db.query(Expense).filter(
        Expense.user_id == current_user["user_id"]
    )

    start_date, end_date = parse_month_range(month)
    if start_date and end_date:
        query = query.filter(
            Expense.created_at >= start_date,
            Expense.created_at < end_date
        )

    return query.order_by(Expense.created_at.desc()).all()


# UPDATE EXPENSE
@router.put("/{expense_id}", response_model=ExpenseResponse)
def update_expense(
    expense_id: int,
    expense_data: ExpenseUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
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
        cleaned_cat = expense_data.category.strip()
        if not cleaned_cat:
            raise HTTPException(status_code=400, detail="Category cannot be empty")
        expense.category = cleaned_cat
    if expense_data.amount is not None:
        expense.amount = expense_data.amount
    if expense_data.description is not None:
        expense.description = expense_data.description.strip() or None

    db.commit()
    db.refresh(expense)
    return expense


# DELETE EXPENSE
@router.delete("/{expense_id}")
def delete_expense(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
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
    return {"message": "Expense deleted successfully"}