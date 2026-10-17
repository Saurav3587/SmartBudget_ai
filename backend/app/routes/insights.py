from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Expense, Income
from ..security import get_current_user, get_optional_current_user
from ..schemas import AdvisorChatRequest, AdvisorChatResponse
from ..services.advisor_service import query_gemini_advisor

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


@router.post("/advisor/chat", response_model=AdvisorChatResponse)
@router.post("/advisor", response_model=AdvisorChatResponse)
def chat_with_advisor(
    payload: AdvisorChatRequest,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_optional_current_user)
):
    user_id = current_user.get("user_id", "")
    is_demo = current_user.get("is_demo", False) or user_id.startswith("demo_") or user_id.startswith("KB8")

    # Start with client context if provided (vital for demo mode or offline sync)
    client_ctx = payload.client_financial_context or {}
    total_income = float(client_ctx.get("total_income", payload.total_income or 0.0))
    total_expenses = float(client_ctx.get("total_expenses", payload.total_expenses or 0.0))
    top_cat = client_ctx.get("top_category", "discretionary")
    top_cat_amount = float(client_ctx.get("top_category_amount", 0.0))
    overall_limit = float(client_ctx.get("overall_budget_limit", 35000.0))
    categories_breakdown = client_ctx.get("categories_breakdown", {})

    # If real user with DB records, calculate live stats from database
    if not is_demo and user_id:
        try:
            db_expenses = db.query(Expense).filter(Expense.user_id == user_id).all()
            db_incomes = db.query(Income).filter(Income.user_id == user_id).all()

            if db_expenses or db_incomes:
                total_income = sum(float(inc.amount) for inc in db_incomes)
                total_expenses = sum(float(exp.amount) for exp in db_expenses)
                cat_map = {}
                for exp in db_expenses:
                    cat = exp.category or "other"
                    cat_map[cat] = cat_map.get(cat, 0.0) + float(exp.amount)
                
                categories_breakdown = cat_map
                if cat_map:
                    top_cat = max(cat_map, key=cat_map.get)
                    top_cat_amount = cat_map[top_cat]
        except Exception:
            pass  # Fall back to client context smoothly

    metrics = {
        "total_income": total_income,
        "total_expenses": total_expenses,
        "top_category": top_cat,
        "top_category_amount": top_cat_amount,
        "overall_budget_limit": overall_limit,
        "categories_breakdown": categories_breakdown
    }

    history_dicts = [{"role": msg.role, "content": msg.content} for msg in payload.history] if payload.history else []
    query_text = payload.get_query() or "How can I improve my financial health?"
    
    result = query_gemini_advisor(
        user_message=query_text,
        conversation_history=history_dicts,
        metrics=metrics
    )

    return AdvisorChatResponse(
        reply=result["reply"],
        source=result["source"],
        metrics_summary=result.get("metrics_summary")
    )

