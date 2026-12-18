from datetime import date
from app.services import ledger, operations
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from app.database import get_db, stall_rows
from app.schemas.admin import (
    CreateOwnerRequest,
    UpdateOwnerRequest, ChangePasswordRequest, AdminStatsResponse
)
from app.auth.jwt import user_token
from app.auth.dependencies import get_current_admin, require_superadmin, require_manager
from app.services import admin_service, booking_service, ai_analytics_service
from app.models.admin import AdminUser
from app.models.booking import Booking

router = APIRouter(prefix="/api/admin", tags=["Admin"])

@router.get("/active-owners")
def active_owners(db: Session = Depends(get_db), user: AdminUser = Depends(get_current_admin)):
    names = admin_service.get_active_owner_names(db)
    return names or [user.display_name or user.username]


@router.post("/login")
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user, error_msg = admin_service.authenticate_admin(db, form_data.username, form_data.password)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=error_msg or "लॉगिन अयशस्वी. युझरनेम किंवा पासवर्ड चुकीचा आहे.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    operations.log(db, "LOGIN", user.username, user.stall_id, user)
    db.commit()
    access_token = user_token(user)
    user_dict = admin_service._admin_to_dict(user)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": user_dict
    }

@router.get("/me")
def get_me(db: Session = Depends(get_db), current_user: AdminUser = Depends(get_current_admin)):
    return {**admin_service._admin_to_dict(current_user),
            "season": db.info["season"], "activeYear": db.info["active_year"],
            "stall": admin_service.get_stall_by_id(db, db.info["stall_id"])}


@router.put("/me")
def update_profile(data: UpdateOwnerRequest, db: Session = Depends(get_db),
                   current_user: AdminUser = Depends(get_current_admin)):
    name = (data.displayName or data.display_name or "").strip()
    if not name:
        raise HTTPException(422, "Display name required")
    current_user.display_name = name
    db.commit()
    return admin_service._admin_to_dict(current_user)


@router.get("/owners")
def get_all_owners(db: Session = Depends(get_db), current_user: AdminUser = Depends(require_manager)):
    return admin_service.get_all_owners(db)

@router.post("/owners")
def create_owner(data: CreateOwnerRequest, db: Session = Depends(get_db), current_user: AdminUser = Depends(require_manager)):
    return admin_service.create_admin_user(db, data, current_user)

@router.put("/owners/{owner_id}")
def update_owner(owner_id: int, data: UpdateOwnerRequest, db: Session = Depends(get_db), current_user: AdminUser = Depends(require_manager)):
    user = admin_service.update_owner(db, owner_id, data, current_user)
    if not user:
        raise HTTPException(status_code=404, detail="युझर सापडला नाही")
    return user

@router.delete("/owners/{owner_id}")
def delete_owner(owner_id: int, db: Session = Depends(get_db), current_user: AdminUser = Depends(require_manager)):
    if not admin_service.update_owner(db, owner_id, UpdateOwnerRequest(isActive=False), current_user):
        raise HTTPException(status_code=404, detail="युझर सापडला नाही")
    return {"success": True, "message": "खाते निष्क्रीय केले"}

@router.get("/bookings")
def get_all_bookings_admin(db: Session = Depends(get_db), current_user: AdminUser = Depends(get_current_admin)):
    bookings = booking_service.get_all_bookings(db)
    return {"success": True, "bookings": bookings}

@router.put("/bookings/{booking_id}")
def update_booking(booking_id: str, data: dict, db: Session = Depends(get_db), current_user: AdminUser = Depends(get_current_admin)):
    operations.lock_stall(db)
    booking = ledger.locked_booking(db, booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail="बुकिंग सापडले नाही")
    
    if booking.fulfillment in ("DISPATCHED", "COMPLETED"):
        raise HTTPException(409, "Dispatched or completed booking is locked")
    before = operations.snapshot(booking)
    if ("advanceAmount" in data and ledger.paise(data["advanceAmount"]) != ledger.paise(booking.advance_amount, legacy=True)
            or data.get("bookingStatus", booking.booking_status) != booking.booking_status):
        raise HTTPException(409, "Use payment, cancellation or refund actions to change financial history")
    for key, attr in {"customerName": "customer_name", "mobileNumber": "mobile_number",
                      "emailId": "email_id", "statueNumber": "statue_number"}.items():
        if key in data:
            if not isinstance(data[key], str):
                raise HTTPException(422, "Invalid booking details")
            setattr(booking, attr, data[key])

    if booking.booking_status != "CANCELLED":
        valid, message = booking_service.validate_statue_unique(db, booking.statue_number, booking_id)
        if not valid:
            raise HTTPException(409, message)

    price = ledger.paise(data["totalAmount"]) if "totalAmount" in data else ledger.paise(booking.total_amount, legacy=True)
    net = sum(map(ledger.signed, ledger.entries(booking)))
    if not price or price < net:
        raise HTTPException(422, "Total must be positive and cover all payments")
    if booking.booking_status != "BOOKED" and price != ledger.paise(booking.total_amount, legacy=True):
        raise HTTPException(409, "Settled or cancelled price cannot be edited")
    if before["statue_number"] != booking.statue_number:
        operations.lock_stall(db, active=True)
        if booking.booking_status == "CANCELLED":
            raise HTTPException(409, "Cancelled statue number cannot be changed")
        operations.ensure_statue(db, before["statue_number"], ledger.paise(booking.total_amount, legacy=True))
        booking.statue_number = booking.statue_number.strip()
        operations.ensure_statue(db, booking.statue_number, price)
    booking.total_amount = price / 100
    if booking.booking_status == "BOOKED":
        booking.balance_amount = (price - net) / 100
        if price == net:
            booking.booking_status = "PAID"
    operations.audit(db, booking, current_user, "EDIT", before)
    booking_service.refresh_receipt(db, booking)
    db.commit()
    db.refresh(booking)
    return {"success": True, "message": "बुकिंग यशस्वीरित्या अपडेट झाले", "booking": booking_service._booking_to_dict(booking)}

@router.delete("/bookings/{booking_id}")
def hard_delete_booking(booking_id: str, db: Session = Depends(get_db), current_user: AdminUser = Depends(require_superadmin)):
    operations.lock_stall(db)
    booking = ledger.locked_booking(db, booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail="बुकिंग सापडले नाही")
    if ledger.entries(booking) or booking.booking_status == "CANCELLED":
        raise HTTPException(409, "Financial history is protected. Cancel the booking instead.")
    operations.audit(db, booking, current_user, "DELETE", operations.snapshot(booking))
    db.delete(booking)
    db.commit()
    return {"success": True, "message": "बुकिंग कायमस्वरूपी हटवले"}

@router.get("/stats")
def get_stats(day: date | None = None, db: Session = Depends(get_db), current_user: AdminUser = Depends(require_manager)):
    return admin_service.get_booking_stats(db, day)

@router.get("/export/csv")
def export_csv(db: Session = Depends(get_db), current_user: AdminUser = Depends(require_manager)):
    csv_content = admin_service.export_bookings_csv(db)
    operations.log(db, "EXPORT", db.info["season"])
    db.commit()
    return StreamingResponse(
        iter([csv_content]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=bookings.csv"}
    )

@router.post("/change-password")
def change_password(data: ChangePasswordRequest, db: Session = Depends(get_db), current_user: AdminUser = Depends(get_current_admin)):
    if not admin_service.change_password(db, current_user, data.current_password, data.new_password):
        raise HTTPException(status_code=400, detail="सध्याचा पासवर्ड चुकीचा आहे")
    return {"success": True, "message": "पासवर्ड यशस्वीरित्या बदलला"}

# ==================== AI BUSINESS INTELLIGENCE ENDPOINTS ====================

@router.get("/ai/insights")
def get_ai_insights(language: str = "mr", db: Session = Depends(get_db), current_user: AdminUser = Depends(require_manager)):
    """Generate comprehensive business intelligence insights powered by Gemini 1.5 Flash."""
    return ai_analytics_service.generate_ai_business_insights(db, "en" if language == "en" else "mr")

@router.post("/ai/query")
def post_ai_query(payload: dict, db: Session = Depends(get_db), current_user: AdminUser = Depends(require_manager)):
    """Answer natural language business query from stall owners."""
    query = payload.get("query", "")
    return ai_analytics_service.ask_ai_query(db, query, "en" if payload.get("language") == "en" else "mr")

@router.get("/ai/status")
def get_ai_status(current_user: AdminUser = Depends(require_manager)):
    """Check if Gemini API key is configured."""
    key = ai_analytics_service.get_gemini_api_key()
    return {
        "configured": bool(key),
        "keyMasked": f"{key[:4]}...{key[-4:]}" if current_user.role == "superadmin" and len(key) >= 8 else ("Configured" if key else "")
    }

@router.post("/ai/api-key")
def set_ai_api_key(payload: dict, current_user: AdminUser = Depends(require_superadmin)):
    """Save and validate new Gemini API key."""
    api_key = payload.get("apiKey", "")
    res = ai_analytics_service.save_gemini_api_key(api_key)
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("message", "API Key सेव्ह करताना त्रुटी आली."))
    return res

