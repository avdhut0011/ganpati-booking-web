"""Short-lived, single-booking links for receipt downloads and sharing."""
import hmac
import re
import time
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models.booking import Booking
from app.models.stall import Stall
from app.services.s3_service import get_s3_client

router = APIRouter()


def signature(row, kind, expires):
    value = f"asset:{row.stall_id}:{row.id}:{row.booking_id}:{row.created_timestamp}:{kind}:{expires}"
    return hmac.digest(settings.JWT_SECRET.encode(), value.encode(), "sha256").hex()


def file_url(row, kind):
    if not (row.pdf_bill_url if kind == "pdf" else row.statue_image_url):
        return ""
    expires = int(time.time()) + 86400
    return f"/api/files/{row.id}/{kind}?expires={expires}&sig={signature(row, kind, expires)}"


@router.get("/api/files/{row_id}/{kind}")
def download(row_id: int, kind: str, expires: int, sig: str, db: Session = Depends(get_db)):
    missing = HTTPException(404, "File not found or link expired")
    if kind not in ("pdf", "photo") or expires <= time.time():
        raise missing
    row = db.get(Booking, row_id)
    if not row or not row.stall_id or not hmac.compare_digest(
        sig.encode(), signature(row, kind, expires).encode()
    ):
        raise missing
    stall = db.get(Stall, row.stall_id)
    if not stall or not stall.is_active:
        raise missing
    if kind == "pdf":
        url, directory, folder, ext = row.pdf_bill_url, settings.PDFS_DIR, "pdfs", "pdf"
    else:
        url, directory, folder, ext = row.statue_image_url, settings.PHOTOS_DIR, "photos", "jpg"
    name = urlsplit(url or "").path.split("/")[-1]
    if not re.fullmatch(r"[A-Za-z0-9_-]+[.]" + ext, name):
        raise missing
    headers = {"Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
               "X-Content-Type-Options": "nosniff"}
    local = Path(directory) / name
    if local.is_file() and not local.is_symlink():
        return FileResponse(local, headers=headers)
    client = get_s3_client()
    if not client:
        raise missing
    link = client.generate_presigned_url("get_object", ExpiresIn=60, Params={
        "Bucket": settings.AWS_S3_BUCKET_NAME, "Key": f"{folder}/{name}"})
    return RedirectResponse(link, headers=headers)
