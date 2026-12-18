from app.services.operations import log
from sqlalchemy.orm import Session
from sqlalchemy import func
import io
import csv
import bcrypt
from app.models.admin import AdminUser
from app.models.booking import Booking
from app.models.stall import Stall
from app.schemas.admin import CreateOwnerRequest, UpdateOwnerRequest
from app.schemas.stall import ProvisionStallRequest, UpdateStallRequest
from app.auth.jwt import user_token
from app.database import stall_rows
from fastapi import HTTPException


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bool(hashed_password and len(plain_password.encode()) <= 72 and
                bcrypt.checkpw(plain_password.encode(), hashed_password.encode()))


def get_password_hash(password: str) -> str:
    if len(password.strip()) < 10 or len(password.encode()) > 72:
        raise HTTPException(422, "Use at least 10 characters and at most 72 UTF-8 bytes")
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def authenticate_admin(db: Session, username: str, password: str):
    name = username.strip().lower()
    users = db.query(AdminUser).filter(func.lower(AdminUser.username) == name).all()
    if not users:
        users = db.query(AdminUser).filter(func.lower(AdminUser.display_name) == name).all()
    user = users[0] if len(users) == 1 else None
    if not user or not user.is_active or not verify_password(password, user.hashed_password):
        return None, "Invalid login"
    # Previously shipped demo passwords must be retired by a local operator.
    if password in {"admin123", "shiv123", "rahul123", "harshad123"}:
        return None, "Default password disabled. Ask the administrator to reset it."
    stall = db.get(Stall, user.stall_id) if user.stall_id else None
    if not stall or user.role not in ("owner", "stall_admin", "superadmin") or (
        not stall.is_active and user.role != "superadmin"
    ):
        return None, "No active stall assigned"
    return user, "OK"


def _stall_to_dict(stall: Stall) -> dict:
    created = stall.created_at.strftime("%Y-%m-%d %H:%M:%S") if getattr(stall, 'created_at', None) else ""
    return {
        "id": stall.id,
        "stallCode": stall.stall_code or f"STALL-{stall.id:03d}",
        "stall_code": stall.stall_code or f"STALL-{stall.id:03d}",
        "stallName": stall.stall_name or "सदिच्छा कला केंद्र",
        "stall_name": stall.stall_name or "सदिच्छा कला केंद्र",
        "stallNumber": stall.stall_number or "स्टॉल क्र.१०",
        "stall_number": stall.stall_number or "स्टॉल क्र.१०",
        "locationAddress": stall.location_address or "",
        "location_address": stall.location_address or "",
        "contactPhone": stall.contact_phone or "",
        "contact_phone": stall.contact_phone or "",
        "contactEmail": stall.contact_email or "",
        "contact_email": stall.contact_email or "",
        "logoUrl": stall.logo_url or "",
        "logo_url": stall.logo_url or "",
        "isActive": bool(stall.is_active),
        "is_active": bool(stall.is_active),
        "createdAt": created,
        "created_at": created
    }

def get_setup_status(db: Session) -> dict:
    configured = any(db.query(model.id).first() for model in (AdminUser, Stall, Booking))
    owner = db.query(AdminUser.id).filter_by(role="owner").first() is not None
    return {"isConfigured": configured, "is_configured": configured,
            "hasOwner": owner, "has_owner": owner}


def init_first_time_setup(db, data):
    from sqlalchemy.exc import IntegrityError
    if get_setup_status(db)["isConfigured"]:
        raise HTTPException(409, "Setup already completed")
    owner = data.owner
    if not owner.username.strip():
        raise HTTPException(422, "Username required")
    stall = Stall(stall_code="STALL-001", **stall_fields(data.stall))
    try:
        db.add(stall)
        db.flush()  # Unique stall code serializes simultaneous setup requests.
        user = AdminUser(username=owner.username.strip(), hashed_password=get_password_hash(owner.password),
                         display_name=owner.displayName or owner.display_name or owner.username,
                         role="superadmin", stall_id=stall.id, is_active=True)
        db.add(user)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Setup already completed")
    return {"success": True, "access_token": user_token(user), "token_type": "bearer",
            "user": _admin_to_dict(user), "stall": _stall_to_dict(stall)}


def _admin_to_dict(user: AdminUser) -> dict:
    created = user.created_at.strftime("%Y-%m-%d %H:%M:%S") if getattr(user, 'created_at', None) else ""
    return {
        "id": user.id,
        "stallId": user.stall_id,
        "username": user.username,
        "role": user.role or "owner",
        "displayName": user.display_name or user.username,
        "display_name": user.display_name or user.username,
        "isActive": bool(user.is_active),
        "is_active": bool(user.is_active),
        "createdAt": created,
        "created_at": created
    }

TEAM_ROLES = ("owner", "stall_admin")


def check_team_role(actor, role):
    if actor.role not in ("stall_admin", "superadmin") or role not in TEAM_ROLES or (role == "stall_admin" and actor.role != "superadmin"):
        raise HTTPException(403, "Only the platform administrator can appoint stall admins")


def new_member(db, stall_id, username, display_name, password, role):
    username = username.strip().lower()
    if not username or db.query(AdminUser.id).filter(func.lower(AdminUser.username) == username).first():
        raise HTTPException(409, "Choose another username")
    member = AdminUser(username=username, stall_id=stall_id, hashed_password=get_password_hash(password),
                       display_name=(display_name or "").strip() or username, role=role, is_active=True)
    db.add(member)
    return member


def create_admin_user(db: Session, data: CreateOwnerRequest, actor: AdminUser) -> dict:
    check_team_role(actor, data.role)
    user = new_member(db, db.info["stall_id"], data.username, data.display_name or data.displayName,
                      data.password, data.role)
    log(db, "CREATE_ACCOUNT", user.username + " · " + user.role)
    db.commit()
    return _admin_to_dict(user)


def stall_fields(data):
    stall_name = (data.stall_name or data.stallName or "").strip()
    if not stall_name:
        raise HTTPException(422, "Stall name required")
    return dict(
        stall_name=stall_name,
        stall_number=(data.stall_number or data.stallNumber or "स्टॉल क्र.१०").strip(),
        location_address=(data.location_address or data.locationAddress or "").strip(),
        contact_phone=(data.contact_phone or data.contactPhone or "").strip(),
        contact_email=(data.contact_email or data.contactEmail or "").strip(),
        logo_url=(data.logo_url or data.logoUrl or "").strip(),
        is_active=True
    )


def create_stall(db: Session, data: ProvisionStallRequest) -> dict:
    code = (data.stall_code or data.stallCode or "").strip().upper()
    if not code:
        existing = {value.upper() for value, in db.query(Stall.stall_code) if value}
        number = len(existing) + 1
        while f"STALL-{number:03d}" in existing:
            number += 1
        code = f"STALL-{number:03d}"
    if not code or db.query(Stall.id).filter(func.upper(Stall.stall_code) == code).first():
        raise HTTPException(409, "Choose another stall code")
    stall = Stall(stall_code=code, **stall_fields(data))
    db.add(stall)
    db.flush()
    admin = data.admin
    new_member(db, stall.id, admin.username, admin.displayName, admin.password, "stall_admin")
    log(db, "CREATE_STALL", stall.stall_name + " · " + admin.username, stall.id)
    db.commit()
    return {"success": True, "message": f"स्टॉल व प्रशासक खाते तयार झाले • {stall.stall_name}",
            "stall": _stall_to_dict(stall)}


def get_all_stalls(db: Session) -> list:
    # Platform view. Only the superadmin route calls this unscoped directory.
    directory = {s.id: dict(_stall_to_dict(s), admins=[], activeUsers=0, totalUsers=0)
                 for s in db.query(Stall).order_by(Stall.id)}
    users = db.query(AdminUser).filter(AdminUser.role.in_(TEAM_ROLES)).order_by(AdminUser.id)
    for u in users:
        stall = directory.get(u.stall_id)
        if stall:
            stall["totalUsers"] += 1
            if u.is_active:
                stall["activeUsers"] += 1
                if u.role == "stall_admin":
                    stall["admins"].append({"id": u.id, "username": u.username,
                                            "displayName": u.display_name or u.username})
    return list(directory.values())


def get_stall_by_id(db: Session, stall_id: int) -> dict | None:
    stall = db.query(Stall).filter(Stall.id == stall_id).first()
    return _stall_to_dict(stall) if stall else None

def update_stall(db: Session, stall_id: int, data: UpdateStallRequest) -> dict:
    stall = db.query(Stall).filter(Stall.id == stall_id).first()
    if not stall:
        return {"success": False, "message": "स्टॉल सापडला नाही"}
    
    if data.stall_name is not None or data.stallName is not None:
        name = (data.stall_name or data.stallName or "").strip()
        if not name:
            raise HTTPException(422, "Stall name required")
        stall.stall_name = name
    if data.stall_number or data.stallNumber:
        stall.stall_number = (data.stall_number or data.stallNumber).strip()
    if data.location_address or data.locationAddress:
        stall.location_address = (data.location_address or data.locationAddress).strip()
    if data.contact_phone or data.contactPhone:
        stall.contact_phone = (data.contact_phone or data.contactPhone).strip()
    if data.contact_email is not None or data.contactEmail is not None:
        stall.contact_email = (data.contact_email or data.contactEmail or "").strip()
    if data.logo_url or data.logoUrl:
        stall.logo_url = (data.logo_url or data.logoUrl).strip()
    if data.is_active is not None or data.isActive is not None:
        stall.is_active = bool(data.is_active if data.is_active is not None else data.isActive)

    log(db, "UPDATE_STALL", stall.stall_name, stall.id)
    db.commit()
    db.refresh(stall)
    return {"success": True, "message": "स्टॉलची माहिती अपडेट झाली!", "stall": _stall_to_dict(stall)}

def get_all_owners(db: Session) -> list:
    users = stall_rows(db, AdminUser).filter(AdminUser.role.in_(TEAM_ROLES)).order_by(AdminUser.id)
    return [_admin_to_dict(u) for u in users]


def get_active_owner_names(db: Session) -> list:
    users = stall_rows(db, AdminUser).filter(AdminUser.role.in_(TEAM_ROLES), AdminUser.is_active.is_(True))
    return [u.display_name or u.username for u in users.order_by(AdminUser.id)]


def update_owner(db: Session, owner_id: int, data: UpdateOwnerRequest, actor: AdminUser) -> dict | None:
    from app.services.operations import lock_stall
    lock_stall(db)
    # Re-read after the stall lock so concurrent edits cannot remove both admins.
    user = stall_rows(db, AdminUser).filter(AdminUser.role.in_(TEAM_ROLES),
                                            AdminUser.id == owner_id).populate_existing().first()
    if not user:
        return None
    check_team_role(actor, user.role)
    role = user.role if data.role is None else data.role
    check_team_role(actor, role)
    if data.stallId is not None and data.stallId != user.stall_id:
        if actor.role != "superadmin" or role != "owner" or user.role != "owner":
            raise HTTPException(403, "Only the platform administrator can transfer staff accounts")
        target = db.get(Stall, data.stallId)
        if not target or not target.is_active:
            raise HTTPException(409, "Choose an active destination stall")
        if not data.password or verify_password(data.password, user.hashed_password):
            raise HTTPException(422, "Set a new password for the transferred employee")
        user.stall_id = target.id
    active = data.is_active if data.is_active is not None else data.isActive
    active = user.is_active if active is None else active
    if user.role == "stall_admin" and user.is_active and (role != "stall_admin" or not active):
        other = stall_rows(db, AdminUser).filter(AdminUser.id != user.id, AdminUser.role == "stall_admin",
                                                 AdminUser.is_active.is_(True)).first()
        if not other:
            raise HTTPException(409, "Appoint another active stall admin first")
    name = data.display_name if data.display_name is not None else data.displayName
    if name is not None:
        user.display_name = name.strip() or user.username
    user.is_active = active
    user.role = role
    if data.password:
        user.hashed_password = get_password_hash(data.password)
        log(db, "PASSWORD_RESET", user.username)
    log(db, "UPDATE_ACCOUNT", f"{user.username} · {role} · active={active} · stall={user.stall_id}")
    db.commit()
    return _admin_to_dict(user)


def change_password(db: Session, admin: AdminUser, current_pw: str, new_pw: str) -> bool:
    if not verify_password(current_pw, admin.hashed_password):
        return False
    admin.hashed_password = get_password_hash(new_pw)
    log(db, "PASSWORD_CHANGE", admin.username)
    db.commit()
    return True

def get_booking_stats(db: Session, day=None) -> dict:
    from app.services.ledger import summarize
    return summarize(stall_rows(db, Booking).all(), day)


def export_bookings_csv(db: Session) -> str:
    bookings = stall_rows(db, Booking).all()
    output = io.StringIO()
    writer = csv.writer(output)
    
    headers = [
        "ID", "Booking ID", "Date", "Customer Name", "Mobile", "Email",
        "Statue No", "Total Amount", "Net Received", "Balance", "Initial Payment Mode",
        "Booked By", "Status", "Final Pay Date", "Final Pay Mode",
        "Final Pay Owner", "Cancel Reason", "Cancel Owner", "Created At", "Season", "Fulfillment", "Method", "Recipient", "Completed UTC", "Completed By"
    ]
    writer.writerow(headers)
    
    for b in bookings:
        writer.writerow([
            b.id, b.booking_id, b.booking_date, b.customer_name, b.mobile_number, b.email_id,
            b.statue_number, b.total_amount, b.advance_amount, 0 if b.booking_status == "CANCELLED" else b.balance_amount, b.payment_mode,
            b.booked_by_owner, b.booking_status, b.final_payment_date, b.final_payment_mode,
            b.final_payment_owner, b.cancellation_reason, b.cancellation_owner, b.created_timestamp, b.season, b.fulfillment, b.handover_method, b.recipient, b.completed_at, b.completed_by
        ])
    return output.getvalue()
