"""Swachh Points wallet, leaderboards, clean-up verification, Adopt-a-Spot, quests & anti-gaming API."""
from __future__ import annotations

import io
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from PIL import Image, UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import get_current_user, require_staff
from ..models import (
    AdoptedSpot,
    AntiGamingFlag,
    CleanupSubmission,
    PointLedger,
    QuestMember,
    TeamQuest,
    User,
    VerificationStatus,
)
from ..schemas import (
    AdoptedSpotOut,
    AdoptSpotIn,
    AntiGamingFlagOut,
    CleanupOut,
    CleanupVoteIn,
    LeaderboardOut,
    LedgerEntryOut,
    QuestJoinOut,
    ReverseLedgerIn,
    SpotCheckinOut,
    SpotCheckinResult,
    TeamQuestOut,
    WalletOut,
)
from ..services.anti_gaming import as_utc, image_hashes
from ..services.rewards import (
    checkin_adopted_spot,
    get_leaderboard,
    get_wallet_summary,
    join_team_quest,
    reverse_ledger_entry,
    verify_cleanup_official,
    verify_cleanup_peer,
)
from ..services.serializers import to_cleanup_out

router = APIRouter(prefix="/api/rewards", tags=["rewards"])
settings = get_settings()


async def _read_and_save_jpeg(file: UploadFile) -> tuple[str, str, str]:
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"Image larger than {settings.max_upload_mb} MB")
    try:
        Image.open(io.BytesIO(data)).verify()
    except (UnidentifiedImageError, OSError):
        raise HTTPException(422, "File is not a valid image") from None
    sha, dhash = image_hashes(data)
    img = Image.open(io.BytesIO(data)).convert("RGB")
    img.thumbnail((1600, 1600))
    name = f"{secrets.token_hex(12)}.jpg"
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    img.save(settings.upload_dir / name, "JPEG", quality=84)
    return name, sha, dhash


@router.get("/wallet", response_model=WalletOut)
def wallet(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return get_wallet_summary(db, user)


@router.get("/leaderboard", response_model=LeaderboardOut)
def leaderboard(
    level: str = Query("city", pattern="^(ward|city|state|national)$"),
    segment: str = Query("all", pattern="^(all|individual|school|company|rwa)$"),
    cadence: str = Query("weekly", pattern="^(weekly|monthly)$"),
    location: str | None = Query(None, max_length=80),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return get_leaderboard(
        db,
        current_user=user,
        level=level,
        segment=segment,
        cadence=cadence,
        location=location,
    )


# ---------- Clean-up verification ----------
@router.get("/cleanups/pending", response_model=list[CleanupOut])
def pending_cleanups(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.scalars(
        select(CleanupSubmission)
        .where(CleanupSubmission.verification_status == VerificationStatus.pending)
        .order_by(CleanupSubmission.id.desc())
        .limit(40)
    ).all()
    return [to_cleanup_out(db, c, user) for c in rows]


@router.post("/cleanups/{cleanup_id}/verify", response_model=CleanupOut)
def peer_verify_cleanup(
    cleanup_id: int,
    body: CleanupVoteIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    c = db.get(CleanupSubmission, cleanup_id)
    if c is None:
        raise HTTPException(404, "Clean-up submission not found")
    verify_cleanup_peer(db, cleanup=c, voter=user, approved=body.approved, comment=body.comment)
    db.commit()
    db.refresh(c)
    return to_cleanup_out(db, c, user)


@router.post("/cleanups/{cleanup_id}/official-verify", response_model=CleanupOut)
def official_verify_cleanup(
    cleanup_id: int,
    body: CleanupVoteIn,
    db: Session = Depends(get_db),
    staff: User = Depends(require_staff),
):
    c = db.get(CleanupSubmission, cleanup_id)
    if c is None:
        raise HTTPException(404, "Clean-up submission not found")
    verify_cleanup_official(db, cleanup=c, staff=staff, approved=body.approved, comment=body.comment)
    db.commit()
    db.refresh(c)
    return to_cleanup_out(db, c, staff)


# ---------- Adopt-a-Spot ----------
def _spot_out(s: AdoptedSpot) -> AdoptedSpotOut:
    now = datetime.now(timezone.utc)
    can_earn = s.last_checkin_at is None or (now - as_utc(s.last_checkin_at)) >= timedelta(days=7)
    return AdoptedSpotOut(
        id=s.id,
        name=s.name,
        address=s.address,
        ward=s.ward,
        latitude=s.latitude,
        longitude=s.longitude,
        last_checkin_at=s.last_checkin_at,
        can_earn_this_week=can_earn,
        checkin_count=len(s.checkins),
        created_at=s.created_at,
    )


@router.get("/spots", response_model=list[AdoptedSpotOut])
def my_spots(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    spots = db.scalars(
        select(AdoptedSpot).where(AdoptedSpot.user_id == user.id).order_by(AdoptedSpot.id.desc())
    ).all()
    return [_spot_out(s) for s in spots]


@router.post("/spots", response_model=AdoptedSpotOut, status_code=201)
def adopt_spot(body: AdoptSpotIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    spot = AdoptedSpot(
        user_id=user.id,
        name=body.name.strip(),
        address=body.address.strip(),
        ward=body.ward.strip() or user.ward,
        latitude=body.latitude,
        longitude=body.longitude,
    )
    db.add(spot)
    db.commit()
    db.refresh(spot)
    return _spot_out(spot)


@router.post("/spots/{spot_id}/checkin", response_model=SpotCheckinResult, status_code=201)
async def spot_upkeep_checkin(
    spot_id: int,
    image: UploadFile = File(...),
    latitude: float | None = Form(None, ge=-90, le=90),
    longitude: float | None = Form(None, ge=-180, le=180),
    note: str = Form("", max_length=255),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    spot = db.get(AdoptedSpot, spot_id)
    if spot is None:
        raise HTTPException(404, "Adopted spot not found")
    name, sha, _ = await _read_and_save_jpeg(image)
    checkin, msg = checkin_adopted_spot(
        db,
        spot=spot,
        user=user,
        image_path=name,
        image_sha256=sha,
        latitude=latitude,
        longitude=longitude,
        note=note,
    )
    db.commit()
    db.refresh(checkin)
    return SpotCheckinResult(
        checkin=SpotCheckinOut(
            id=checkin.id,
            spot_id=checkin.spot_id,
            image_url=f"/uploads/{checkin.image_path}",
            distance_meters=checkin.distance_meters,
            geofence_ok=checkin.geofence_ok,
            points_awarded=checkin.points_awarded,
            note=checkin.note,
            created_at=checkin.created_at,
        ),
        message=msg,
    )


# ---------- Team Quests ----------
def _quest_out(db: Session, q: TeamQuest, user: User) -> TeamQuestOut:
    joined = (
        db.scalar(select(QuestMember.id).where(QuestMember.quest_id == q.id, QuestMember.user_id == user.id))
        is not None
    )
    return TeamQuestOut(
        id=q.id,
        slug=q.slug,
        title=q.title,
        description=q.description,
        ward=q.ward,
        city=q.city,
        hashtag=q.hashtag,
        target_members=q.target_members,
        member_count=len(q.members),
        reward_points=q.reward_points,
        joined=joined,
        ends_at=q.ends_at,
        is_active=q.is_active,
    )


@router.get("/quests", response_model=list[TeamQuestOut])
def list_quests(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    quests = db.scalars(select(TeamQuest).order_by(TeamQuest.is_active.desc(), TeamQuest.id.asc())).all()
    return [_quest_out(db, q, user) for q in quests]


@router.post("/quests/{quest_id}/join", response_model=QuestJoinOut)
def join_quest(quest_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = db.get(TeamQuest, quest_id)
    if q is None:
        raise HTTPException(404, "Quest not found")
    _, pts, msg = join_team_quest(db, quest=q, user=user)
    db.commit()
    db.refresh(q)
    return QuestJoinOut(quest=_quest_out(db, q, user), points_awarded=pts, message=msg)


# ---------- Staff Anti-Gaming & Reversals ----------
@router.get("/anti-gaming/flags", response_model=list[AntiGamingFlagOut])
def list_flags(db: Session = Depends(get_db), _: User = Depends(require_staff)):
    rows = db.scalars(select(AntiGamingFlag).order_by(AntiGamingFlag.id.desc()).limit(60)).all()
    return [
        AntiGamingFlagOut(
            id=f.id,
            user_id=f.user_id,
            user_name=f.user.name if f.user else f"User #{f.user_id}",
            user_strikes=f.user.fraud_strikes if f.user else 0,
            user_flagged=f.user.is_flagged if f.user else False,
            entity_type=f.entity_type,
            entity_id=f.entity_id,
            flag_type=f.flag_type,
            severity=f.severity,
            details=f.details,
            resolved=f.resolved,
            created_at=f.created_at,
        )
        for f in rows
    ]


@router.post("/ledger/{entry_id}/reverse", response_model=LedgerEntryOut)
def reverse_entry(
    entry_id: int,
    body: ReverseLedgerIn,
    db: Session = Depends(get_db),
    staff: User = Depends(require_staff),
):
    entry = db.get(PointLedger, entry_id)
    if entry is None:
        raise HTTPException(404, "Ledger entry not found")
    reversal = reverse_ledger_entry(
        db, entry=entry, actor=staff, reason=body.reason, apply_strike=body.apply_strike
    )
    db.commit()
    db.refresh(reversal)
    return reversal


@router.post("/users/{user_id}/unflag")
def unflag_user(user_id: int, db: Session = Depends(get_db), _: User = Depends(require_staff)):
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, "User not found")
    u.is_flagged = False
    u.fraud_strikes = 0
    for f in db.scalars(select(AntiGamingFlag).where(AntiGamingFlag.user_id == u.id, AntiGamingFlag.resolved.is_(False))).all():
        f.resolved = True
    db.commit()
    return {"status": "ok", "user_id": u.id, "is_flagged": False}
