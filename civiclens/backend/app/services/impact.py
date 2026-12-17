"""Impact Card builder and Campaign Hashtag engine (Module 4.1 & 4.6)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    CampaignHashtag,
    CleanupSubmission,
    ImpactShare,
    LedgerStatus,
    PointLedger,
    QuestMember,
    Report,
    TeamQuest,
    User,
)
from .anti_gaming import as_utc
from .rewards import get_leaderboard, tier_for_points


def suggest_hashtags(db: Session, *, category_key: str | None = None, extra: list[str] | None = None) -> list[str]:
    rows = db.scalars(
        select(CampaignHashtag)
        .where(CampaignHashtag.is_active.is_(True))
        .order_by(CampaignHashtag.priority.asc(), CampaignHashtag.id.asc())
    ).all()
    tags: list[str] = []
    # Category-specific campaign tags first, then global ones
    for r in rows:
        if r.category_key and category_key and r.category_key == category_key and r.tag not in tags:
            tags.append(r.tag)
    if extra:
        for t in extra:
            if t and t not in tags:
                tags.append(t)
    for r in rows:
        if not r.category_key and r.tag not in tags:
            tags.append(r.tag)
    for fallback in ("#CleanIndia", "#CleanIndiaWeekend", "#PloggingChallenge", "#MyStreetMyPride"):
        if fallback not in tags:
            tags.append(fallback)
    return tags[:6]


def build_impact_card_data(
    db: Session,
    *,
    user: User,
    report_id: int | None = None,
    cleanup_id: int | None = None,
) -> dict:
    cleanup: CleanupSubmission | None = None
    report: Report | None = None

    if cleanup_id is not None:
        cleanup = db.get(CleanupSubmission, cleanup_id)
        if cleanup is None:
            raise HTTPException(404, "Clean-up submission not found")
        if cleanup.report_id:
            report = db.get(Report, cleanup.report_id)
    elif report_id is not None:
        report = db.get(Report, report_id)
        if report is None:
            raise HTTPException(404, "Report not found")
        if report.cleanups:
            cleanup = report.cleanups[0]

    target_user = db.get(User, cleanup.user_id) if cleanup else (db.get(User, report.reporter_id) if report else user)
    if target_user is None:
        target_user = user

    ward = (report.ward if report and report.ward else target_user.ward) or "Ward 9"
    city = (report.city if report and report.city else target_user.city) or "Raipur"
    place = (report.address if report and report.address else ward)

    now = datetime.now(timezone.utc)
    week_ago = now - timedelta(days=7)
    active_user_ids: set[int] = set()
    for e in db.scalars(select(PointLedger).where(PointLedger.status == LedgerStatus.posted, PointLedger.delta > 0)).all():
        if as_utc(e.created_at) >= week_ago:
            active_user_ids.add(e.user_id)
    for r in db.scalars(select(Report)).all():
        if as_utc(r.created_at) >= week_ago:
            active_user_ids.add(r.reporter_id)
    citizens_joined = max(1, len(active_user_ids))

    city_lb = get_leaderboard(db, current_user=target_user, level="city", cadence="monthly", location=city)
    ward_lb = get_leaderboard(db, current_user=target_user, level="ward", cadence="monthly", location=ward)

    joined_quest = db.scalar(
        select(TeamQuest)
        .join(QuestMember, QuestMember.quest_id == TeamQuest.id)
        .where(QuestMember.user_id == target_user.id)
        .order_by(QuestMember.id.desc())
    )
    team_name = target_user.org_name or (joined_quest.title if joined_quest else f"{ward} Clean Circle")
    author_name = f"Citizen #{target_user.id}" if target_user.public_anonymous else target_user.name
    tier = tier_for_points(target_user.lifetime_points)

    before_url = f"/uploads/{report.image_path}" if report else None
    after_url = None
    if cleanup and cleanup.after_image_path:
        after_url = f"/uploads/{cleanup.after_image_path}"
        if not before_url and cleanup.before_image_path:
            before_url = f"/uploads/{cleanup.before_image_path}"
    elif report and report.after_image_path:
        after_url = f"/uploads/{report.after_image_path}"

    if cleanup is not None:
        kind = "cleanup"
        kg = cleanup.waste_kg_estimate
        kg_part = f"{kg:g}kg waste " if kg > 0 else ""
        headline = f"I cleaned {kg_part}at {place}." if kg > 0 else f"I helped clean up {place}."
        points_earned = cleanup.points_awarded
        cat_key = report.category.key if report else "garbage"
    elif report is not None:
        kind = "report"
        headline = f"I reported {report.title.lower()} at {place}."
        entry = db.scalar(
            select(PointLedger).where(
                PointLedger.source_type == "report",
                PointLedger.source_id == report.id,
                PointLedger.status != LedgerStatus.reversed,
            )
        )
        points_earned = entry.delta if entry else (0 if report.is_duplicate else 10)
        cat_key = report.category.key
    else:
        kind = "milestone"
        headline = f"I reached {tier['label']} with {target_user.lifetime_points:,} Swachh Points."
        points_earned = target_user.points_balance
        cat_key = None

    subline = f"{citizens_joined} citizens joined this week in {city}. #CleanIndia"
    extra_tags = [joined_quest.hashtag] if joined_quest else []
    hashtags = suggest_hashtags(db, category_key=cat_key, extra=extra_tags)

    return {
        "kind": kind,
        "report_id": report.id if report else None,
        "cleanup_id": cleanup.id if cleanup else None,
        "reference": report.reference if report else "",
        "headline": headline,
        "subline": subline,
        "before_image_url": before_url,
        "after_image_url": after_url,
        "points_earned": points_earned,
        "tier_label": tier["label"],
        "author_name": author_name,
        "team_name": team_name,
        "ward": ward,
        "city": city,
        "city_rank": city_lb["my_rank"],
        "ward_rank": ward_lb["my_rank"],
        "citizens_joined_this_week": citizens_joined,
        "waste_kg": cleanup.waste_kg_estimate if cleanup else 0.0,
        "suggested_hashtags": hashtags,
    }


def record_impact_share(
    db: Session,
    *,
    user: User,
    template: str,
    channel: str,
    hashtags: list[str],
    report_id: int | None = None,
    cleanup_id: int | None = None,
) -> ImpactShare:
    share = ImpactShare(
        user_id=user.id,
        report_id=report_id,
        cleanup_id=cleanup_id,
        template=template,
        channel=channel,
        hashtags=" ".join(hashtags)[:255],
    )
    db.add(share)
    db.commit()
    db.refresh(share)
    return share
