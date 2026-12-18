from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_admin, require_superadmin, require_manager
from app.database import get_db, stall_rows
from app.models.booking import Booking
from app.models.operations import Statue, BookingEvent
from app.services import ledger, operations as ops

router = APIRouter(prefix="/api/operations", tags=["Operations"],
                   dependencies=[Depends(get_current_admin)])


class Item(BaseModel):
    number: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=300)
    price: Decimal = Decimal(0)
    blocked: bool = False


class Handover(BaseModel):
    method: Literal["PICKUP", "DELIVERY"]
    status: Literal["PENDING", "READY", "DISPATCHED", "COMPLETED"]
    expectedStatus: str
    scheduledAt: datetime | None = None
    note: str = Field(default="", max_length=500)
    recipient: str = Field(default="", max_length=150)


@router.get("/seasons")
def seasons(db: Session = Depends(get_db)):
    years = {db.info["active_year"], db.info["season"]}
    for model in (Booking, Statue, BookingEvent):
        years.update(y for y, in db.query(model.season).filter_by(stall_id=db.info["stall_id"]).distinct())
    return dict(years=sorted(years, reverse=True), selected=db.info["season"], active=db.info["active_year"])


@router.put("/seasons/{year}", dependencies=[Depends(require_manager)])
def activate(year: int, db: Session = Depends(get_db)):
    if not 2000 <= year <= 2100:
        raise HTTPException(422, "Enter a festival year between 2000 and 2100")
    stall = ops.lock_stall(db)
    stall.active_year = year
    ops.log(db,"SEASON",year)
    db.commit()
    return {"active": year}


@router.get("/inventory")
def inventory(db: Session = Depends(get_db)):
    return ops.inventory(db)


@router.put("/inventory", dependencies=[Depends(require_manager)])
def save_item(data: Item, db: Session = Depends(get_db)):
    ops.lock_stall(db, active=True)
    normalized = ops.key(data.number)
    if ops.occupied(db, data.number):
        raise HTTPException(409, "आरक्षित मूर्तीमध्ये बदल करता येणार नाही.")
    row = stall_rows(db, Statue).filter_by(number_key=normalized).first()
    price = ledger.paise(data.price)
    if not row:
        row = ops.ensure_statue(db, data.number, price)
    row.price_paise = price
    row.description = data.description.strip()
    row.blocked = data.blocked
    ops.log(db, "INVENTORY", data.number)
    db.commit()
    return {"success": True}


@router.patch("/handover/{booking_id}")
def handover(booking_id: str, data: Handover, db: Session = Depends(get_db),
             user=Depends(get_current_admin)):
    b = ledger.locked_booking(db, booking_id)
    if not b:
        raise HTTPException(404, "Booking not found")
    if b.booking_status == "CANCELLED" or b.fulfillment == "COMPLETED":
        raise HTTPException(409, "This booking is closed")
    if data.expectedStatus != b.fulfillment:
        raise HTTPException(409, "Status changed. Refresh and try again.")
    if data.scheduledAt and data.scheduledAt.tzinfo is None:
        raise HTTPException(422, "Include a timezone for the appointment")
    if data.status in ("DISPATCHED", "COMPLETED") and (b.booking_status != "PAID" or b.balance_amount != 0):
        raise HTTPException(409, "पूर्ण रक्कम जमा झाल्यावरच मूर्ती देता येईल.")
    if data.method == "PICKUP" and data.status == "DISPATCHED":
        raise HTTPException(422, "Pickup cannot be dispatched")
    if b.fulfillment == "DISPATCHED" and (data.method != "DELIVERY" or data.status not in ("DISPATCHED", "COMPLETED")):
        raise HTTPException(409, "Delivery already dispatched")
    if data.status == "COMPLETED" and not data.recipient.strip():
        raise HTTPException(422, "मूर्ती स्वीकारणाऱ्याचे नाव आवश्यक आहे.")
    before = ops.snapshot(b)
    b.fulfillment, b.handover_method = data.status, data.method
    b.scheduled_at = data.scheduledAt.astimezone(timezone.utc).replace(tzinfo=None) if data.scheduledAt else None
    b.handover_note = data.note.strip()
    if b.fulfillment == "COMPLETED":
        b.recipient = data.recipient.strip()
        b.completed_at = datetime.utcnow()
        b.completed_by = user.display_name or user.username
    ops.audit(db, b, user, "HANDOVER", before)
    db.commit()
    return ops.handover_fields(b)


@router.get("/history")
def history(bookingId: str = "", before: int | None = Query(None, gt=0), db: Session = Depends(get_db)):
    query = stall_rows(db, BookingEvent)
    if bookingId:
        query = query.filter_by(booking_id=bookingId.strip())
    if before:
        query = query.filter(BookingEvent.id < before)
    return [dict(id=e.id, bookingId=e.booking_id, actor=e.actor, actorId=e.actor_id, action=e.action,
                 time=ledger.local_time(e.occurred_at).isoformat(), changes=e.changes)
            for e in query.order_by(BookingEvent.id.desc()).limit(100)]


@router.get("/backup", dependencies=[Depends(require_superadmin)])
def backup_status():
    from app.services.backup import status
    return status()


@router.post("/transfer", dependencies=[Depends(require_superadmin)])
def transfer(number: str, target: int, db: Session = Depends(get_db)):
    from app.models.stall import Stall
    source, season = db.info["stall_id"], db.info["season"]
    if source == target:
        raise HTTPException(422, "Choose another stall")
    query = db.query(Stall).filter(Stall.id.in_([source, target]))
    if db.get_bind().dialect.name == "sqlite":
        query.update({Stall.id: Stall.id}, synchronize_session=False)
    stalls = query.order_by(Stall.id).with_for_update().populate_existing().all()
    if len(stalls) != 2 or not all(s.is_active and s.active_year == season for s in stalls):
        raise HTTPException(409, "Both stalls must be active in the same season")
    key = ops.key(number)
    item = stall_rows(db, Statue).filter_by(number_key=key, blocked=False).first()
    duplicate = db.query(Statue).filter_by(stall_id=target, season=season, number_key=key).first()
    occupied = db.query(Booking.id).filter(Booking.stall_id.in_([source,target]), Booking.season == season,
                                          Booking.statue_key == key, Booking.booking_status != "CANCELLED").first()
    if not item or duplicate or occupied:
        raise HTTPException(409, "Stock unavailable or number already used at destination")
    item.blocked = True
    db.add(Statue(stall_id=target, season=season, number_key=key, number=item.number,
                  price_paise=item.price_paise, description=item.description))
    ops.log(db, "STOCK_TRANSFER", f"{season} · {number} → stall {target}")
    db.commit()
    return {"success": True}
