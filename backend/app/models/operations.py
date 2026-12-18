from datetime import datetime
from sqlalchemy import BigInteger, Boolean, Column, DateTime, ForeignKey, Integer, JSON, String, UniqueConstraint
from app.database import Base


class Statue(Base):
    __tablename__ = "statues"
    __table_args__ = (UniqueConstraint("stall_id", "season", "number_key"),)
    id = Column(Integer, primary_key=True)
    stall_id = Column(Integer, ForeignKey("stalls.id"), nullable=False, index=True)
    season = Column(Integer, nullable=False)
    number_key = Column(String, nullable=False)
    number = Column(String, nullable=False)
    description = Column(String, default="")
    price_paise = Column(BigInteger, default=0)
    blocked = Column(Boolean, default=False, nullable=False)


class BookingEvent(Base):
    __tablename__ = "booking_events"
    id = Column(Integer, primary_key=True)
    stall_id = Column(Integer, ForeignKey("stalls.id"), nullable=False, index=True)
    season = Column(Integer, nullable=False)
    # Keep the reference and change history even when an empty reservation is deleted.
    booking_id = Column(String, index=True, nullable=False)
    actor_id = Column(Integer, nullable=False)
    actor = Column(String, nullable=False)
    action = Column(String, nullable=False)
    occurred_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    changes = Column(JSON, nullable=False)


class ReferenceCounter(Base):
    __tablename__ = "booking_reference_counters"
    year = Column(Integer, primary_key=True)
    last_number = Column(Integer, nullable=False)


class Closing(Base):
    __tablename__ = "daily_closings"
    __table_args__ = (UniqueConstraint("stall_id", "season", "day"),)
    id = Column(Integer, primary_key=True)
    stall_id = Column(Integer, ForeignKey("stalls.id"), nullable=False)
    season = Column(Integer, nullable=False)
    day = Column(String, nullable=False)
    expected = Column(BigInteger, nullable=False)
    counted = Column(BigInteger, nullable=False)
    movements = Column(JSON, nullable=False)
    remarks = Column(String, nullable=False)
    submitted_by = Column(String, nullable=False)
    submitted_at = Column(DateTime, nullable=False)
    approved_by = Column(String)
    approved_at = Column(DateTime)


class Review(Base):
    __tablename__ = "money_reviews"
    id = Column(Integer, primary_key=True)
    stall_id = Column(Integer, ForeignKey("stalls.id"), nullable=False, index=True)
    season = Column(Integer, nullable=False)
    booking_id = Column(String, nullable=False)
    operation = Column(String, nullable=False)
    amount = Column(BigInteger, nullable=False)
    expected = Column(BigInteger, nullable=False)
    mode = Column(String, nullable=False)
    reason = Column(String, nullable=False)
    requester = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    decision = Column(String)
    reviewer = Column(String)


class AdminEvent(Base):
    __tablename__ = "admin_events"
    id = Column(Integer, primary_key=True)
    stall_id = Column(Integer, ForeignKey("stalls.id"), index=True)
    actor_id = Column(Integer, nullable=False)
    actor = Column(String, nullable=False)
    action = Column(String, nullable=False)
    subject = Column(String, nullable=False)
    occurred_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class CashCount(Base):
    __tablename__ = "staff_cash_counts"
    __table_args__ = (UniqueConstraint("stall_id", "season", "day", "actor_id"),)
    id = Column(Integer, primary_key=True)
    stall_id = Column(Integer, ForeignKey("stalls.id"), nullable=False)
    season = Column(Integer, nullable=False)
    day = Column(String, nullable=False)
    actor_id = Column(Integer, ForeignKey("admin_users.id"), nullable=False)
    actor = Column(String, nullable=False)
    counted = Column(BigInteger, nullable=False)
    remarks = Column(String, nullable=False)
    submitted_at = Column(DateTime, nullable=False)
