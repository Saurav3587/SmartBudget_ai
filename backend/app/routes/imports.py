from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Expense, Income
from ..security import get_current_user
from ..services.import_service import (
    extract_upi_or_receipt,
    normalize_category,
    normalize_date_str,
    parse_bank_statement,
)

router = APIRouter(prefix="/api/imports", tags=["Imports"])


class ReceiptScanRequest(BaseModel):
    image_data: str = Field(min_length=32, max_length=8_000_000)


class StatementParseRequest(BaseModel):
    file_name: str = Field(min_length=1, max_length=255)
    file_data: str = Field(min_length=20, max_length=14_000_000)


class ImportTransactionItem(BaseModel):
    type: Literal["income", "expense"]
    amount: float = Field(gt=0)
    category: str = Field(min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=255)
    date: Optional[str] = None


class ImportCommitRequest(BaseModel):
    transactions: list[ImportTransactionItem] = Field(min_length=1, max_length=200)


@router.post("/scan-receipt")
def scan_receipt(
    payload: ReceiptScanRequest,
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("is_demo"):
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        return extract_upi_or_receipt(payload.image_data)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:
        raise HTTPException(status_code=502, detail=f"AI scanner unavailable: {err}")


@router.post("/parse-statement")
def parse_statement(
    payload: StatementParseRequest,
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("is_demo"):
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        result = parse_bank_statement(payload.file_name, payload.file_data)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:
        raise HTTPException(status_code=502, detail=f"Statement parser failed: {err}")

    if not result["transactions"]:
        raise HTTPException(
            status_code=422,
            detail="No transactions could be extracted from this statement. Check the file format and try again.",
        )
    return result


@router.post("/commit")
def commit_imported_transactions(
    payload: ImportCommitRequest,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if current_user.get("is_demo"):
        raise HTTPException(status_code=401, detail="Authentication required")

    user_id = current_user["user_id"]
    income_count = 0
    expense_count = 0

    for item in payload.transactions:
        parsed_dt = None
        norm_date = normalize_date_str(item.date)
        if norm_date:
            parsed_dt = datetime.strptime(norm_date, "%Y-%m-%d")

        clean_cat = normalize_category(item.category, item.type)
        clean_desc = (item.description or "").strip()[:255] or None

        if item.type == "income":
            row = Income(
                user_id=user_id,
                amount=round(float(item.amount), 2),
                source=clean_cat,
            )
            if parsed_dt is not None:
                row.created_at = parsed_dt
            db.add(row)
            income_count += 1
        else:
            row = Expense(
                user_id=user_id,
                amount=round(float(item.amount), 2),
                category=clean_cat,
                description=clean_desc,
            )
            if parsed_dt is not None:
                row.created_at = parsed_dt
            db.add(row)
            expense_count += 1

    db.commit()

    return {
        "imported_count": income_count + expense_count,
        "income_count": income_count,
        "expense_count": expense_count,
        "message": f"Imported {income_count + expense_count} transactions successfully",
    }
