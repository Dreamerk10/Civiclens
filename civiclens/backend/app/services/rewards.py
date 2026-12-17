"""Swachh Points wallet, tiers, streaks, leaderboards, clean-ups, spots, quests & fraud reversals."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    AdoptedSpot,
    AntiGamingFlag,
    CleanupDifficulty,
    CleanupPeerVote,
    CleanupSubmission,
    LedgerStatus,
    PointLedger,
    QuestMember,
    Report,
    ReportEvent,
    Role,
    SpotCheckin,
    Status,
    TeamQuest,
    User,
    UserSegment,
    VerificationStatus,
)
from .anti_gaming import (
    GEOFENCE_RADIUS_METERS,
    as_utc,
    check_cleanup_guardrails,
    haversine_meters,
    photos_match,
    record_flag,
)

# Section 3.1 Earn table
POINTS_REPORT_SUBMIT = 10
POINTS_ADOPT_SPOT_WEEKLY = 20
POINTS_REFERRAL_BONUS = 25
POINTS_QUEST_JOIN = 15
CLEANUP_POINTS: dict[CleanupDifficulty, int] = {
    CleanupDifficulty.easy: 50,
    CleanupDifficulty.medium: 100,
    CleanupDifficulty.hard: 150,
    CleanupDifficulty.critical: 200,
}

EXPIRY_DAYS = 180
EXPIRING_SOON_DAYS = 30
PEER_QUORUM_REQUIRED = 2
STRIKE_FLAG_THRESHOLD = 3

# Section 3.2 Tier table (0-500, 501-2000, 2001-5000, 5000+)
TIERS = [
    ("volunteer", "Volunteer", 0, 500, "Basic civic badges"),
    ("changemaker", "Changemaker", 501, 2000, "Discount coupons & local partner offers"),
    ("swachh_champion", "Swachh Champion", 2001, 5000, "Metro/bus pass, priority quests"),
    ("clean_india_ambassador", "Clean India Ambassador", 5001, None, "Certificate, featured profile, municipal recognition"),
]


def tier_for_points(lifetime_points: int) -> dict:
    pts = max(0, lifetime_points)
    for idx, (key, label, lo, hi, perk) in enumerate(TIERS):
        if hi is None or pts <= hi:
            nxt = TIERS[idx + 1] if idx + 1 < len(TIERS) else None
            if nxt is None:
                progress = 100
                next_label = None
                next_points = None
                remaining = 0
            else:
                span = max(nxt[2] - lo, 1)
                progress = min(99, max(0, round(((pts - lo) / span) * 100)))
                next_label = nxt[1]
                next_points = nxt[2]
                remaining = max(0, nxt[2] - pts)
            return {
                "key": key,
                "label": label,
                "min_points": lo,
                "max_points": hi,
                "perk": perk,
                "next_tier_label": next_label,
                "next_tier_points": next_points,
                "points_to_next": remaining,
                "progress_pct": progress,
            }
    return {
        "key": TIERS[0][0],
        "label": TIERS[0][1],
        "min_points": 0,
        "max_points": 500,
        "perk": TIERS[0][4],
        "next_tier_label": TIERS[1][1],
        "next_tier_points": TIERS[1][2],
        "points_to_next": 501,
        "progress_pct": 0,
    }


def make_unique_referral_code(db: Session, name: str) -> str:
    prefix = "".join(ch for ch in name.upper() if ch.isalnum())[:4] or "CL"
    for _ in range(12):
        code = f"CL{prefix}{secrets.token_hex(2).upper()}"[:12]
        if db.scalar(select(User.id).where(User.referral_code == code)) is None:
            return code
    return f"CL{secrets.token_hex(4).upper()}"


def recompute_user_points(db: Session, user: User) -> None:
    posted = db.scalars(
        select(PointLedger).where(PointLedger.user_id == user.id, PointLedger.status == LedgerStatus.posted)
    ).all()
    user.points_balance = max(0, sum(e.delta for e in posted))
    user.lifetime_points = max(
        0,
        sum(e.delta for e in posted if e.delta > 0 and e.action_type not in ("reversal", "redemption", "expiry")),
    )


def award_points(
    db: Session,
    *,
    user: User,
    delta: int,
    action_type: str,
    description: str,
    source_type: str = "",
    source_id: int | None = None,
    status: LedgerStatus = LedgerStatus.posted,
    created_at: datetime | None = None,
) -> PointLedger | None:
    """Create a ledger entry and update cached user totals (unless account is fraud-flagged)."""
    if user.is_flagged and status == LedgerStatus.posted and delta > 0:
        return None
    ts = created_at or datetime.now(timezone.utc)
    entry = PointLedger(
        user_id=user.id,
        delta=delta,
        action_type=action_type,
        status=status,
        source_type=source_type,
        source_id=source_id,
        description=description[:255],
        expires_at=(ts + timedelta(days=EXPIRY_DAYS)) if delta > 0 else None,
        created_at=ts,
    )
    db.add(entry)
    db.flush()
    recompute_user_points(db, user)
    return entry


def reverse_ledger_entry(
    db: Session,
    *,
    entry: PointLedger,
    actor: User,
    reason: str,
    apply_strike: bool = True,
) -> PointLedger:
    """Reverse a posted positive ledger entry, apply fraud strike, and flag repeat offenders."""
    if entry.status == LedgerStatus.reversed:
        raise HTTPException(409, "This points entry has already been reversed")
    if entry.delta <= 0:
        raise HTTPException(422, "Only positive earn entries can be reversed")

    owner = db.get(User, entry.user_id)
    if owner is None:
        raise HTTPException(404, "Wallet owner not found")

    was_posted = entry.status == LedgerStatus.posted
    entry.status = LedgerStatus.reversed
    reversal = PointLedger(
        user_id=owner.id,
        delta=-entry.delta,
        action_type="reversal",
        status=LedgerStatus.reversed,
        source_type=entry.source_type,
        source_id=entry.source_id,
        description=f"Reversed ({entry.description[:120]}): {reason.strip() or 'Fraud detected'}"[:255],
        reversed_entry_id=entry.id,
        created_by_id=actor.id,
    )
    db.add(reversal)

    if apply_strike:
        owner.fraud_strikes += 1
        if owner.fraud_strikes >= STRIKE_FLAG_THRESHOLD:
            owner.is_flagged = True
        record_flag(
            db,
            user_id=owner.id,
            entity_type=entry.source_type or "ledger",
            entity_id=entry.source_id or entry.id,
            flag_type="fraud_reversal",
            severity="strike",
            details=f"{'Released' if was_posted else 'Held'} +{entry.delta} pts reversed by {actor.name}: {reason}".strip(),
        )
    db.flush()
    recompute_user_points(db, owner)
    return reversal


def compute_weekly_streak(entries: list[PointLedger], now: datetime | None = None) -> int:
    ref = (now or datetime.now(timezone.utc)).date()
    active_weeks = {
        as_utc(e.created_at).date().isocalendar()[:2]
        for e in entries
        if e.status == LedgerStatus.posted and e.delta > 0 and e.action_type != "reversal"
    }
    if not active_weeks:
        return 0
    cursor = ref
    if cursor.isocalendar()[:2] not in active_weeks:
        prev = cursor - timedelta(days=7)
        if prev.isocalendar()[:2] not in active_weeks:
            return 0
        cursor = prev
    streak = 0
    while cursor.isocalendar()[:2] in active_weeks:
        streak += 1
        cursor -= timedelta(days=7)
    return streak


def compute_badges(db: Session, user: User, entries: list[PointLedger], streak: int) -> list[dict]:
    valid_reports = db.scalar(
        select(func.count()).select_from(Report).where(Report.reporter_id == user.id, Report.is_duplicate.is_(False))
    ) or 0
    verified_cleanups = db.scalar(
        select(func.count())
        .select_from(CleanupSubmission)
        .where(CleanupSubmission.user_id == user.id, CleanupSubmission.verification_status == VerificationStatus.verified)
    ) or 0
    spot_upkeeps = db.scalar(
        select(func.count())
        .select_from(SpotCheckin)
        .where(SpotCheckin.user_id == user.id, SpotCheckin.points_awarded > 0)
    ) or 0
    referrals = db.scalar(select(func.count()).select_from(User).where(User.referred_by_id == user.id)) or 0
    quests = db.scalar(select(func.count()).select_from(QuestMember).where(QuestMember.user_id == user.id)) or 0
    tier = tier_for_points(user.lifetime_points)

    return [
        {
            "key": "first_report",
            "title": "Civic Spotter",
            "description": "Submitted a valid non-duplicate civic report",
            "unlocked": valid_reports >= 1,
        },
        {
            "key": "cleanup_hero",
            "title": "Clean-up Hero",
            "description": "Completed a verified before/after clean-up",
            "unlocked": verified_cleanups >= 1,
        },
        {
            "key": "spot_guardian",
            "title": "Spot Guardian",
            "description": "Logged weekly upkeep on an adopted spot",
            "unlocked": spot_upkeeps >= 1,
        },
        {
            "key": "streak_3",
            "title": "3-Week Streak",
            "description": "Active 3 consecutive weeks",
            "unlocked": streak >= 3,
        },
        {
            "key": "connector",
            "title": "Community Builder",
            "description": "Joined a team quest or invited a friend",
            "unlocked": (referrals + quests) >= 1,
        },
        {
            "key": "changemaker",
            "title": tier["label"],
            "description": "Reached Changemaker tier (501+ Swachh Points)",
            "unlocked": user.lifetime_points >= 501,
        },
    ]


def get_wallet_summary(db: Session, user: User) -> dict:
    now = datetime.now(timezone.utc)
    recompute_user_points(db, user)
    entries = db.scalars(
        select(PointLedger).where(PointLedger.user_id == user.id).order_by(PointLedger.id.desc())
    ).all()
    held_points = sum(e.delta for e in entries if e.status == LedgerStatus.held and e.delta > 0)

    soon_cutoff = now + timedelta(days=EXPIRING_SOON_DAYS)
    expiring_entries = [
        e
        for e in entries
        if e.status == LedgerStatus.posted
        and e.delta > 0
        and e.expires_at is not None
        and now < as_utc(e.expires_at) <= soon_cutoff
    ]
    points_expiring = sum(e.delta for e in expiring_entries)
    next_expiry_at = min((as_utc(e.expires_at) for e in expiring_entries if e.expires_at), default=None)

    streak = compute_weekly_streak(entries, now)
    tier = tier_for_points(user.lifetime_points)
    badges = compute_badges(db, user, entries, streak)
    referrals_count = db.scalar(select(func.count()).select_from(User).where(User.referred_by_id == user.id)) or 0

    return {
        "points_balance": user.points_balance,
        "lifetime_points": user.lifetime_points,
        "held_points": held_points,
        "points_expiring": points_expiring,
        "next_expiry_at": next_expiry_at,
        "weekly_streak": streak,
        "tier": tier,
        "tiers": [
            {
                "key": k,
                "label": lbl,
                "min_points": lo,
                "max_points": hi,
                "perk": perk,
                "unlocked": user.lifetime_points >= lo,
            }
            for k, lbl, lo, hi, perk in TIERS
        ],
        "badges": badges,
        "referral_code": user.referral_code or "",
        "referrals_count": referrals_count,
        "fraud_strikes": user.fraud_strikes,
        "is_flagged": user.is_flagged,
        "public_anonymous": user.public_anonymous,
        "ward": user.ward,
        "city": user.city,
        "state": user.state,
        "segment": user.segment,
        "org_name": user.org_name,
        "recent_ledger": entries[:40],
    }


def get_leaderboard(
    db: Session,
    *,
    current_user: User,
    level: str = "city",
    segment: str = "all",
    cadence: str = "weekly",
    location: str | None = None,
) -> dict:
    now = datetime.now(timezone.utc)
    if cadence == "monthly":
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    else:
        monday = now.date() - timedelta(days=now.date().weekday())
        start = datetime(monday.year, monday.month, monday.day, tzinfo=timezone.utc)

    loc_value = location
    users_stmt = select(User)
    if level == "ward":
        loc_value = loc_value or current_user.ward
        users_stmt = users_stmt.where(User.ward == loc_value)
    elif level == "city":
        loc_value = loc_value or current_user.city
        users_stmt = users_stmt.where(User.city == loc_value)
    elif level == "state":
        loc_value = loc_value or current_user.state
        users_stmt = users_stmt.where(User.state == loc_value)
    else:
        loc_value = "India"

    if segment != "all":
        users_stmt = users_stmt.where(User.segment == UserSegment(segment))

    users = db.scalars(users_stmt).all()
    if not users:
        return {
            "level": level,
            "location": loc_value,
            "segment": segment,
            "cadence": cadence,
            "window_start": start,
            "items": [],
            "my_rank": None,
            "my_points": 0,
        }

    user_ids = [u.id for u in users]
    ledger_rows = db.scalars(
        select(PointLedger).where(
            PointLedger.user_id.in_(user_ids),
            PointLedger.status == LedgerStatus.posted,
            PointLedger.delta > 0,
            PointLedger.action_type != "reversal",
        )
    ).all()
    pts_by_user: dict[int, int] = {uid: 0 for uid in user_ids}
    for e in ledger_rows:
        if as_utc(e.created_at) >= start:
            pts_by_user[e.user_id] = pts_by_user.get(e.user_id, 0) + e.delta

    ranked = sorted(
        users,
        key=lambda u: (-pts_by_user.get(u.id, 0), -u.lifetime_points, u.id),
    )

    items = []
    my_rank = None
    my_points = pts_by_user.get(current_user.id, 0)
    for idx, u in enumerate(ranked, start=1):
        if u.id == current_user.id:
            my_rank = idx
        if idx <= 25:
            anon = u.public_anonymous and u.id != current_user.id
            display_name = f"Citizen #{u.id}" if anon else (u.org_name if u.org_name and u.segment != UserSegment.individual else u.name)
            t = tier_for_points(u.lifetime_points)
            items.append(
                {
                    "rank": idx,
                    "user_id": u.id,
                    "display_name": display_name,
                    "segment": u.segment,
                    "ward": u.ward,
                    "city": u.city,
                    "tier_label": t["label"],
                    "points": pts_by_user.get(u.id, 0),
                    "lifetime_points": u.lifetime_points,
                    "is_me": u.id == current_user.id,
                    "is_anonymous": anon,
                }
            )

    return {
        "level": level,
        "location": loc_value,
        "segment": segment,
        "cadence": cadence,
        "window_start": start,
        "items": items,
        "my_rank": my_rank,
        "my_points": my_points,
    }


def create_cleanup_submission(
    db: Session,
    *,
    report: Report,
    user: User,
    after_image_path: str,
    after_sha256: str,
    after_dhash: str,
    difficulty: CleanupDifficulty,
    waste_kg_estimate: float,
    latitude: float | None,
    longitude: float | None,
    notes: str,
) -> tuple[CleanupSubmission, str]:
    geofence_ok, duplicate_photo, distance_meters, flags = check_cleanup_guardrails(
        db,
        report=report,
        after_sha256=after_sha256,
        after_dhash=after_dhash,
        latitude=latitude,
        longitude=longitude,
    )
    pts = CLEANUP_POINTS[difficulty]

    if duplicate_photo:
        status = VerificationStatus.rejected
        pts = 0
        ledger_status = None
        note = "Rejected: photo matches an existing report or clean-up upload."
    elif user.is_flagged:
        status = VerificationStatus.pending
        ledger_status = LedgerStatus.held
        note = "Held for review: your account is currently flagged."
    elif difficulty == CleanupDifficulty.easy and geofence_ok:
        status = VerificationStatus.verified
        ledger_status = LedgerStatus.posted
        note = f"Verified! +{pts} Swachh Points added to your wallet."
    else:
        status = VerificationStatus.pending
        ledger_status = LedgerStatus.held
        reasons = []
        if pts >= 100:
            reasons.append("high-point clean-ups require 2 peer checks or official verification")
        if not geofence_ok:
            reasons.append("geofence verification needed")
        note = f"Submitted! +{pts} pts held pending verification ({'; '.join(reasons)})."

    cleanup = CleanupSubmission(
        report_id=report.id,
        user_id=user.id,
        before_image_path=report.image_path,
        after_image_path=after_image_path,
        after_image_sha256=after_sha256,
        after_image_dhash=after_dhash,
        difficulty=difficulty,
        points_awarded=pts,
        waste_kg_estimate=max(0.0, round(waste_kg_estimate, 2)),
        latitude=latitude,
        longitude=longitude,
        distance_meters=distance_meters,
        geofence_ok=geofence_ok,
        duplicate_photo=duplicate_photo,
        verification_status=status,
        notes=notes.strip()[:255],
        verified_at=datetime.now(timezone.utc) if status == VerificationStatus.verified else None,
    )
    db.add(cleanup)
    db.flush()

    for flag_type, detail in flags:
        record_flag(
            db,
            user_id=user.id,
            entity_type="cleanup",
            entity_id=cleanup.id,
            flag_type=flag_type,
            severity="warn",
            details=detail,
        )

    if ledger_status is not None and pts > 0:
        award_points(
            db,
            user=user,
            delta=pts,
            action_type="cleanup_complete",
            status=ledger_status,
            source_type="cleanup",
            source_id=cleanup.id,
            description=f"Clean-up on {report.reference} ({difficulty.value})",
        )

    if status == VerificationStatus.verified:
        report.after_image_path = after_image_path
        db.add(
            ReportEvent(
                report_id=report.id,
                kind="note",
                actor=user.name,
                message=f"Clean-up proof submitted & verified (+{pts} Swachh Points)",
            )
        )
    elif status == VerificationStatus.pending:
        db.add(
            ReportEvent(
                report_id=report.id,
                kind="note",
                actor=user.name,
                message=f"Clean-up proof submitted for {difficulty.value} tier (+{pts} pts pending verification)",
            )
        )

    return cleanup, note


def _release_cleanup_points(db: Session, cleanup: CleanupSubmission, verifier_label: str) -> None:
    held_entries = db.scalars(
        select(PointLedger).where(
            PointLedger.source_type == "cleanup",
            PointLedger.source_id == cleanup.id,
            PointLedger.status == LedgerStatus.held,
        )
    ).all()
    owner = db.get(User, cleanup.user_id)
    if owner is None:
        return
    if held_entries:
        for e in held_entries:
            e.status = LedgerStatus.posted
        recompute_user_points(db, owner)
    elif cleanup.points_awarded > 0 and not owner.is_flagged:
        award_points(
            db,
            user=owner,
            delta=cleanup.points_awarded,
            action_type="cleanup_complete",
            source_type="cleanup",
            source_id=cleanup.id,
            description=f"Clean-up verified by {verifier_label}",
        )
    if cleanup.report_id:
        report = db.get(Report, cleanup.report_id)
        if report:
            report.after_image_path = cleanup.after_image_path
            db.add(
                ReportEvent(
                    report_id=report.id,
                    kind="note",
                    actor=verifier_label,
                    message=f"Clean-up proof verified (+{cleanup.points_awarded} Swachh Points released)",
                )
            )


def _reject_cleanup_points(db: Session, cleanup: CleanupSubmission, actor: User, reason: str) -> None:
    entries = db.scalars(
        select(PointLedger).where(
            PointLedger.source_type == "cleanup",
            PointLedger.source_id == cleanup.id,
            PointLedger.status != LedgerStatus.reversed,
        )
    ).all()
    for e in entries:
        if e.status == LedgerStatus.held:
            e.status = LedgerStatus.reversed
        elif e.status == LedgerStatus.posted and e.delta > 0:
            reverse_ledger_entry(db, entry=e, actor=actor, reason=reason, apply_strike=True)


def verify_cleanup_peer(
    db: Session,
    *,
    cleanup: CleanupSubmission,
    voter: User,
    approved: bool,
    comment: str,
) -> CleanupSubmission:
    if voter.id == cleanup.user_id:
        raise HTTPException(403, "You cannot verify your own clean-up submission")
    existing = db.scalar(
        select(CleanupPeerVote).where(CleanupPeerVote.cleanup_id == cleanup.id, CleanupPeerVote.user_id == voter.id)
    )
    if existing:
        raise HTTPException(409, "You already voted on this clean-up")

    db.add(CleanupPeerVote(cleanup_id=cleanup.id, user_id=voter.id, approved=approved, comment=comment.strip()[:255]))
    if approved:
        cleanup.peer_approvals += 1
    else:
        cleanup.peer_rejections += 1
        record_flag(
            db,
            user_id=cleanup.user_id,
            entity_type="cleanup",
            entity_id=cleanup.id,
            flag_type="peer_rejection",
            severity="warn",
            details=f"Peer flagged by {voter.name}: {comment.strip() or 'Insufficient clean-up proof'}",
        )

    if cleanup.verification_status == VerificationStatus.pending:
        if cleanup.peer_approvals >= PEER_QUORUM_REQUIRED and not cleanup.duplicate_photo:
            cleanup.verification_status = VerificationStatus.verified
            cleanup.verified_at = datetime.now(timezone.utc)
            _release_cleanup_points(db, cleanup, f"Peer quorum ({cleanup.peer_approvals} citizens)")
        elif cleanup.peer_rejections >= PEER_QUORUM_REQUIRED:
            cleanup.verification_status = VerificationStatus.rejected
            _reject_cleanup_points(db, cleanup, voter, "Rejected by peer quorum")
    return cleanup


def verify_cleanup_official(
    db: Session,
    *,
    cleanup: CleanupSubmission,
    staff: User,
    approved: bool,
    comment: str,
) -> CleanupSubmission:
    if staff.role not in (Role.officer, Role.admin):
        raise HTTPException(403, "Officials only")
    if approved:
        if cleanup.duplicate_photo:
            raise HTTPException(422, "Cannot verify a clean-up flagged with a duplicate photo")
        cleanup.verification_status = VerificationStatus.verified
        cleanup.verified_by_id = staff.id
        cleanup.verified_at = datetime.now(timezone.utc)
        _release_cleanup_points(db, cleanup, staff.name)
    else:
        cleanup.verification_status = VerificationStatus.rejected
        cleanup.verified_by_id = staff.id
        _reject_cleanup_points(db, cleanup, staff, comment.strip() or "Rejected by official review")
    return cleanup


def checkin_adopted_spot(
    db: Session,
    *,
    spot: AdoptedSpot,
    user: User,
    image_path: str,
    image_sha256: str,
    latitude: float | None,
    longitude: float | None,
    note: str,
) -> tuple[SpotCheckin, str]:
    if spot.user_id != user.id:
        raise HTTPException(403, "Only the spot guardian can log weekly upkeep for this spot")

    now = datetime.now(timezone.utc)
    recent_dup = any(c.image_sha256 == image_sha256 for c in spot.checkins)

    distance_meters: float | None = None
    geofence_ok = True
    if spot.latitude is not None and spot.longitude is not None:
        if latitude is None or longitude is None:
            geofence_ok = False
        else:
            distance_meters = round(haversine_meters(spot.latitude, spot.longitude, latitude, longitude), 1)
            geofence_ok = distance_meters <= GEOFENCE_RADIUS_METERS

    cooldown_ok = spot.last_checkin_at is None or (now - as_utc(spot.last_checkin_at)) >= timedelta(days=7)

    pts = 0
    if recent_dup:
        msg = "Duplicate photo detected — 0 points awarded."
        record_flag(
            db,
            user_id=user.id,
            entity_type="spot_checkin",
            entity_id=spot.id,
            flag_type="duplicate_photo",
            severity="warn",
            details=f"Re-used upkeep photo for spot '{spot.name}'",
        )
    elif not geofence_ok:
        msg = "Outside 250m spot geofence — upkeep logged without points."
        record_flag(
            db,
            user_id=user.id,
            entity_type="spot_checkin",
            entity_id=spot.id,
            flag_type="geofence_mismatch",
            severity="warn",
            details=f"Spot check-in for '{spot.name}' failed geofence",
        )
    elif not cooldown_ok:
        msg = "Upkeep logged! Weekly +20 pts reward resets 7 days after your last rewarded check-in."
    else:
        pts = POINTS_ADOPT_SPOT_WEEKLY
        spot.last_checkin_at = now
        msg = f"Weekly upkeep verified! +{pts} Swachh Points added."

    checkin = SpotCheckin(
        spot_id=spot.id,
        user_id=user.id,
        image_path=image_path,
        image_sha256=image_sha256,
        latitude=latitude,
        longitude=longitude,
        distance_meters=distance_meters,
        geofence_ok=geofence_ok,
        points_awarded=pts,
        note=note.strip()[:255],
    )
    db.add(checkin)
    db.flush()
    if pts > 0:
        award_points(
            db,
            user=user,
            delta=pts,
            action_type="adopt_spot_upkeep",
            source_type="spot_checkin",
            source_id=checkin.id,
            description=f"Adopt-a-Spot weekly upkeep: {spot.name}",
        )
    return checkin, msg


def join_team_quest(db: Session, *, quest: TeamQuest, user: User) -> tuple[bool, int, str]:
    existing = db.scalar(
        select(QuestMember).where(QuestMember.quest_id == quest.id, QuestMember.user_id == user.id)
    )
    if existing:
        return True, 0, "You already joined this team quest."
    if not quest.is_active:
        raise HTTPException(409, "This quest has ended")
    db.add(QuestMember(quest_id=quest.id, user_id=user.id))
    db.flush()
    entry = award_points(
        db,
        user=user,
        delta=quest.reward_points,
        action_type="quest_join",
        source_type="quest",
        source_id=quest.id,
        description=f"Joined quest: {quest.title}",
    )
    pts = entry.delta if entry else 0
    return True, pts, f"Joined {quest.title}! +{pts} Swachh Points added."
