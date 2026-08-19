from datetime import datetime
from dateutil.relativedelta import relativedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Income, Expense
from ..security import get_current_user


router = APIRouter(
    prefix="/api/analytics",
    tags=["Analytics"]
)


# ==========================================
# MONTH RANGE
# ==========================================

def month_range(month: str | None):

    if not month:
        return None, None

    try:
        start = datetime.strptime(
            month,
            "%Y-%m"
        )

    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Invalid month format. Use YYYY-MM"
        )

    end = (
        datetime(start.year + 1, 1, 1)
        if start.month == 12
        else datetime(
            start.year,
            start.month + 1,
            1
        )
    )

    return start, end


# ==========================================
# ANALYTICS
# ==========================================

@router.get("/")
def get_analytics(
    month: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]

    start_date, end_date = month_range(month)


    # ==========================================
    # CURRENT MONTH QUERIES
    # ==========================================

    income_query = (
        db.query(Income)
        .filter(
            Income.user_id == user_id
        )
    )

    expense_query = (
        db.query(Expense)
        .filter(
            Expense.user_id == user_id
        )
    )


    if start_date:

        income_query = income_query.filter(
            Income.created_at >= start_date,
            Income.created_at < end_date
        )

        expense_query = expense_query.filter(
            Expense.created_at >= start_date,
            Expense.created_at < end_date
        )


    # ==========================================
    # TOTALS
    # ==========================================

    total_income = (
        income_query
        .with_entities(
            func.coalesce(
                func.sum(Income.amount),
                0
            )
        )
        .scalar()
    )


    total_expenses = (
        expense_query
        .with_entities(
            func.coalesce(
                func.sum(Expense.amount),
                0
            )
        )
        .scalar()
    )


    income_count = income_query.count()

    expense_count = expense_query.count()


    # ==========================================
    # CATEGORY DATA
    # ==========================================

    category_data = (
        expense_query
        .with_entities(
            Expense.category,
            func.sum(
                Expense.amount
            ).label("total")
        )
        .group_by(
            Expense.category
        )
        .order_by(
            func.sum(
                Expense.amount
            ).desc()
        )
        .all()
    )


    categories = [
        {
            "category": category,
            "amount": float(total)
        }
        for category, total
        in category_data
    ]


    # ==========================================
    # MONTHLY HISTORY FOR CHARTS
    # ==========================================

    income_history = (
        db.query(Income)
        .filter(
            Income.user_id == user_id
        )
    )


    expense_history = (
        db.query(Expense)
        .filter(
            Expense.user_id == user_id
        )
    )


    monthly_income_data = (
        income_history
        .with_entities(
            func.date_format(
                Income.created_at,
                "%Y-%m"
            ).label("month"),

            func.sum(
                Income.amount
            ).label("total")
        )
        .group_by("month")
        .order_by("month")
        .all()
    )


    monthly_expense_data = (
        expense_history
        .with_entities(
            func.date_format(
                Expense.created_at,
                "%Y-%m"
            ).label("month"),

            func.sum(
                Expense.amount
            ).label("total")
        )
        .group_by("month")
        .order_by("month")
        .all()
    )


    # ==========================================
    # MONTHLY COMPARISON
    # ==========================================

    current_expenses = float(
        total_expenses
    )

    previous_expenses = 0.0

    difference = 0.0

    percentage_change = 0.0

    previous_month = None


    # Only calculate comparison when
    # a specific month is selected
    if month:

        selected_date = datetime.strptime(
            month,
            "%Y-%m"
        )


        previous_date = (
            selected_date -
            relativedelta(months=1)
        )


        previous_month = (
            previous_date.strftime(
                "%Y-%m"
            )
        )


        # Previous month date range
        previous_start = previous_date


        previous_end = datetime(
            selected_date.year,
            selected_date.month,
            1
        )


        # Previous month expense total
        previous_expenses_result = (
            db.query(
                func.coalesce(
                    func.sum(
                        Expense.amount
                    ),
                    0
                )
            )
            .filter(
                Expense.user_id == user_id,

                Expense.created_at >= previous_start,

                Expense.created_at < previous_end
            )
            .scalar()
        )


        previous_expenses = float(
            previous_expenses_result or 0
        )


        # Difference
        difference = (
            current_expenses -
            previous_expenses
        )


        # Percentage change
        if previous_expenses > 0:

            percentage_change = round(
                (
                    difference /
                    previous_expenses
                ) * 100,
                1
            )

        elif current_expenses > 0:

            # Previous month was zero,
            # so percentage comparison
            # isn't mathematically defined.
            percentage_change = None

        else:

            percentage_change = 0.0


    # ==========================================
    # RESPONSE
    # ==========================================

    return {

        "month":
            month,

        "total_income":
            float(total_income),

        "total_expenses":
            float(total_expenses),

        "savings":
            float(total_income) -
            float(total_expenses),

        "total_transactions":
            income_count +
            expense_count,

        "income_transactions":
            income_count,

        "expense_transactions":
            expense_count,

        "highest_spending_category":
            categories[0]
            if categories
            else None,

        "expense_categories":
            categories,


        "monthly_income": [

            {
                "month": item.month,
                "amount": float(item.total)
            }

            for item in monthly_income_data

        ],


        "monthly_expenses": [

            {
                "month": item.month,
                "amount": float(item.total)
            }

            for item in monthly_expense_data

        ],


        # ======================================
        # NEW MONTHLY COMPARISON DATA
        # ======================================

        "monthly_comparison": {

            "current_month":
                month,

            "previous_month":
                previous_month,

            "current_expenses":
                current_expenses,

            "previous_expenses":
                previous_expenses,

            "difference":
                difference,

            "percentage_change":
                percentage_change

        }

    }