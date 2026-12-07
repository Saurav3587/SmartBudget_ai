from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..database import get_db
from ..models import WatchlistItem
from ..security import get_current_user


router = APIRouter(
    prefix="/api/watchlist",
    tags=["Watchlist"]
)


# =========================================================
# REQUEST SCHEMA
# =========================================================

class WatchlistCreate(BaseModel):
    asset_name: str
    asset_type: str
    asset_symbol: str | None = None


# =========================================================
# GET WATCHLIST
# =========================================================

@router.get("/")
def get_watchlist(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]

    items = (
        db.query(WatchlistItem)
        .filter(
            WatchlistItem.user_id == user_id
        )
        .order_by(
            WatchlistItem.created_at.desc()
        )
        .all()
    )

    return [
        {
            "id": item.id,
            "asset_name": item.asset_name,
            "asset_type": item.asset_type,
            "asset_symbol": item.asset_symbol,
            "created_at": item.created_at
        }
        for item in items
    ]


# =========================================================
# ADD WATCHLIST ITEM
# =========================================================

@router.post("/")
def add_watchlist_item(
    data: WatchlistCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]

    asset_name = data.asset_name.strip()
    asset_type = data.asset_type.strip()

    if not asset_name:
        raise HTTPException(
            status_code=400,
            detail="Asset name is required"
        )

    if not asset_type:
        raise HTTPException(
            status_code=400,
            detail="Asset type is required"
        )

    # Prevent duplicates for the same user
    existing_item = (
        db.query(WatchlistItem)
        .filter(
            WatchlistItem.user_id == user_id,
            WatchlistItem.asset_name == asset_name
        )
        .first()
    )

    if existing_item:
        raise HTTPException(
            status_code=400,
            detail="Asset already exists in your watchlist"
        )

    new_item = WatchlistItem(
        user_id=user_id,
        asset_name=asset_name,
        asset_type=asset_type,
        asset_symbol=(data.asset_symbol or "").strip() or None,
    )

    db.add(new_item)
    db.commit()
    db.refresh(new_item)

    return {
        "message": "Asset added to watchlist",
        "item": {
            "id": new_item.id,
            "asset_name": new_item.asset_name,
            "asset_type": new_item.asset_type,
            "asset_symbol": new_item.asset_symbol,
            "created_at": new_item.created_at
        }
    }


# =========================================================
# DELETE WATCHLIST ITEM
# =========================================================

@router.delete("/{item_id}")
def delete_watchlist_item(
    item_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]

    item = (
        db.query(WatchlistItem)
        .filter(
            WatchlistItem.id == item_id,
            WatchlistItem.user_id == user_id
        )
        .first()
    )

    if not item:
        raise HTTPException(
            status_code=404,
            detail="Watchlist item not found"
        )

    db.delete(item)
    db.commit()

    return {
        "message": "Asset removed from watchlist"
    }