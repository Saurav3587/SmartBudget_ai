from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import CapturedNotification, Expense, Income
from ..security import get_current_user
from ..services.notification_service import process_and_ingest_notification

router = APIRouter(
    prefix="/api/notifications",
    tags=["Auto-Track Notifications"],
)


class NotificationIngestRequest(BaseModel):
    package_name: str = Field(default="unknown", max_length=150)
    app_name: str = Field(default="", max_length=100)
    title: str = Field(default="", max_length=255)
    text: str = Field(min_length=3, max_length=2500)
    timestamp_ms: Optional[int] = None
    notification_key: Optional[str] = Field(default=None, max_length=200)


def _require_real_user(current_user: dict) -> str:
    if current_user.get("is_demo"):
        raise HTTPException(
            status_code=401,
            detail="Please sign in to your account to use Auto-Track Notifications",
        )
    return current_user["user_id"]


@router.post("/ingest")
def ingest_notification(
    payload: NotificationIngestRequest,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user_id = _require_real_user(current_user)
    return process_and_ingest_notification(
        db=db,
        user_id=user_id,
        package_name=payload.package_name,
        app_name=payload.app_name,
        title=payload.title,
        raw_text=payload.text,
    )


@router.get("/logs")
def list_notification_logs(
    limit: int = 30,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user_id = _require_real_user(current_user)
    safe_limit = max(1, min(limit, 100))

    rows = (
        db.query(CapturedNotification)
        .filter(CapturedNotification.user_id == user_id)
        .order_by(CapturedNotification.id.desc())
        .limit(safe_limit)
        .all()
    )

    created_count = (
        db.query(CapturedNotification)
        .filter(
            CapturedNotification.user_id == user_id,
            CapturedNotification.status == "created",
        )
        .count()
    )
    dedup_count = (
        db.query(CapturedNotification)
        .filter(
            CapturedNotification.user_id == user_id,
            CapturedNotification.status == "deduplicated",
        )
        .count()
    )

    return {
        "created_count": created_count,
        "deduplicated_count": dedup_count,
        "logs": [
            {
                "id": row.id,
                "package_name": row.package_name,
                "app_name": row.app_name,
                "source_kind": row.source_kind,
                "title": row.title,
                "raw_text": row.raw_text,
                "utr_ref": row.utr_ref,
                "tx_type": row.tx_type,
                "amount": row.amount,
                "category": row.category,
                "counterparty": row.counterparty,
                "status": row.status,
                "dedup_reason": row.dedup_reason,
                "linked_tx_id": row.linked_tx_id,
                "received_at": row.received_at.isoformat() if row.received_at is not None else None,
            }
            for row in rows
        ],
    }


@router.delete("/logs/{capture_id}")
def undo_captured_notification(
    capture_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user_id = _require_real_user(current_user)
    row = (
        db.query(CapturedNotification)
        .filter(
            CapturedNotification.id == capture_id,
            CapturedNotification.user_id == user_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Notification capture log not found")

    deleted_tx = False
    if row.status == "created" and row.linked_tx_id is not None:
        if row.tx_type == "income":
            inc = (
                db.query(Income)
                .filter(Income.id == row.linked_tx_id, Income.user_id == user_id)
                .first()
            )
            if inc:
                db.delete(inc)
                deleted_tx = True
        elif row.tx_type == "expense":
            exp = (
                db.query(Expense)
                .filter(Expense.id == row.linked_tx_id, Expense.user_id == user_id)
                .first()
            )
            if exp:
                db.delete(exp)
                deleted_tx = True
        # Remove child deduplicated rows pointing to this primary capture too
        db.query(CapturedNotification).filter(
            CapturedNotification.user_id == user_id,
            CapturedNotification.linked_capture_id == row.id,
        ).delete(synchronize_session=False)

    db.delete(row)
    db.commit()
    return {
        "message": "Captured notification and linked transaction removed" if deleted_tx else "Capture log removed",
        "deleted_transaction": deleted_tx,
    }
