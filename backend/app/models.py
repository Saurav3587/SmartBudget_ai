from sqlalchemy import (
    Boolean,
    Column,
    Integer,
    String,
    Float,
    DateTime,
    ForeignKey,
    Text
)
from sqlalchemy.dialects.mysql import MEDIUMTEXT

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
        nullable=True,
        index=True
    )

    phone = Column(
        String(20),
        unique=True,
        nullable=True,
        index=True
    )

    password_hash = Column(
        String(255),
        nullable=False
    )

    profile_photo = Column(
        Text().with_variant(MEDIUMTEXT(), "mysql"),
        nullable=True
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


# =========================================================
# CAPTURED NOTIFICATIONS (AUTO-TRACK & DEDUP)
# =========================================================

class CapturedNotification(Base):
    __tablename__ = "captured_notifications"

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

    package_name = Column(
        String(150),
        nullable=False,
        default="unknown"
    )

    app_name = Column(
        String(100),
        nullable=False,
        default="Notification"
    )

    source_kind = Column(
        String(30),
        nullable=False,
        default="other"
    )

    title = Column(
        String(255),
        nullable=True
    )

    raw_text = Column(
        Text,
        nullable=False
    )

    fingerprint = Column(
        String(64),
        nullable=False,
        index=True
    )

    utr_ref = Column(
        String(64),
        nullable=True,
        index=True
    )

    tx_type = Column(
        String(20),
        nullable=False,
        default="ignored"
    )

    amount = Column(
        Float,
        nullable=True
    )

    category = Column(
        String(100),
        nullable=True
    )

    counterparty = Column(
        String(150),
        nullable=True
    )

    status = Column(
        String(30),
        nullable=False,
        default="ignored"
    )

    dedup_reason = Column(
        String(255),
        nullable=True
    )

    linked_tx_id = Column(
        Integer,
        nullable=True
    )

    linked_capture_id = Column(
        Integer,
        nullable=True
    )

    received_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        index=True
    )


# =========================================================
# PASSWORD RESET OTP
# =========================================================

class PasswordResetOTP(Base):
    __tablename__ = "password_reset_otps"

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

    email = Column(
        String(150),
        nullable=False,
        index=True
    )

    otp_hash = Column(
        String(64),
        nullable=False
    )

    attempts = Column(
        Integer,
        nullable=False,
        default=0
    )

    used = Column(
        Boolean,
        nullable=False,
        default=False
    )

    expires_at = Column(
        DateTime(timezone=True),
        nullable=False
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )