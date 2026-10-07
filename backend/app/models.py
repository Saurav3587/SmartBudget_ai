from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    DateTime,
    ForeignKey
)

from sqlalchemy.sql import func

from .database import Base


# =========================================================
# USER
# =========================================================

class User(Base):
    __tablename__ = "users"

    id = Column(
        Integer,
        primary_key=True,
        index=True
    )

    user_id = Column(
        String(20),
        unique=True,
        nullable=False,
        index=True
    )

    name = Column(
        String(100),
        nullable=False
    )

    email = Column(
        String(150),
        unique=True,
        nullable=False,
        index=True
    )

    password_hash = Column(
        String(255),
        nullable=False
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )


# =========================================================
# INCOME
# =========================================================

class Income(Base):
    __tablename__ = "incomes"

    id = Column(
        Integer,
        primary_key=True,
        index=True
    )

    user_id = Column(
        String(20),
        ForeignKey("users.user_id"),
        nullable=False
    )

    amount = Column(
        Float,
        nullable=False
    )

    source = Column(
        String(100),
        nullable=False,
        default="Salary"
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )


# =========================================================
# EXPENSE
# =========================================================

class Expense(Base):
    __tablename__ = "expenses"

    id = Column(
        Integer,
        primary_key=True,
        index=True
    )

    user_id = Column(
        String(20),
        ForeignKey("users.user_id"),
        nullable=False
    )

    amount = Column(
        Float,
        nullable=False
    )

    category = Column(
        String(100),
        nullable=False
    )

    description = Column(
        String(255),
        nullable=True
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )


# =========================================================
# WATCHLIST
# =========================================================

class WatchlistItem(Base):
    __tablename__ = "watchlist_items"

    id = Column(
        Integer,
        primary_key=True,
        index=True
    )

    user_id = Column(
        String(20),
        ForeignKey("users.user_id"),
        nullable=False,
        index=True
    )

    asset_name = Column(
        String(100),
        nullable=False
    )

    asset_type = Column(
        String(50),
        nullable=False
    )

    asset_symbol = Column(
        String(50),
        nullable=True
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )


# =========================================================
# HOLDINGS
# =========================================================

class Holding(Base):
    __tablename__ = "holdings"

    id = Column(
        Integer,
        primary_key=True,
        index=True
    )

    user_id = Column(
        String(20),
        ForeignKey("users.user_id"),
        nullable=False,
        index=True
    )

    asset_name = Column(
        String(150),
        nullable=False
    )

    asset_symbol = Column(
        String(50),
        nullable=False,
        index=True
    )

    asset_type = Column(
        String(50),
        nullable=False,
        default="Stock"
    )

    quantity = Column(
        Float,
        nullable=False
    )

    average_buy_price = Column(
        Float,
        nullable=False
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )