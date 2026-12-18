from datetime import datetime, timedelta
import hmac
from jose import jwt, JWTError
from app.config import settings

def create_access_token(data: dict) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(minutes=settings.JWT_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)
    return encoded_jwt

def decode_access_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
        return payload
    except JWTError:
        return None


def session_tag(user):
    identity = f"{user.id}:{user.stall_id}:{user.role}:{user.hashed_password}"
    return hmac.digest(settings.JWT_SECRET.encode(), identity.encode(), "sha256").hex()


def user_token(user):
    return create_access_token({"sub": user.username, "id": user.id,
                                "role": user.role, "session": session_tag(user)})
