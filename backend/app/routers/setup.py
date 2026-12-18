import secrets
from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.schemas.admin import SetupStatusResponse, FirstTimeSetupRequest
from app.services.admin_service import get_setup_status, init_first_time_setup

router = APIRouter(prefix="/api/setup", tags=["Setup"])


@router.get("/status", response_model=SetupStatusResponse)
def check_status(db: Session = Depends(get_db)):
    return get_setup_status(db)


@router.post("/init")
def init_setup(data: FirstTimeSetupRequest, db: Session = Depends(get_db),
               x_setup_key: str = Header("")):
    if len(settings.SETUP_KEY) < 16 or not secrets.compare_digest(
        x_setup_key.encode(), settings.SETUP_KEY.encode()
    ):
        raise HTTPException(403, "A valid server setup key is required")
    return init_first_time_setup(db, data)
