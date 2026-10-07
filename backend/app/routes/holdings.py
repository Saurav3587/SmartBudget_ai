from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    status
)

from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Holding
from ..schemas import (
    HoldingCreate,
    HoldingUpdate,
    HoldingResponse
)
from ..security import get_current_user


router = APIRouter(
    prefix="/api/holdings",
    tags=["Holdings"]
)


# =========================================================
# GET ALL HOLDINGS
# =========================================================

@router.get(
    "/",
    response_model=list[HoldingResponse]
)
def get_holdings(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]

    holdings = (
        db.query(Holding)
        .filter(
            Holding.user_id == user_id
        )
        .order_by(
            Holding.created_at.desc()
        )
        .all()
    )

    return holdings


# =========================================================
# ADD HOLDING
# =========================================================

@router.post(
    "/",
    response_model=HoldingResponse,
    status_code=status.HTTP_201_CREATED
)
def create_holding(
    holding: HoldingCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]

    symbol = (
        holding.asset_symbol
        .strip()
        .upper()
    )

    name = holding.asset_name.strip()

    if not symbol:

        raise HTTPException(
            status_code=400,
            detail="Asset symbol is required"
        )

    if not name:

        raise HTTPException(
            status_code=400,
            detail="Asset name is required"
        )


    # Check whether the user already owns this symbol
    existing = (
        db.query(Holding)
        .filter(
            Holding.user_id == user_id,
            Holding.asset_symbol == symbol
        )
        .first()
    )


    if existing:

        raise HTTPException(
            status_code=409,
            detail=(
                "This asset already exists in your holdings. "
                "Update the existing holding instead."
            )
        )


    new_holding = Holding(

        user_id=user_id,

        asset_name=name,

        asset_symbol=symbol,

        asset_type=(
            holding.asset_type.strip()
            if holding.asset_type
            else "Stock"
        ),

        quantity=holding.quantity,

        average_buy_price=holding.average_buy_price
    )


    db.add(
        new_holding
    )

    db.commit()

    db.refresh(
        new_holding
    )

    return new_holding


# =========================================================
# UPDATE HOLDING
# =========================================================

@router.put(
    "/{holding_id}",
    response_model=HoldingResponse
)
def update_holding(
    holding_id: int,
    holding: HoldingUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]


    existing = (
        db.query(Holding)
        .filter(
            Holding.id == holding_id,
            Holding.user_id == user_id
        )
        .first()
    )


    if not existing:

        raise HTTPException(
            status_code=404,
            detail="Holding not found"
        )


    if holding.quantity is not None:

        existing.quantity = (
            holding.quantity
        )


    if holding.average_buy_price is not None:

        existing.average_buy_price = (
            holding.average_buy_price
        )


    db.commit()

    db.refresh(
        existing
    )

    return existing


# =========================================================
# DELETE HOLDING
# =========================================================

@router.delete(
    "/{holding_id}"
)
def delete_holding(
    holding_id: int,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = current_user["user_id"]


    existing = (
        db.query(Holding)
        .filter(
            Holding.id == holding_id,
            Holding.user_id == user_id
        )
        .first()
    )


    if not existing:

        raise HTTPException(
            status_code=404,
            detail="Holding not found"
        )


    db.delete(
        existing
    )

    db.commit()


    return {
        "message":
            "Holding removed successfully"
    }