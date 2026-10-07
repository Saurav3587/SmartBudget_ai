from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Expense
from ..security import get_current_user

router = APIRouter(prefix="/insights", tags=["Insights"])


@router.get("/")
def get_insights(
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    if not month:
        month = datetime.now().strftime("%Y-%m")

    try:
        start_date = datetime.strptime(month, "%Y-%m")
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Invalid month format. Use YYYY-MM"
        )

    if start_date.month == 12:
        end_date = datetime(start_date.year + 1, 1, 1)
    else:
        end_date = datetime(start_date.year, start_date.month + 1, 1)

    expenses = (
        db.query(Expense)
        .filter(
            Expense.user_id == current_user["user_id"],
            Expense.created_at >= start_date,
            Expense.created_at < end_date
        )
        .all()
    )

    if not expenses:
        return {
            "month": month,
            "total_expenses": 0,
            "insights": [{
                "icon": "📊",
                "title": "No spending data",
                "message": "Add some expenses to receive personalized spending insights."
            }]
        }

    total_expenses = sum(float(expense.amount) for expense in expenses)
    category_totals = {}
    for expense in expenses:
        category_totals[expense.category] = (
            category_totals.get(expense.category, 0) + float(expense.amount)
        )

    highest_category = max(category_totals, key=category_totals.get)
    highest_amount = category_totals[highest_category]
    percentage = round((highest_amount / total_expenses) * 100, 1)

    insights = [
        {
            "icon": "💸",
            "title": "Spending Overview",
            "message": f"You spent ₹{total_expenses:,.2f} during {month}."
        },
        {
            "icon": "📈",
            "title": "Top Spending Category",
            "message": (
                f"{highest_category} is your highest spending category at "
                f"₹{highest_amount:,.2f}, which is {percentage}% of your total expenses."
            )
        }
    ]

    if percentage > 50:
        insights.append({
            "icon": "⚠️",
            "title": "High Category Spending",
            "message": (
                f"More than half of your spending is going toward {highest_category}. "
                "You may want to review this category."
            )
        })
    else:
        insights.append({
            "icon": "✨",
            "title": "Good Spending Distribution",
            "message": "Your spending appears to be distributed across multiple categories."
        })

    return {
        "month": month,
        "total_expenses": total_expenses,
        "insights": insights
    }
