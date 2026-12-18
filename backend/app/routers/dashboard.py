"""Cross-stall reads are explicit. Mutations always use the authenticated stall."""
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_admin, require_manager, require_superadmin
from app.database import get_db, stall_rows
from app.models.admin import AdminUser
from app.models.booking import Booking, Payment
from app.models.operations import BookingEvent, Closing, AdminEvent, Review, CashCount
from app.models.stall import Stall
from app.services import admin_service, ledger, operations

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/users", dependencies=[Depends(require_superadmin)])
def directory(db: Session = Depends(get_db)):
    logins = dict(db.query(AdminEvent.actor_id, func.max(AdminEvent.occurred_at))
                  .filter_by(action="LOGIN").group_by(AdminEvent.actor_id).all())
    return [{**admin_service._admin_to_dict(u),
             "lastLogin": ledger.local_time(logins[u.id]) if u.id in logins else None} for u in db.query(AdminUser).order_by(AdminUser.username)]


def closing_info(row):
    if not row:
        return None
    return dict(id=row.id, day=row.day, stallId=row.stall_id, expected=row.expected / 100,
                counted=row.counted / 100, remarks=row.remarks, submittedBy=row.submitted_by,
                submittedAt=row.submitted_at.isoformat() + "Z", approvedBy=row.approved_by,
                approvedAt=row.approved_at.isoformat() + "Z" if row.approved_at else None)


@router.get("/overview")
def overview(year: int | None = Query(None, ge=1, le=9999), stall: int | None = None,
             start: date | None = None, end: date | None = None,
             db: Session = Depends(get_db), user: AdminUser = Depends(get_current_admin)):
    platform = user.role == "superadmin"
    staff = user.role == "owner"
    if start and end and start > end:
        raise HTTPException(422, "Invalid date range")
    if not platform:
        if stall and stall != user.stall_id:
            raise HTTPException(403, "Access denied")
        stall = user.stall_id
    year = year or db.info["season"]
    query = db.query(Stall)
    if stall is not None:
        query = query.filter_by(id=stall)
    stalls = {s.id: s for s in query.order_by(Stall.stall_name)}
    if not stalls:
        raise HTTPException(404, "Unknown stall")

    def scoped(model):
        return db.query(model).filter(model.stall_id.in_(stalls), model.season == year)

    def included(day):
        return (not start or start <= day) and (not end or day <= end)

    years = {year, *(s.active_year for s in stalls.values())}
    years.update(y for y, in db.query(Booking.season).filter(Booking.stall_id.in_(stalls)).distinct())
    rows = {s.id: dict(id=s.id, name=s.stall_name, active=s.is_active, bookings=0, business=0,
                       outstanding=0, pickups=0, net=0, refunds=0, cash=0, upi=0, bank=0, unknown=0,
                       cancellations=0, employees=0, managers=0) for s in stalls.values()}
    if not staff:
        for u in db.query(AdminUser).filter(AdminUser.stall_id.in_(stalls), AdminUser.is_active.is_(True),
                                            AdminUser.role != "superadmin"):
            rows[u.stall_id]["employees"] += 1
            rows[u.stall_id]["managers"] += int(u.role == "stall_admin")
    trend = defaultdict(int)
    for b in scoped(Booking).yield_per(300):
        row = rows[b.stall_id]
        if not staff:
            try:
                booked = datetime.strptime(b.booking_date, "%d/%m/%Y").date()
            except (TypeError, ValueError):
                booked = ledger.local_time(b.created_timestamp).date()
            if included(booked):
                row["bookings"] += 1
                if b.booking_status == "CANCELLED":
                    row["cancellations"] += 1
                else:
                    row["business"] += ledger.paise(b.total_amount, legacy=True)
                    row["outstanding"] += ledger.paise(b.balance_amount, legacy=True)
                    row["pickups"] += int(b.fulfillment != "COMPLETED")
        for p in ledger.entries(b):
            if staff and p.collector_id != user.id:
                continue
            if p.kind == "OPENING":
                if start or end:
                    continue
            else:
                day = ledger.local_time(p.occurred_at).date()
                if not included(day):
                    continue
                trend[day.isoformat()] += ledger.signed(p)
            row["net"] += ledger.signed(p)
            row[p.mode.lower()] += ledger.signed(p)
            if p.kind == "REFUND":
                row["refunds"] += p.amount_paise

    events = scoped(BookingEvent)
    if staff:
        events = events.filter_by(actor_id=user.id)
    recent = [dict(id=e.id, stall=stalls[e.stall_id].stall_name, actor=e.actor,
                   action=e.action, code=e.booking_id, time=ledger.local_time(e.occurred_at))
              for e in events.order_by(BookingEvent.id.desc()).limit(30)]
    pending = [] if staff else [closing_info(c) for c in scoped(Closing).filter_by(approved_at=None)
                                .order_by(Closing.day.desc())]
    reviews = [] if staff else [dict(id=r.id, stallId=r.stall_id, code=r.booking_id, operation=r.operation,
                                    amount=r.amount, requester=r.requester, reason=r.reason, mode=r.mode)
                                for r in scoped(Review).filter_by(decision=None).order_by(Review.id)]
    return dict(reviews=reviews, year=year, years=sorted(years, reverse=True), rows=list(rows.values()),
                trend=sorted(trend.items()), events=recent, pending=pending, today=ledger.today())


class Count(BaseModel):
    counted: Decimal
    remarks: str = Field(default="", max_length=500)


def snapshot(db, day):
    daily = admin_service.get_booking_stats(db, day)["daily"]
    return round(daily["cash"] * 100), [p["id"] for p in daily["transactions"]]


@router.get("/closing/{day}", dependencies=[Depends(require_manager)])
def closing(day: date, db: Session = Depends(get_db)):
    return closing_info(stall_rows(db, Closing).filter_by(day=day.isoformat()).first())


@router.put("/closing/{day}")
def submit(day: date, data: Count, db: Session = Depends(get_db), user=Depends(require_manager)):
    operations.lock_stall(db)
    if day > ledger.today():
        raise HTTPException(422, "Future closing")
    row = stall_rows(db, Closing).filter_by(day=day.isoformat()).first()
    if row and row.approved_at:
        raise HTTPException(409, "Already approved")
    expected, movements = snapshot(db, day)
    counted = ledger.paise(abs(data.counted)) * (-1 if data.counted < 0 else 1)
    if expected != counted and not data.remarks.strip():
        raise HTTPException(422, "Explain the cash difference")
    if not row:
        row = Closing(stall_id=db.info["stall_id"], season=db.info["season"], day=day.isoformat())
        db.add(row)
    row.expected, row.counted, row.movements = expected, counted, movements
    row.remarks, row.submitted_by, row.submitted_at = data.remarks.strip(), user.username, datetime.utcnow()
    operations.log(db, "APPROVE_CLOSING" if row.approved_at else "SUBMIT_CLOSING", f"{day} · {row.counted/100:.2f}")
    db.commit()
    return closing_info(row)


@router.post("/closing/{day}/approve")
def approve(day: date, submitted: datetime, db: Session = Depends(get_db), user=Depends(require_superadmin)):
    operations.lock_stall(db)
    row = stall_rows(db, Closing).filter_by(day=day.isoformat()).first()
    if not row or row.approved_at or submitted.isoformat() != row.submitted_at.isoformat():
        raise HTTPException(409, "Reload the latest closing")
    if (row.expected, row.movements) != snapshot(db, day):
        raise HTTPException(409, "Transactions changed. Submit a new count.")
    row.approved_at, row.approved_by = datetime.utcnow(), user.username
    operations.log(db, "APPROVE_CLOSING" if row.approved_at else "SUBMIT_CLOSING", f"{day} · {row.counted/100:.2f}")
    db.commit()
    return closing_info(row)


@router.post("/reviews/{review_id}")
def decide(review_id: int, accept: bool, db: Session = Depends(get_db), user=Depends(require_manager)):
    from app.schemas.booking import CancelRequest, RefundRequest
    from app.services import booking_service
    operations.lock_stall(db)
    row = stall_rows(db, Review).filter_by(id=review_id, decision=None).first()
    if not row:
        raise HTTPException(404, "No pending request")
    row.decision = "APPROVED" if accept else "DECLINED"
    row.reviewer = user.username
    operations.log(db, row.decision + "_" + row.operation, row.booking_id)
    if accept:
        fields = dict(refundAmount=Decimal(row.amount)/100, expectedNet=Decimal(row.expected)/100,
                      refundMode=row.mode)
        data = (CancelRequest(**fields, cancellationReason=row.reason) if row.operation == "CANCEL"
                else RefundRequest(**fields, reason=row.reason))
        result = booking_service.change_money(db, row.booking_id, user, user.display_name or user.username,
                                              row.operation, data)
        if not result["success"]:
            raise HTTPException(409, "Booking no longer exists")
    else:
        db.commit()
    return {"success": True}


@router.get("/activity", dependencies=[Depends(require_superadmin)])
def activity(before: int | None = None, db: Session = Depends(get_db)):
    query = db.query(AdminEvent, Stall.stall_name).outerjoin(Stall, Stall.id == AdminEvent.stall_id)
    if before:
        query = query.filter(AdminEvent.id < before)
    return [dict(id=e.id, actor=e.actor, stall=name, action=e.action, subject=e.subject,
                 time=ledger.local_time(e.occurred_at))
            for e, name in query.order_by(AdminEvent.id.desc()).limit(50)]


@router.get("/bookings", dependencies=[Depends(require_superadmin)])
def search(q: str = Query("", max_length=120), category: str = "", stall: int | None = None,
           year: int | None = None, page: int = Query(1, ge=1, le=1000000), db: Session = Depends(get_db)):
    query = db.query(Booking, Stall.stall_name).join(Stall, Stall.id == Booking.stall_id)
    if stall:
        query = query.filter(Booking.stall_id == stall)
    if year:
        query = query.filter(Booking.season == year)
    if q.strip():
        query = query.filter(or_(*(field.icontains(q.strip(), autoescape=True)
                                  for field in (Booking.customer_name, Booking.booking_id,
                                                Booking.mobile_number, Booking.statue_number))))
    if category == "outstanding":
        query = query.filter(Booking.balance_amount > 0, Booking.booking_status != "CANCELLED")
    elif category == "refunds":
        query = query.filter(Booking.transactions.any(Payment.kind == "REFUND"))
    elif category == "pending":
        query = query.filter(Booking.fulfillment != "COMPLETED", Booking.booking_status != "CANCELLED")
    elif category:
        query = query.filter(Booking.booking_status == category)
    rows = query.order_by(Booking.id.desc()).offset((page-1)*50).limit(51).all()
    return dict(more=len(rows)>50, rows=[
        dict(id=b.booking_id, day=b.booking_date, name=b.customer_name, mobile=b.mobile_number,
             season=b.season, stall=name, stallId=b.stall_id, statue=b.statue_number, status=b.booking_status,
             delivery=b.fulfillment, value=b.total_amount, net=b.advance_amount, due=b.balance_amount,
             refunds=sum(p.amount_paise for p in ledger.entries(b) if p.kind == "REFUND")/100)
        for b, name in rows[:50]])


@router.get("/counts/{day}")
def counts(day: date, db: Session = Depends(get_db), user=Depends(get_current_admin)):
    query = stall_rows(db, CashCount).filter_by(day=day.isoformat())
    if user.role == "owner":
        query = query.filter_by(actor_id=user.id)
    return [dict(id=c.actor_id, name=c.actor, counted=c.counted/100, notes=c.remarks,
                 submitted=ledger.local_time(c.submitted_at)) for c in query.order_by(CashCount.id)]


@router.put("/counts/{day}")
def hand_in(day: date, data: Count, db: Session = Depends(get_db), user=Depends(get_current_admin)):
    operations.lock_stall(db)
    if day > ledger.today():
        raise HTTPException(422, "Future count")
    if stall_rows(db, Closing).filter_by(day=day.isoformat()).first():
        raise HTTPException(409, "Manager has already submitted this day")
    row = stall_rows(db, CashCount).filter_by(actor_id=user.id, day=day.isoformat()).first()
    if not row:
        row = CashCount(stall_id=db.info["stall_id"], season=db.info["season"], day=day.isoformat(),
                        actor_id=user.id, actor=user.username)
        db.add(row)
    row.counted = ledger.paise(data.counted)
    row.remarks = data.remarks.strip()
    row.submitted_at = datetime.utcnow()
    operations.log(db, "CASH_COUNT", f"{day} · {row.counted/100:.2f}")
    db.commit()
    return {"success": True}


class Correction(BaseModel):
    reason: str = Field(min_length=1, max_length=500)
    approvedAt: str


@router.post("/closing/{day}/reopen")
def reopen(day: date, data: Correction, db: Session = Depends(get_db), user=Depends(require_superadmin)):
    operations.lock_stall(db)
    row = stall_rows(db, Closing).filter_by(day=day.isoformat()).first()
    if not row or not row.approved_at or data.approvedAt != row.approved_at.isoformat()+"Z":
        raise HTTPException(409, "Refresh the closing")
    if not data.reason.strip():
        raise HTTPException(422, "Provide a reason")
    operations.log(db, "REOPEN_CLOSING", f"{day} · {row.counted/100:.2f} · {data.reason.strip()}")
    row.approved_at = row.approved_by = None
    row.submitted_at = datetime.utcnow()
    db.commit()
    return closing_info(row)
