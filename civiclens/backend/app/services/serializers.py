from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    ESCALATION_LADDER,
    CleanupPeerVote,
    CleanupSubmission,
    LedgerStatus,
    PointLedger,
    Report,
    ResolutionReview,
    Role,
    Status,
    Upvote,
    User,
)
from ..schemas import CleanupOut, ReportBrief, ReportDetail, UserOut
from .escalation import CLOSED, is_overdue
from .rewards import tier_for_points


def image_url(report: Report) -> str:
    return f"/uploads/{report.image_path}"


def to_user_out(user: User) -> UserOut:
    t = tier_for_points(user.lifetime_points)
    return UserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        role=user.role,
        department=user.department,
        referral_code=user.referral_code,
        ward=user.ward,
        city=user.city,
        state=user.state,
        segment=user.segment,
        org_name=user.org_name,
        points_balance=user.points_balance,
        lifetime_points=user.lifetime_points,
        tier_key=t["key"],
        tier_label=t["label"],
        fraud_strikes=user.fraud_strikes,
        is_flagged=user.is_flagged,
        public_anonymous=user.public_anonymous,
    )


def to_cleanup_out(db: Session, c: CleanupSubmission, user: User) -> CleanupOut:
    my_vote = db.scalar(
        select(CleanupPeerVote.approved).where(CleanupPeerVote.cleanup_id == c.id, CleanupPeerVote.user_id == user.id)
    )
    owner = c.user
    display_name = (
        f"Citizen #{owner.id}" if (owner and owner.public_anonymous and owner.id != user.id) else (owner.name if owner else "Citizen")
    )
    return CleanupOut(
        id=c.id,
        report_id=c.report_id,
        user_id=c.user_id,
        user_name=display_name,
        before_image_url=f"/uploads/{c.before_image_path}",
        after_image_url=f"/uploads/{c.after_image_path}",
        difficulty=c.difficulty,
        points_awarded=c.points_awarded,
        waste_kg_estimate=c.waste_kg_estimate,
        distance_meters=c.distance_meters,
        geofence_ok=c.geofence_ok,
        duplicate_photo=c.duplicate_photo,
        verification_status=c.verification_status,
        peer_approvals=c.peer_approvals,
        peer_rejections=c.peer_rejections,
        my_vote=my_vote,
        notes=c.notes,
        created_at=c.created_at,
        verified_at=c.verified_at,
    )


def _brief_fields(db: Session, r: Report, user: User) -> dict:
    voted = (
        db.scalar(select(Upvote.id).where(Upvote.report_id == r.id, Upvote.user_id == user.id)) is not None
    )
    my_rev = db.scalar(
        select(ResolutionReview.is_solved).where(
            ResolutionReview.report_id == r.id, ResolutionReview.user_id == user.id
        )
    )
    solved_count = sum(1 for rev in r.reviews if rev.is_solved)
    not_solved_count = len(r.reviews) - solved_count
    return dict(
        id=r.id,
        reference=r.reference,
        title=r.title,
        status=r.status,
        priority=r.priority,
        image_url=image_url(r),
        after_image_url=f"/uploads/{r.after_image_path}" if r.after_image_path else None,
        category=r.category,
        department=r.department,
        address=r.address,
        ward=r.ward,
        city=r.city,
        escalation_level=r.escalation_level,
        escalation_title=ESCALATION_LADDER[r.escalation_level],
        due_at=r.due_at,
        is_overdue=is_overdue(r),
        is_duplicate=r.is_duplicate,
        upvote_count=len(r.upvotes),
        has_upvoted=voted,
        solved_count=solved_count,
        not_solved_count=not_solved_count,
        my_review=my_rev,
        needs_triage=r.needs_triage,
        created_at=r.created_at,
    )


def to_brief(db: Session, r: Report, user: User) -> ReportBrief:
    return ReportBrief.model_validate(_brief_fields(db, r, user))


def to_detail(
    db: Session,
    r: Report,
    user: User,
    *,
    points_awarded: int | None = None,
    reward_note: str = "",
) -> ReportDetail:
    can_escalate = (
        r.status not in CLOSED
        and r.escalation_level < len(ESCALATION_LADDER) - 1
        and (r.reporter_id == user.id or user.role != Role.citizen)
    )
    if points_awarded is None:
        entry = db.scalar(
            select(PointLedger).where(
                PointLedger.source_type == "report",
                PointLedger.source_id == r.id,
                PointLedger.status == LedgerStatus.posted,
            )
        )
        points_awarded = entry.delta if entry else 0
    reporter_name = (
        f"Citizen #{r.reporter.id}"
        if (r.reporter and r.reporter.public_anonymous and r.reporter.id != user.id)
        else r.reporter.name
    )
    return ReportDetail.model_validate(
        dict(
            **_brief_fields(db, r, user),
            description=r.description,
            latitude=r.latitude,
            longitude=r.longitude,
            ai_label=r.ai_label,
            ai_confidence=r.ai_confidence,
            ai_model=r.ai_model,
            user_overrode_ai=r.user_overrode_ai,
            reporter_name=reporter_name,
            can_escalate=can_escalate,
            events=r.events,
            cleanups=[to_cleanup_out(db, c, user) for c in r.cleanups],
            points_awarded=points_awarded,
            reward_note=reward_note,
            resolved_at=r.resolved_at,
        )
    )


__all__ = ["to_brief", "to_detail", "to_user_out", "to_cleanup_out", "Status"]
