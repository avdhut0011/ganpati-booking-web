from fastapi import Depends, Header, HTTPException
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.auth.jwt import decode_access_token, session_tag
from app.database import get_db
from app.models.admin import AdminUser
from app.models.stall import Stall

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/admin/login")


def get_current_admin(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db),
                      x_stall_id: int | None = Header(None),
                      x_season: int | None = Header(None, ge=1, le=9999)) -> AdminUser:
    claims = decode_access_token(token) or {}
    user = db.query(AdminUser).filter_by(username=claims.get("sub"), is_active=True).first()
    if not user or user.role not in ("owner", "stall_admin", "superadmin") or claims.get("session") != session_tag(user):
        raise HTTPException(401, "Please sign in again", headers={"WWW-Authenticate": "Bearer"})

    if user.role != "superadmin" and x_stall_id is not None and x_stall_id != user.stall_id:
        raise HTTPException(403, "Access denied")
    stall_id = x_stall_id if x_stall_id is not None else user.stall_id
    stall = db.get(Stall, stall_id) if stall_id else None
    if not stall or (not stall.is_active and user.role != "superadmin"):
        raise HTTPException(403, "No active stall assigned")
    db.info["actor"] = user
    db.info["stall_id"] = stall.id
    db.info["season"] = x_season or stall.active_year
    db.info["active_year"] = stall.active_year
    return user


def require_superadmin(user: AdminUser = Depends(get_current_admin)):
    if user.role != "superadmin":
        raise HTTPException(403, "Superadmin required")
    return user

def require_manager(user: AdminUser = Depends(get_current_admin)):
    if user.role not in ("superadmin", "stall_admin"):
        raise HTTPException(403, "Stall administrator required")
    return user
