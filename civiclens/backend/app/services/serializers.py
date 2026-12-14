from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import ESCALATION_LADDER, Report, ResolutionReview, Role, Status, Upvote, User
from ..schemas import ReportBrief, ReportDetail
from .escalation import CLOSED, is_overdue


def image_url(report: Report) -> str:
    return f"/uploads/{report.image_path}"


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
        category=r.category,
        department=r.department,
        address=r.address,
        escalation_level=r.escalation_level,
        escalation_title=ESCALATION_LADDER[r.escalation_level],
        due_at=r.due_at,
        is_overdue=is_overdue(r),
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


def to_detail(db: Session, r: Report, user: User) -> ReportDetail:
    can_escalate = (
        r.status not in CLOSED
        and r.escalation_level < len(ESCALATION_LADDER) - 1
        and (r.reporter_id == user.id or user.role != Role.citizen)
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
            reporter_name=r.reporter.name,
            can_escalate=can_escalate,
            events=r.events,
            resolved_at=r.resolved_at,
        )
    )


__all__ = ["to_brief", "to_detail", "Status"]
