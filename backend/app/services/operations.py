"""Season-specific inventory, serialized reservation changes and transactional audit."""
from datetime import datetime
from fastapi import HTTPException
from sqlalchemy import text
from app.database import stall_rows
from app.models.booking import Booking, statue_key
from app.models.operations import BookingEvent, ReferenceCounter, Statue
from app.models.stall import Stall
from app.services import ledger


def key(number):
    value = statue_key(number)
    if not value or len(value) > 100:
        raise HTTPException(422, "Enter a statue number of up to 100 characters")
    return value


def lock_stall(db, active=False):
    query = db.query(Stall).filter_by(id=db.info["stall_id"])
    if db.get_bind().dialect.name == "sqlite":
        query.update({Stall.id: Stall.id}, synchronize_session=False)
    stall = query.with_for_update().populate_existing().one()
    if active and stall.active_year != db.info["season"]:
        raise HTTPException(409, "हा हंगाम बंद आहे. सक्रिय हंगाम निवडा.")
    return stall


def next_reference(db):
    year = db.info["season"]
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:year)"), {"year": year})
    counter = db.get(ReferenceCounter, year)
    prefix = f"GB-{year}-"
    if counter is None:
        refs = db.query(Booking.booking_id).filter(Booking.booking_id.like(prefix + "%")).union(
            db.query(BookingEvent.booking_id).filter(BookingEvent.booking_id.like(prefix + "%"))
        )
        numbers = [int(ref[len(prefix):]) for ref, in refs if ref[len(prefix):].isdigit()]
        counter = ReferenceCounter(year=year, last_number=max(numbers, default=0))
        db.add(counter)
    counter.last_number += 1
    db.flush()
    return f"{prefix}{counter.last_number:04d}"


def occupied(db, number, exclude=None):
    target = key(number)
    query = stall_rows(db, Booking).filter(Booking.booking_status != "CANCELLED")
    if exclude:
        query = query.filter(Booking.booking_id != exclude)
    return query.filter(Booking.statue_key == target).with_entities(
        Booking.statue_number, Booking.booking_id, Booking.customer_name
    ).first()


def ensure_statue(db, number, price):
    normalized = key(number)
    item = stall_rows(db, Statue).filter_by(number_key=normalized).first()
    if item and item.blocked:
        raise HTTPException(409, "ही मूर्ती विक्रीसाठी उपलब्ध नाही.")
    if not item:
        item = Statue(stall_id=db.info["stall_id"], season=db.info["season"],
                      number=number.strip(), number_key=normalized, price_paise=price)
        db.add(item)
        db.flush()
    return item


def snapshot(b):
    fields = ("booking_date", "customer_name", "mobile_number", "email_id", "statue_number",
              "total_amount", "advance_amount", "balance_amount", "payment_mode", "booked_by_owner",
              "booking_status", "final_payment_mode", "final_payment_owner", "final_payment_date",
              "cancellation_reason", "cancellation_owner", "fulfillment", "handover_method",
              "scheduled_at", "handover_note", "completed_at", "completed_by", "recipient")
    values = {field: getattr(b, field) for field in fields}
    return {k: ledger.local_time(v).isoformat() if isinstance(v, datetime) else v for k, v in values.items()}


def audit(db, b, user, action, before=None):
    before = before or {}
    after = {} if action == "DELETE" else snapshot(b)
    changes = {k: [before.get(k), after.get(k)] for k in sorted(before.keys() | after.keys())
               if before.get(k) != after.get(k)}
    if changes:
        db.add(BookingEvent(stall_id=b.stall_id, season=b.season, booking_id=b.booking_id,
                            actor_id=user.id, actor=user.display_name or user.username,
                            action=action, changes=changes))


def handover_fields(b):
    return dict(season=b.season, fulfillment=b.fulfillment, handoverMethod=b.handover_method,
                scheduledAt=ledger.local_time(b.scheduled_at).isoformat() if b.scheduled_at else None,
                handoverNote=b.handover_note, recipient=b.recipient, completedBy=b.completed_by,
                completedAt=ledger.local_time(b.completed_at).isoformat() if b.completed_at else None)


def inventory(db):
    items = {s.number_key: dict(number=s.number, description=s.description, price=s.price_paise/100,
                                status="BLOCKED" if s.blocked else "AVAILABLE")
             for s in stall_rows(db, Statue)}
    for b in stall_rows(db, Booking).order_by(Booking.id):
        item = items.setdefault(key(b.statue_number), dict(number=b.statue_number, description="",
                                price=b.total_amount, status="AVAILABLE"))
        if b.booking_status != "CANCELLED":
            item.update(status="DELIVERED" if b.fulfillment == "COMPLETED" else "RESERVED",
                        bookingId=b.booking_id)
    return sorted(items.values(), key=lambda item: item["number"].casefold())


def log(db, action, subject, stall_id=None, actor=None):
    from app.models.operations import AdminEvent
    actor = actor or db.info["actor"]
    db.add(AdminEvent(stall_id=stall_id or db.info.get("stall_id"), actor_id=actor.id,
                      actor=actor.username, action=action, subject=str(subject)))
