from __future__ import annotations
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..security import (audit, create_access_token, create_refresh_token,
                        get_current_user, hash_password, verify_password)
from ..config import get_settings

router = APIRouter(prefix="/auth", tags=["auth"])
settings = get_settings()

@router.post("/register", response_model=schemas.UserOut, status_code=201)
def register(body: schemas.RegisterRequest, request: Request, db: Session = Depends(get_db)):
    if db.query(models.User).filter(models.User.email == body.email.lower()).first():
        raise HTTPException(409, "Email already registered")
    user = models.User(email=body.email.lower(), hashed_password=hash_password(body.password), full_name=body.full_name)
    db.add(user); db.commit(); db.refresh(user)
    audit(db, user.id, "REGISTER", user.email, ip=request.client.host if request.client else "")
    return user

@router.post("/login", response_model=schemas.TokenResponse)
def login(body: schemas.LoginRequest, request: Request, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.email == body.email.lower()).first()
    if user is None or not verify_password(body.password, user.hashed_password):
        raise HTTPException(401, "Invalid credentials")
    if user.totp_enabled:
        import pyotp  # optional dependency; only imported when 2FA enabled
        if not body.totp_code or not pyotp.TOTP(user.totp_secret).verify(body.totp_code, valid_window=1):
            raise HTTPException(401, "Invalid 2FA code")
    raw_refresh, refresh_hash = create_refresh_token()
    session = models.UserSession(user_id=user.id, refresh_token_hash=refresh_hash,
                                 user_agent=request.headers.get("user-agent", "")[:512],
                                 ip_address=request.client.host if request.client else "",
                                 expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days))
    db.add(session); db.commit()
    audit(db, user.id, "LOGIN", user.email, ip=request.client.host if request.client else "")
    return schemas.TokenResponse(access_token=create_access_token(user.id, user.role), refresh_token=raw_refresh)

@router.post("/refresh", response_model=schemas.TokenResponse)
def refresh(body: schemas.RefreshRequest, db: Session = Depends(get_db)):
    import hashlib
    h = hashlib.sha256(body.refresh_token.encode()).hexdigest()
    session = db.query(models.UserSession).filter(models.UserSession.refresh_token_hash == h, models.UserSession.revoked == False).first()  # noqa: E712
    if session is None or session.expires_at < datetime.now(timezone.utc):
        raise HTTPException(401, "Refresh token invalid or expired")
    user = db.query(models.User).filter(models.User.id == session.user_id).first()
    if user is None:
        raise HTTPException(401, "User not found")
    raw_refresh, refresh_hash = create_refresh_token()
    session.refresh_token_hash = refresh_hash
    session.expires_at = datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days)
    db.commit()
    return schemas.TokenResponse(access_token=create_access_token(user.id, user.role), refresh_token=raw_refresh)

@router.post("/logout")
def logout(body: schemas.RefreshRequest, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    import hashlib
    h = hashlib.sha256(body.refresh_token.encode()).hexdigest()
    session = db.query(models.UserSession).filter(models.UserSession.refresh_token_hash == h, models.UserSession.user_id == user.id).first()
    if session:
        session.revoked = True; db.commit()
    audit(db, user.id, "LOGOUT", user.email)
    return {"ok": True}

@router.get("/me", response_model=schemas.UserOut)
def me(user: models.User = Depends(get_current_user)):
    return user
