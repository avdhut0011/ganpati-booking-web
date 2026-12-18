from fastapi import HTTPException
from app.services import ledger, operations
from app.models.booking import Payment
from app.routers.files import file_url
from app.database import stall_rows
from sqlalchemy.orm import Session
from sqlalchemy import or_, case
from datetime import datetime
from app.models.booking import Booking
from app.models.stall import Stall
from app.schemas.booking import CreateBookingRequest
from app.services.image_service import save_statue_image
from app.services.pdf_service import generate_marathi_pdf

from app.services import admin_service

def _get_pdf_context(db: Session) -> dict:
    """Fetch active owner names and stall details for PDF generation (excludes superadmin)."""
    owner_names = admin_service.get_active_owner_names(db)
    
    stall = db.get(Stall, db.info["stall_id"])
    ctx = {"ownerNames": owner_names}
    if stall:
        ctx["stallName"] = stall.stall_name
        ctx["stallNumber"] = stall.stall_number
        ctx["locationAddress"] = stall.location_address
        ctx["contactPhone"] = stall.contact_phone
    return ctx

def validate_statue_unique(db: Session, statue_number: str, exclude_booking_id: str = None) -> tuple[bool, str]:
    existing = operations.occupied(db, statue_number, exclude_booking_id)
    if existing:
        return False, f"मूर्ती क्रमांक '{statue_number}' आधीच बूक आहे (आयडी: {existing.booking_id}, ग्राहक: {existing.customer_name})"
    return True, ""

def create_booking(db: Session, data: CreateBookingRequest, user) -> dict:
    price = ledger.paise(data.totalAmount)
    deposit = ledger.paise(data.advanceAmount)
    if not price or deposit > price:
        raise HTTPException(422, "Enter a positive total and an advance no greater than the total")
    ledger.method(data.paymentMode)
    operations.lock_stall(db, active=True)
    data.statueNumber = data.statueNumber.strip()
    is_valid, msg = validate_statue_unique(db, data.statueNumber)
    if not is_valid:
        return {
            "success": False,
            "message": msg,
            "bookingId": "",
            "pdfUrl": "",
            "pdfBase64": "",
            "balanceAmount": 0
        }
        
    operations.ensure_statue(db, data.statueNumber, price)
    booking_id = operations.next_reference(db)
    image_url = save_statue_image(data.statueImageBase64, booking_id)
    
    total, advance = price / 100, deposit / 100
    balance = (price - deposit) / 100
    status = "PAID" if balance <= 0 else "BOOKED"
    
    booking_date = data.bookingDate if data.bookingDate else ledger.today().strftime("%d/%m/%Y")
    
    pdf_context = _get_pdf_context(db)
    pdf_data = generate_marathi_pdf({
        "bookingId": booking_id,
        "bookingDate": booking_date,
        "customerName": data.customerName,
        "mobileNumber": data.mobileNumber,
        "emailId": data.emailId or "-",
        "statueNumber": data.statueNumber,
        "totalAmount": total,
        "advanceAmount": advance,
        "balanceAmount": balance,
        "paymentMode": data.paymentMode,
        "bookedByOwner": data.bookedByOwner,
        "status": status,
        "imageBase64": data.statueImageBase64,
        **pdf_context
    })
    
    new_booking = Booking(
        season=db.info["season"],
        stall_id=db.info["stall_id"],
        booking_id=booking_id,
        booking_date=booking_date,
        customer_name=data.customerName,
        mobile_number=data.mobileNumber,
        email_id=data.emailId or "-",
        statue_number=data.statueNumber,
        statue_image_url=image_url,
        total_amount=total,
        advance_amount=advance,
        balance_amount=balance,
        payment_mode=data.paymentMode,
        booked_by_owner=data.bookedByOwner,
        booking_status=status,
        pdf_bill_url=pdf_data.get("pdfUrl", "")
    )
    
    db.add(new_booking)
    db.flush()
    if deposit:
        ledger.record(db, new_booking, user, data.bookedByOwner, "ADVANCE", deposit, data.paymentMode)
    operations.audit(db, new_booking, user, "CREATE")
    db.commit()
    db.refresh(new_booking)
    
    return {
        "success": True,
        "bookingId": booking_id,
        "pdfUrl": file_url(new_booking, "pdf"),
        "pdfBase64": pdf_data.get("pdfBase64", ""),
        "balanceAmount": balance,
        "message": f"बुकिंग यशस्वीरीत्या नोंदवले गेले! बुकिंग आयडी: {booking_id}"
    }

def refresh_receipt(db, b):
    rows = ledger.entries(b)
    refunded = sum(p.amount_paise for p in rows if p.kind == "REFUND")
    pdf = generate_marathi_pdf({
        "bookingId": b.booking_id, "bookingDate": b.booking_date,
        "customerName": b.customer_name, "mobileNumber": b.mobile_number,
        "emailId": b.email_id or "-", "statueNumber": b.statue_number,
        "totalAmount": b.total_amount, "advanceAmount": b.advance_amount,
        "balanceAmount": b.balance_amount, "refundedAmount": refunded / 100,
        "paymentMode": b.final_payment_mode or b.payment_mode,
        "bookedByOwner": b.booked_by_owner, "status": b.booking_status,
        **_get_pdf_context(db)
    })
    b.pdf_bill_url = pdf.get("pdfUrl") or ""


def change_money(db, booking_id, user, owner, operation, data):
    operations.lock_stall(db)
    b = ledger.locked_booking(db, booking_id)
    if not b:
        return {"success": False, "message": "बुकिंग सापडले नाही"}
    paying = operation == "PAYMENT"
    cancelling = operation == "CANCEL"
    raw = data.amount if paying else data.refundAmount
    if not paying and data.refundAmount and not (data.reason or "").strip():
        raise HTTPException(422, "Please enter the reason for this refund")
    if raw is None:
        raise HTTPException(422, "Enter the amount collected")
    amount = ledger.paise(raw)
    if not amount and not cancelling:
        raise HTTPException(422, "Amount must be positive")
    mode = data.mode if paying else data.refundMode
    key = f"{operation}:{data.requestId}" if data.requestId else None
    if key:
        previous = stall_rows(db, Payment).filter_by(request_id=key).first()
        if previous:
            if (previous.booking_row_id != b.id or previous.recorded_by != user.id
                    or previous.amount_paise != amount or previous.mode != ledger.method(mode)
                    or previous.collector != owner or (not paying and previous.reason != data.reason)):
                raise HTTPException(409, "Request ID already used for another transaction")
            return result(b, "ही नोंद आधीच जतन झाली आहे.")

    before = operations.snapshot(b)
    if cancelling and b.fulfillment in ("DISPATCHED", "COMPLETED"):
        raise HTTPException(409, "Dispatch or handover already recorded")
    rows = ledger.materialize(db, b)
    net = sum(ledger.signed(p) for p in rows)
    if net != ledger.paise(b.advance_amount, legacy=True):
        raise HTTPException(409, "Payment history and balance disagree. Review this booking.")
    if data.expectedNet is not None and ledger.paise(data.expectedNet) != net:
        raise HTTPException(409, "रक्कम बदलली आहे. बुकिंग पुन्हा शोधा.")
    if user.role == "owner" and not paying:
        from app.models.operations import Review
        if cancelling != (b.booking_status in ("BOOKED", "PAID")):
            raise HTTPException(409, "Booking status changed")
        if amount > net:
            raise HTTPException(422, "Refund exceeds the amount held")
        if stall_rows(db, Review).filter_by(booking_id=booking_id, decision=None).first():
            raise HTTPException(409, "Awaiting manager review")
        db.add(Review(stall_id=b.stall_id, season=b.season, booking_id=booking_id,
                      operation=operation, amount=amount, expected=net, mode=ledger.method(data.refundMode),
                      requester=user.username, reason=(data.reason or "").strip()[:500]))
        operations.log(db, "REQUEST_" + operation, booking_id)
        db.commit()
        return {"success": True, "pending": True, "message": "मंजुरीसाठी पाठवले. अद्याप व्यवहार झालेला नाही."}
    if paying:
        if b.booking_status != "BOOKED":
            raise HTTPException(409, "Only open bookings accept payments")
        price = ledger.paise(b.total_amount, legacy=True)
        if amount > price - net:
            raise HTTPException(422, "Payment exceeds the outstanding balance")
        payment = ledger.record(db, b, user, owner, "PAYMENT", amount, mode, key)
        net += amount
        b.balance_amount = (price - net) / 100
        b.booking_status = "PAID" if price == net else "BOOKED"
        b.final_payment_date = ledger.local_time(payment.occurred_at).strftime("%d/%m/%Y")
        b.final_payment_mode, b.final_payment_owner = mode, owner
        message = f"₹{amount/100:,.2f} जमा झाले. बाकी ₹{b.balance_amount:,.2f}"
    else:
        if cancelling:
            if b.booking_status not in ("BOOKED", "PAID"):
                raise HTTPException(409, "Already cancelled")
            b.booking_status = "CANCELLED"
            b.fulfillment = "CANCELLED"
            b.cancellation_reason = data.reason or "ग्राहकाची विनंती"
            b.cancellation_owner = owner
            b.cancellation_timestamp = datetime.utcnow()
        elif b.booking_status != "CANCELLED":
            raise HTTPException(409, "Only cancelled bookings can be refunded")
        if amount > net:
            raise HTTPException(422, "Refund exceeds the amount held")
        if amount:
            ledger.record(db, b, user, owner, "REFUND", amount, mode, key, data.reason)
        net -= amount
        b.balance_amount = 0
        message = f"बुकिंग रद्द • परत केले ₹{amount/100:,.2f} • ठेवले ₹{net/100:,.2f}"
    b.advance_amount = net / 100
    refresh_receipt(db, b)
    operations.audit(db, b, user, operation, before)
    db.commit()
    return result(b, message)


def result(b, message):
    return {"success": True, "message": message, "pdfUrl": file_url(b, "pdf"),
            "booking": _booking_to_dict(b)}


def _booking_to_dict(b: Booking) -> dict:
    """Serialize a Booking ORM object to a camelCase dict safe for JSON."""
    rows = ledger.entries(b)
    return {
        **operations.handover_fields(b),
        "transactions": [ledger.as_dict(p) for p in rows],
        "grossAmount": sum(p.amount_paise for p in rows if p.kind != "REFUND") / 100,
        "refundedAmount": sum(p.amount_paise for p in rows if p.kind == "REFUND") / 100,
        "id": b.id,
        "rowIndex": b.id,
        "bookingId": b.booking_id or "",
        "bookingDate": b.booking_date or "",
        "customerName": b.customer_name or "",
        "mobileNumber": b.mobile_number or "",
        "emailId": b.email_id or "-",
        "statueNumber": b.statue_number or "",
        "statueImageUrl": file_url(b, "photo"),
        "totalAmount": float(b.total_amount or 0),
        "advanceAmount": float(b.advance_amount or 0),
        "balanceAmount": 0 if b.booking_status == "CANCELLED" else float(b.balance_amount or 0),
        "paymentMode": b.payment_mode or "",
        "bookedByOwner": b.booked_by_owner or "",
        "bookingStatus": b.booking_status or "BOOKED",
        "pdfBillUrl": file_url(b, "pdf"),
        "finalPaymentDate": b.final_payment_date or "",
        "finalPaymentMode": b.final_payment_mode or "",
        "cancellationReason": b.cancellation_reason or "",
        "createdTimestamp": b.created_timestamp.strftime("%Y-%m-%d %H:%M:%S") if getattr(b, 'created_timestamp', None) else "",
        "finalPaymentOwner": b.final_payment_owner or "",
        "cancellationOwner": b.cancellation_owner or "",
        "cancellationTimestamp": b.cancellation_timestamp.strftime("%Y-%m-%d %H:%M:%S") if getattr(b, 'cancellation_timestamp', None) else "",
    }

def search_booking(db: Session, query: str) -> dict:
    search_term = f"%{query}%"
    booking = stall_rows(db, Booking).filter(
        or_(
            Booking.booking_id == query,
            Booking.mobile_number == query,
            Booking.customer_name.ilike(search_term),
            Booking.statue_number.ilike(search_term)
        )
    ).order_by(case((Booking.booking_id == query, 0), (Booking.booking_status == "CANCELLED", 2),
                    else_=1), Booking.id.desc()).first()
    if not booking:
        return {"success": False, "booking": None, "message": f"'{query}' साठी कोणतेही जुळणारे बुकिंग रेकॉर्ड सापडले नाही."}
    return {"success": True, "booking": _booking_to_dict(booking), "message": "बुकिंग सापडली"}

def get_all_bookings(db: Session) -> list:
    bookings = stall_rows(db, Booking).order_by(Booking.id.desc()).all()
    return [_booking_to_dict(b) for b in bookings]
