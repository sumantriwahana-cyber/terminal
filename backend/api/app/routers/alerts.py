from __future__ import annotations
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..security import get_current_user

router = APIRouter(prefix="/alerts", tags=["alerts"])

@router.get("", response_model=list[schemas.AlertOut])
def list_alerts(unread_only: bool = False, limit: int = 100, db: Session = Depends(get_db),
                user: models.User = Depends(get_current_user)):
    q = db.query(models.AlertRecord).filter(models.AlertRecord.user_id == user.id)
    if unread_only:
        q = q.filter(models.AlertRecord.is_read == False)  # noqa: E712
    rows = q.order_by(models.AlertRecord.created_at.desc()).limit(min(limit, 500)).all()
    return rows

@router.post("/{alert_id}/read")
def mark_read(alert_id: str, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    row = db.query(models.AlertRecord).filter(models.AlertRecord.id == alert_id,
                                              models.AlertRecord.user_id == user.id).first()
    if row is None:
        raise HTTPException(404, "Alert not found")
    row.is_read = True; db.commit()
    return {"ok": True}

@router.post("", status_code=201)
def create_alert(body: dict, db: Session = Depends(get_db), user: models.User = Depends(get_current_user)):
    row = models.AlertRecord(user_id=user.id, alert_type=body.get("alert_type", "CUSTOM"),
                             title=body.get("title", ""), message=body.get("message", ""),
                             severity=body.get("severity", "INFO"))
    db.add(row); db.commit()
    return {"id": row.id}
