"""Impact Card data, campaign hashtag suggestions & share tracking API (Module 4.1 & 4.6)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import CampaignHashtag, User
from ..schemas import CampaignHashtagOut, ImpactCardDataOut, ImpactShareIn, ImpactShareOut
from ..services.impact import build_impact_card_data, record_impact_share

router = APIRouter(prefix="/api/impact", tags=["impact"])


@router.get("/card-data", response_model=ImpactCardDataOut)
def get_card_data(
    report_id: int | None = Query(None),
    cleanup_id: int | None = Query(None),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return build_impact_card_data(db, user=user, report_id=report_id, cleanup_id=cleanup_id)


@router.get("/hashtags", response_model=list[CampaignHashtagOut])
def list_hashtags(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.scalars(
        select(CampaignHashtag)
        .where(CampaignHashtag.is_active.is_(True))
        .order_by(CampaignHashtag.priority.asc(), CampaignHashtag.id.asc())
    ).all()


@router.post("/shares", response_model=ImpactShareOut, status_code=201)
def log_share(body: ImpactShareIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return record_impact_share(
        db,
        user=user,
        template=body.template,
        channel=body.channel,
        hashtags=body.hashtags,
        report_id=body.report_id,
        cleanup_id=body.cleanup_id,
    )
