from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Expense, Income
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

    user_id = current_user["user_id"]

    expenses = (
        db.query(Expense)
        .filter(
            Expense.user_id == user_id,
            Expense.created_at >= start_date,
            Expense.created_at < end_date
        )
        .all()
    )

    incomes = (
        db.query(Income)
        .filter(
            Income.user_id == user_id,
            Income.created_at >= start_date,
            Income.created_at < end_date
        )
        .all()
    )

    total_expenses = sum(float(expense.amount) for expense in expenses)
    total_income = sum(float(income.amount) for income in incomes)
    net_savings = max(0.0, total_income - total_expenses)
    savings_rate = round((net_savings / total_income * 100), 1) if total_income > 0 else 0.0

    insights = []

    # 1. Income & Cashflow Overview
    if total_income > 0:
        if total_expenses > total_income:
            deficit = total_expenses - total_income
            insights.append({
                "icon": "🚨",
                "type": "danger",
                "title": "Cashflow Deficit Warning",
                "message": f"You have spent ₹{deficit:,.2f} more than your income in {month}. Review discretionary categories immediately."
            })
        elif savings_rate >= 30:
            insights.append({
                "icon": "🌟",
                "type": "success",
                "title": "Excellent Savings Pace",
                "message": f"Your savings rate is {savings_rate}% (₹{net_savings:,.2f} retained). You are well ahead of the 20% benchmark!"
            })
        elif savings_rate >= 15:
            insights.append({
                "icon": "📈",
                "type": "info",
                "title": "Healthy Savings Margin",
                "message": f"You are retaining {savings_rate}% of your income. Trimming minor recurring expenses can push you into the 30%+ club."
            })
        else:
            insights.append({
                "icon": "⚠️",
                "type": "warning",
                "title": "Low Savings Rate",
                "message": f"Only {savings_rate}% of your income remains after expenses. Aim to build at least a 20% buffer for emergency reserves."
            })
    elif total_expenses > 0:
        insights.append({
            "icon": "💸",
            "type": "neutral",
            "title": "Monthly Spending Overview",
            "message": f"You have recorded ₹{total_expenses:,.2f} in total outflows during {month}."
        })

    # 2. Category Concentration & Top Category
    if expenses:
        category_totals = {}
        for expense in expenses:
            category_totals[expense.category] = (
                category_totals.get(expense.category, 0.0) + float(expense.amount)
            )

        highest_category = max(category_totals, key=category_totals.get)
        highest_amount = category_totals[highest_category]
        percentage = round((highest_amount / total_expenses) * 100, 1)

        insights.append({
            "icon": "🎯",
            "type": "info",
            "title": "Top Spending Category",
            "message": (
                f"{highest_category} is your largest expense center at "
                f"₹{highest_amount:,.2f} ({percentage}% of all expenses)."
            )
        })

        if percentage > 50:
            insights.append({
                "icon": "⚠️",
                "type": "warning",
                "title": "High Category Concentration",
                "message": (
                    f"Over half your monthly outflow is concentrated in {highest_category}. "
                    "Setting a strict weekly cap here will generate immediate savings."
                )
            })

        # 3. 50/30/20 Rule Analysis
        if total_income > 0:
            ideal_needs = total_income * 0.50
            ideal_savings = total_income * 0.20
            insights.append({
                "icon": "📊",
                "type": "recommendation",
                "title": "50/30/20 Rule Milestone",
                "message": (
                    f"Based on ₹{total_income:,.2f} income: Target Needs limit is ₹{ideal_needs:,.2f}, "
                    f"and your monthly target savings is ₹{ideal_savings:,.2f}."
                )
            })
    else:
        insights.append({
            "icon": "✨",
            "type": "welcome",
            "title": "Ready for Intelligence",
            "message": "Add your income and daily expenses to generate real-time AI spending analytics and personalized suggestions."
        })

    return {
        "month": month,
        "total_income": total_income,
        "total_expenses": total_expenses,
        "net_savings": net_savings,
        "savings_rate": savings_rate,
        "insights": insights
    }
