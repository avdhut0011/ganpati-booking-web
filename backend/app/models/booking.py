from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey
from datetime import datetime
from sqlalchemy import BigInteger, CheckConstraint, UniqueConstraint
from sqlalchemy.orm import relationship, validates
from sqlalchemy import Index
import unicodedata


def statue_key(number):
    return unicodedata.normalize("NFKC", number).strip().casefold()


from app.database import Base

class Booking(Base):
    __tablename__ = "bookings"
    id = Column(Integer, primary_key=True, autoincrement=True)
    stall_id = Column(Integer, ForeignKey("stalls.id"), nullable=True, index=True)
    booking_id = Column(String, unique=True, index=True)
    booking_date = Column(String)
    customer_name = Column(String, nullable=False)
    mobile_number = Column(String, nullable=False, index=True)
    email_id = Column(String, default="-")
    statue_number = Column(String, nullable=False, index=True)
    statue_key = Column(String, nullable=False)

    @validates("statue_number")
    def set_statue_key(self, _, number):
        self.statue_key = statue_key(number)
        return number

    statue_image_url = Column(String, default="")
    total_amount = Column(Float, nullable=False)
    advance_amount = Column(Float, nullable=False)
    balance_amount = Column(Float, nullable=False)
    payment_mode = Column(String)
    booked_by_owner = Column(String)
    booking_status = Column(String, default="BOOKED")
    pdf_bill_url = Column(String, default="")
    final_payment_date = Column(String, default="")
    final_payment_mode = Column(String, default="")
    cancellation_reason = Column(String, default="")
    created_timestamp = Column(DateTime, default=datetime.utcnow)
    final_payment_owner = Column(String, default="")
    cancellation_owner = Column(String, default="")
    cancellation_timestamp = Column(DateTime, nullable=True)
    season = Column(Integer, nullable=False, index=True)
    fulfillment = Column(String, nullable=False, default="PENDING")
    handover_method = Column(String, nullable=False, default="PICKUP")
    scheduled_at = Column(DateTime)
    handover_note = Column(String, default="")
    recipient = Column(String, default="")
    completed_at = Column(DateTime)
    completed_by = Column(String)
    transactions = relationship("Payment", order_by="Payment.id", lazy="selectin", viewonly=True)


_reserved = Booking.booking_status.in_(("BOOKED", "PAID"))
Index("uq_reserved_statue", Booking.stall_id, Booking.season, Booking.statue_key,
      unique=True, sqlite_where=_reserved, postgresql_where=_reserved)


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (
        UniqueConstraint("stall_id", "request_id"),
        CheckConstraint("amount_paise > 0"),
        CheckConstraint("kind IN ('OPENING','ADVANCE','PAYMENT','REFUND')"),
    )
    id = Column(Integer, primary_key=True)
    stall_id = Column(Integer, ForeignKey("stalls.id"), nullable=False, index=True)
    booking_row_id = Column(Integer, ForeignKey("bookings.id"), nullable=False, index=True)
    kind = Column(String, nullable=False)
    amount_paise = Column(BigInteger, nullable=False)
    mode = Column(String, nullable=False)
    collector = Column(String)
    collector_id = Column(Integer, ForeignKey("admin_users.id"))
    recorded_by = Column(Integer, ForeignKey("admin_users.id"))
    occurred_at = Column(DateTime, index=True)  # UTC, unknown for pre-ledger amounts
    request_id = Column(String(128))
    reason = Column(String)
