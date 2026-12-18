"""Stall-scoped money movement. Store positive integer paise and sign refunds on read."""
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from fastapi import HTTPException
from app.database import stall_rows
from app.models.booking import Booking, Payment
from app.models.admin import AdminUser

IST = timezone(timedelta(hours=5, minutes=30))
MODES = {"CASH": "CASH", "कॅश": "CASH", "UPI": "UPI", "BANK": "BANK",
         "ONLINE": "BANK", "ऑनलाईन": "BANK", "ऑनलाइन": "BANK"}


def paise(value, *, legacy=False):
    try:
        number = Decimal(str(value))
        if not number.is_finite() or number < 0 or number > 999999999999:
            raise ValueError
        rounded = number.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if not legacy and number != rounded:
            raise ValueError
        return int(rounded * 100)
    except (InvalidOperation, ValueError):
        raise HTTPException(422, "Use a non-negative amount with at most two decimal places")


def method(value):
    mode = MODES.get((value or "").strip().upper())
    if not mode:
        raise HTTPException(422, "Choose Cash, UPI or Bank")
    return mode


def local_time(utc):
    return utc.replace(tzinfo=timezone.utc).astimezone(IST)


def today():
    return datetime.now(IST).date()


def locked_booking(db, booking_id):
    query = stall_rows(db, Booking).filter(Booking.booking_id == booking_id)
    # SQLite has no FOR UPDATE. Obtain the writer lock before reading balances.
    if db.get_bind().dialect.name == "sqlite":
        query.update({Booking.id: Booking.id}, synchronize_session=False)
    return query.with_for_update().populate_existing().first()


def entries(booking):
    rows = [p for p in booking.transactions if p.stall_id == booking.stall_id]
    if not rows and booking.advance_amount:
        # Old snapshots cannot establish who took which installment or when.
        rows = [Payment(stall_id=booking.stall_id, booking_row_id=booking.id,
                        amount_paise=paise(booking.advance_amount, legacy=True),
                        kind="OPENING", mode="UNKNOWN", request_id=f"opening:{booking.id}")]
    return rows


def materialize(db, booking):
    rows = entries(booking)
    if rows and rows[0].id is None:
        db.add(rows[0])
        db.flush()
        db.expire(booking, ["transactions"])
    return rows


def signed(row):
    return -row.amount_paise if row.kind == "REFUND" else row.amount_paise


def as_dict(row):
    return {"id": row.id, "kind": row.kind, "mode": row.mode,
            "amountPaise": signed(row), "collector": row.collector,
            "collectorId": row.collector_id, "recordedBy": row.recorded_by,
            "timestamp": local_time(row.occurred_at).isoformat() if row.occurred_at else None,
            "reason": row.reason}


def record(db, booking, user, owner, kind, amount, mode, key=None, reason=None):
    from app.models.operations import Closing
    timestamp = datetime.utcnow()
    day = local_time(timestamp).date().isoformat()
    if stall_rows(db, Closing).filter_by(day=day).filter(Closing.approved_at.isnot(None)).first():
        raise HTTPException(409, "This day is already approved. Record the transaction on the next open day.")
    collector = user
    if user.role == "superadmin" and owner != (user.display_name or user.username):
        candidates = [u for u in stall_rows(db, AdminUser).filter(AdminUser.role.in_(("owner", "stall_admin")), AdminUser.is_active.is_(True))
                      if (u.display_name or u.username) == owner]
        if len(candidates) != 1:
            raise HTTPException(409, "Choose an unambiguous active collector")
        collector = candidates[0]
    row = Payment(stall_id=booking.stall_id, booking_row_id=booking.id,
                  kind=kind, amount_paise=amount, mode=method(mode), collector=owner,
                  collector_id=collector.id, recorded_by=user.id, occurred_at=timestamp,
                  request_id=key, reason=reason)
    db.add(row)
    db.flush()
    db.expire(booking, ["transactions"])
    return row


def summarize(bookings, day=None):
    day = day or today()
    owners, daily = {}, {}
    totals = defaultdict(int)
    movements = []

    def owner(mapping, name, uid=None):
        key = uid if uid is not None else name
        return mapping.setdefault(key, dict(name=name, id=uid, count=0, cash=0, upi=0,
                                            bank=0, refunds=0, gross=0, total=0))

    def add(target, p):
        value = signed(p)
        target[p.mode.lower()] += value
        target["total"] += value
        target["refunds" if value < 0 else "gross"] += abs(value)

    for b in bookings:
        rows = entries(b)
        net = sum(map(signed, rows))
        totals[b.booking_status] += 1
        if b.booking_status == "CANCELLED":
            totals["retained"] += net
        else:
            totals["active"] += net
            totals["business"] += paise(b.total_amount, legacy=True)
            totals["pending"] += paise(b.balance_amount, legacy=True)
        if b.booking_date == day.strftime("%d/%m/%Y"):
            totals["today_count"] += 1
        for p in rows:
            add(totals, p)
            if p.kind == "OPENING":
                continue
            add(owner(owners, p.collector, p.collector_id), p)
            if local_time(p.occurred_at).date() == day:
                add(owner(daily, p.collector, p.collector_id), p)
                movements.append({**as_dict(p), "bookingId": b.booking_id})
    # Sales count belongs to the original seller. Collection totals follow each receipt.
    by_name = defaultdict(list)
    for item in owners.values():
        by_name[item["name"]].append(item)
    for b in bookings:
        matches = by_name[b.booked_by_owner]
        seller = matches[0] if len(matches) == 1 else owner(owners, b.booked_by_owner or "Unknown")
        seller["count"] += 1

    def money(row):
        return {k: v if k in ("id", "name", "count") else v / 100 for k, v in row.items()}

    closing = {k: sum(o[k] for o in daily.values()) / 100
               for k in ("cash", "upi", "bank", "refunds", "gross", "total")}
    closing.update(date=day.isoformat(), owners=[money(o) for o in daily.values()],
                   transactions=sorted(movements, key=lambda p: p["id"], reverse=True))
    return dict(total_bookings=len(bookings), booked_count=totals["BOOKED"],
                paid_count=totals["PAID"], cancelled_count=totals["CANCELLED"],
                total_business_value=totals["business"]/100, active_received=totals["active"]/100,
                total_received=totals["total"]/100, total_revenue=totals["total"]/100,
                total_cash_received=totals["cash"]/100, total_upi_received=totals["upi"]/100,
                total_bank_received=totals["bank"]/100, total_pending_balance=totals["pending"]/100,
                retained=totals["retained"]/100, gross=totals["gross"]/100,
                refunds=totals["refunds"]/100, opening=totals["unknown"]/100,
                owner_stats=[money(o) for o in owners.values()], today_count=totals["today_count"],
                daily=closing)
