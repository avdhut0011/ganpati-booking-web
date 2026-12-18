from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.auth.dependencies import get_current_admin
from app.database import get_db
from app.schemas.booking import (
    CreateBookingRequest, BookingListResponse, BookingSearchResponse,
    MarkPaidRequest, CancelRequest, RefundRequest
)
from app.services import booking_service, admin_service
from app.models.admin import AdminUser
from typing import Dict, Any

router = APIRouter(prefix="/api/bookings", tags=["Bookings"], dependencies=[Depends(get_current_admin)])

def actor(db, user, requested):
    if user.role == "superadmin" and requested in admin_service.get_active_owner_names(db):
        return requested
    return user.display_name or user.username


@router.post("/", response_model=Dict[str, Any])
def create_booking(data: CreateBookingRequest, db: Session = Depends(get_db),
                   user: AdminUser = Depends(get_current_admin)):
    data.bookedByOwner = actor(db, user, data.bookedByOwner)
    return booking_service.create_booking(db, data, user)

@router.get("/", response_model=BookingListResponse)
def get_all_bookings(db: Session = Depends(get_db)):
    bookings = booking_service.get_all_bookings(db)
    return {"success": True, "bookings": bookings}

@router.get("/search", response_model=BookingSearchResponse)
def search_booking(q: str, db: Session = Depends(get_db)):
    return booking_service.search_booking(db, q)

@router.patch("/{booking_id}/pay", response_model=Dict[str, Any])
def mark_booking_paid(booking_id: str, data: MarkPaidRequest, db: Session = Depends(get_db),
                      user: AdminUser = Depends(get_current_admin)):
    return booking_service.change_money(db, booking_id, user, actor(db, user, data.owner), "PAYMENT", data)

@router.patch("/{booking_id}/cancel", response_model=Dict[str, Any])
def cancel_booking(booking_id: str, data: CancelRequest, db: Session = Depends(get_db),
                      user: AdminUser = Depends(get_current_admin)):
    return booking_service.change_money(db, booking_id, user, actor(db, user, data.owner), "CANCEL", data)


@router.post("/{booking_id}/refund")
def refund(booking_id: str, data: RefundRequest, db: Session = Depends(get_db),
           user: AdminUser = Depends(get_current_admin)):
    return booking_service.change_money(db, booking_id, user, actor(db, user, data.refundOwner),
                                        "REFUND", data)
