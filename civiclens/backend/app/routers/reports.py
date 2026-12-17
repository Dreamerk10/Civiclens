from __future__ import annotations

import io
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from PIL import Image, UnidentifiedImageError
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import get_current_user, require_staff
from ..models import (
    ESCALATION_LADDER,
    Category,
    CleanupDifficulty,
    LedgerStatus,
    PointLedger,
    Priority,
    Report,
    ReportEvent,
    ResolutionReview,
    Role,
    Status,
    Upvote,
    User,
)
from ..schemas import (
    CategoryOut,
    ClassifyOut,
    CleanupCreateResult,
    EmailAuthorityIn,
    EmailAuthorityOut,
    PredictionItem,
    ReassignIn,
    ReportDetail,
    ReportList,
    ResolutionReviewIn,
    StatusUpdateIn,
)
from ..services import escalation, notifications
from ..services.anti_gaming import find_duplicate_report, image_hashes, record_flag
from ..services.classifier import classifier
from ..services.rewards import (
    POINTS_REPORT_SUBMIT,
    award_points,
    create_cleanup_submission,
    reverse_ledger_entry,
)
from ..services.routing import route
from ..services.serializers import to_brief, to_cleanup_out, to_detail

router = APIRouter(prefix="/api", tags=["reports"])
settings = get_settings()


# ---------- helpers ----------
async def _read_image(file: UploadFile) -> bytes:
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"Image larger than {settings.max_upload_mb} MB")
    try:
        Image.open(io.BytesIO(data)).verify()
    except (UnidentifiedImageError, OSError):
        raise HTTPException(422, "File is not a valid image") from None
    return data


def _save_jpeg(data: bytes) -> str:
    """Re-encode as JPEG (strips EXIF/GPS metadata) with a random filename."""
    img = Image.open(io.BytesIO(data)).convert("RGB")
    img.thumbnail((1600, 1600))
    name = f"{secrets.token_hex(12)}.jpg"
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    img.save(settings.upload_dir / name, "JPEG", quality=84)
    return name


def _category_keys(db: Session) -> list[str]:
    return list(db.scalars(select(Category.key).order_by(Category.id)))


def _get_report(db: Session, report_id: int) -> Report:
    r = db.get(Report, report_id)
    if r is None:
        raise HTTPException(404, "Report not found")
    return r


# ---------- AI classification ----------
@router.post("/classify", response_model=ClassifyOut)
async def classify(
    image: UploadFile = File(...),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    data = await _read_image(image)
    result = classifier.predict(data, _category_keys(db))
    decision = route(db, result)
    cats = {c.key: c for c in db.scalars(select(Category))}

    def item(p):
        return PredictionItem(key=p.key, label=cats[p.key].label, confidence=round(p.confidence, 4))

    preds = [item(p) for p in result.predictions if p.key in cats]
    if not result.model_ready:
        msg = "AI model is not trained yet — pick the category yourself and a human will triage it."
    elif decision.needs_triage:
        msg = "The model isn't confident enough, so this will go to the Citizen Services Desk for routing."
    else:
        msg = f"Routed to {decision.department.name}."
    return ClassifyOut(
        top=preds[0],
        alternatives=preds[1:4],
        department=decision.department,
        needs_triage=decision.needs_triage,
        model_name=result.model_name,
        model_ready=result.model_ready,
        message=msg,
    )


@router.get("/categories", response_model=list[CategoryOut])
def categories(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.scalars(select(Category).order_by(Category.id)).all()


# ---------- create ----------
@router.post("/reports", response_model=ReportDetail, status_code=201)
async def create_report(
    image: UploadFile = File(...),
    category_key: str | None = Form(None, description="Citizen-confirmed category; defaults to AI top pick"),
    description: str = Form("", max_length=1000),
    address: str = Form("", max_length=255),
    ward: str = Form("", max_length=80),
    city: str = Form("", max_length=80),
    latitude: float | None = Form(None, ge=-90, le=90),
    longitude: float | None = Form(None, ge=-180, le=180),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    data = await _read_image(image)
    img_sha, img_dhash = image_hashes(data)
    result = classifier.predict(data, _category_keys(db))
    decision = route(db, result)
    ai_label = result.predictions[0].key if (result.predictions and result.model_ready) else "none"

    category, department, needs_triage, overrode = (
        decision.category,
        decision.department,
        decision.needs_triage,
        False,
    )
    if category_key and category_key != decision.category.key:
        chosen = db.scalar(select(Category).where(Category.key == category_key))
        if chosen is None:
            raise HTTPException(422, "Unknown category")
        category, overrode = chosen, True
        # A human-confirmed category is trusted, so it goes straight to that department.
        department, needs_triage = chosen.department, chosen.key == "other"
    elif category_key and decision.needs_triage and category_key != "other":
        # Citizen confirmed the (low-confidence) AI guess explicitly.
        department, needs_triage = category.department, False

    dup_report, dup_flag_type, dup_detail = find_duplicate_report(
        db,
        image_sha256=img_sha,
        image_dhash=img_dhash,
        category_id=category.id,
        latitude=latitude,
        longitude=longitude,
    )

    now = datetime.now(timezone.utc)
    seq = (db.scalar(select(func.count()).select_from(Report)) or 0) + 1001
    report = Report(
        reference=f"CL-{now:%y%m%d}-{seq}",
        reporter_id=user.id,
        category_id=category.id,
        department_id=department.id,
        title=category.label,
        description=description.strip(),
        image_path=_save_jpeg(data),
        image_sha256=img_sha,
        image_dhash=img_dhash,
        latitude=latitude,
        longitude=longitude,
        address=address.strip(),
        ward=ward.strip() or user.ward or "Ward 9",
        city=city.strip() or user.city or "Raipur",
        state=user.state or "Chhattisgarh",
        is_duplicate=dup_report is not None,
        duplicate_of_id=dup_report.id if dup_report else None,
        status=Status.submitted,
        priority=category.default_priority,
        ai_label=ai_label,
        ai_confidence=decision.confidence,
        ai_model=result.model_name,
        user_overrode_ai=overrode,
        needs_triage=needs_triage,
        due_at=now + timedelta(hours=department.sla_hours),
    )
    db.add(report)
    db.flush()
    db.add(ReportEvent(report_id=report.id, kind="created", actor=user.name, message="Report submitted"))
    if result.model_ready:
        how = f"AI classified as {category.label} ({decision.confidence:.0%})" if not overrode else (
            f"Citizen changed category to {category.label} (AI suggested {ai_label})"
        )
    else:
        how = f"Category set to {category.label} by citizen (AI model not trained yet)"
    db.add(ReportEvent(report_id=report.id, kind="routed", actor="CivicLens AI", message=f"{how} → routed to {department.name}"))

    points_awarded = 0
    reward_note = ""
    if dup_report is not None and dup_flag_type and dup_detail:
        reward_note = f"Duplicate detected ({dup_detail}) — 0 Swachh Points awarded."
        record_flag(
            db,
            user_id=user.id,
            entity_type="report",
            entity_id=report.id,
            flag_type=dup_flag_type,
            severity="warn",
            details=dup_detail,
        )
        db.add(ReportEvent(report_id=report.id, kind="note", actor="Anti-Gaming Guard", message=dup_detail))
    elif user.is_flagged:
        reward_note = "Account flagged for review — points suspended."
    else:
        entry = award_points(
            db,
            user=user,
            delta=POINTS_REPORT_SUBMIT,
            action_type="report_submit",
            source_type="report",
            source_id=report.id,
            description=f"Valid report {report.reference}: {category.label}",
        )
        points_awarded = entry.delta if entry else 0
        reward_note = f"+{points_awarded} Swachh Points added to your wallet!"

    db.commit()
    db.refresh(report)
    notifications.notify_report_created(
        reporter_email=user.email,
        dept_email=department.email,
        reference=report.reference,
        title=report.title,
        dept_name=department.name,
        priority=report.priority.value,
        address=report.address,
        latitude=report.latitude,
        longitude=report.longitude,
        due_at=report.due_at,
    )
    return to_detail(db, report, user, points_awarded=points_awarded, reward_note=reward_note)


# ---------- read ----------
@router.get("/reports", response_model=ReportList)
def list_reports(
    scope: str = Query("mine", pattern="^(mine|all|department)$"),
    status_: Status | None = Query(None, alias="status"),
    category: str | None = None,
    q: str | None = Query(None, max_length=80),
    overdue: bool = False,
    open_only: bool = Query(False, alias="open"),
    needs_triage: bool = False,
    limit: int = Query(30, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    stmt = select(Report)
    if scope == "mine":
        stmt = stmt.where(Report.reporter_id == user.id)
    elif scope == "department":
        if user.role == Role.citizen:
            raise HTTPException(403, "Officials only")
        if user.role == Role.officer and user.department_id:
            stmt = stmt.where(Report.department_id == user.department_id)
    if status_:
        stmt = stmt.where(Report.status == status_)
    if category:
        stmt = stmt.join(Category, Category.id == Report.category_id).where(Category.key == category)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Report.title.ilike(like), Report.address.ilike(like), Report.reference.ilike(like)))
    if open_only:
        stmt = stmt.where(Report.status.notin_(escalation.CLOSED))
    if needs_triage:
        stmt = stmt.where(Report.needs_triage.is_(True), Report.status.notin_(escalation.CLOSED))
    if overdue:
        stmt = stmt.where(Report.status.notin_(escalation.CLOSED), Report.due_at < datetime.now(timezone.utc))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(Report.created_at.desc()).limit(limit).offset(offset)).all()
    return ReportList(items=[to_brief(db, r, user) for r in rows], total=total)


@router.get("/reports/{report_id}", response_model=ReportDetail)
def get_report(report_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return to_detail(db, _get_report(db, report_id), user)


# ---------- actions ----------
@router.post("/reports/{report_id}/upvote", response_model=ReportDetail)
def toggle_upvote(report_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    r = _get_report(db, report_id)
    existing = db.scalar(select(Upvote).where(Upvote.report_id == r.id, Upvote.user_id == user.id))
    if existing:
        db.delete(existing)
    else:
        db.add(Upvote(report_id=r.id, user_id=user.id))
    db.commit()
    db.refresh(r)
    return to_detail(db, r, user)


@router.post("/reports/{report_id}/review", response_model=ReportDetail)
def submit_resolution_review(
    report_id: int,
    body: ResolutionReviewIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Citizen real-time review: confirm whether the problem is actually solved or still unresolved."""
    r = _get_report(db, report_id)
    existing = db.scalar(
        select(ResolutionReview).where(ResolutionReview.report_id == r.id, ResolutionReview.user_id == user.id)
    )
    if existing:
        existing.is_solved = body.is_solved
        existing.comment = body.comment.strip()
    else:
        db.add(
            ResolutionReview(
                report_id=r.id,
                user_id=user.id,
                is_solved=body.is_solved,
                comment=body.comment.strip(),
            )
        )
    verdict = "Solved" if body.is_solved else "Not solved yet"
    note = f" — {body.comment.strip()}" if body.comment.strip() else ""
    db.add(
        ReportEvent(
            report_id=r.id,
            kind="note",
            actor=user.name,
            message=f"User verification: {verdict}{note}",
        )
    )
    db.commit()
    db.refresh(r)
    return to_detail(db, r, user)


@router.post("/reports/{report_id}/escalate", response_model=ReportDetail)
def manual_escalate(report_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    r = _get_report(db, report_id)
    if r.reporter_id != user.id and user.role == Role.citizen:
        raise HTTPException(403, "Only the reporter or an official can escalate this report")
    if r.status in escalation.CLOSED:
        raise HTTPException(409, "This report is already closed")
    cooldown = timedelta(minutes=settings.manual_escalation_cooldown_minutes)
    last = r.last_manual_escalation_at
    if last and datetime.now(timezone.utc) - escalation.as_utc(last) < cooldown:
        raise HTTPException(429, f"You can escalate again in {settings.manual_escalation_cooldown_minutes} minutes")
    if not escalation.escalate(db, r, actor=user.name, reason="escalated on request"):
        raise HTTPException(409, "Already at the highest escalation level")
    r.last_manual_escalation_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(r)
    return to_detail(db, r, user)


@router.post("/reports/{report_id}/notify", response_model=EmailAuthorityOut)
def email_authority(
    report_id: int,
    body: EmailAuthorityIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """One-click email to the responsible authority with accurate concern & location details."""
    r = _get_report(db, report_id)
    if r.reporter_id != user.id and user.role == Role.citizen:
        raise HTTPException(403, "Only the reporter or an official can notify authorities")
    to_email = r.department.email or f"{r.department.code.lower()}@city.example"
    to_name = r.department.name
    note = body.note.strip() if body and body.note else ""
    subject, text_body, mailto_url, sent_via_smtp = notifications.build_authority_concern_email(
        to_email=to_email,
        to_name=to_name,
        from_name=user.name,
        from_email=user.email,
        reference=r.reference,
        title=r.title,
        description=r.description,
        priority=r.priority.value,
        status_label=r.status.value.replace("_", " "),
        escalation_title=ESCALATION_LADDER[r.escalation_level],
        address=r.address,
        latitude=r.latitude,
        longitude=r.longitude,
        note=note,
    )
    db.add(
        ReportEvent(
            report_id=r.id,
            kind="note",
            actor=user.name,
            message=f"Emailed {to_name} ({to_email})" + (f" — {note}" if note else ""),
        )
    )
    db.commit()
    db.refresh(r)
    return EmailAuthorityOut(
        to_name=to_name,
        to_email=to_email,
        from_name=user.name,
        from_email=user.email,
        subject=subject,
        body=text_body,
        mailto_url=mailto_url,
        sent_via_smtp=sent_via_smtp,
        report=to_detail(db, r, user),
    )


@router.post("/reports/{report_id}/cleanups", response_model=CleanupCreateResult, status_code=201)
async def submit_cleanup_proof(
    report_id: int,
    after_image: UploadFile = File(...),
    difficulty: CleanupDifficulty = Form(CleanupDifficulty.easy),
    waste_kg_estimate: float = Form(0.0, ge=0, le=5000),
    latitude: float | None = Form(None, ge=-90, le=90),
    longitude: float | None = Form(None, ge=-180, le=180),
    notes: str = Form("", max_length=255),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Submit before/after clean-up proof for Swachh Points (50-200 pts with geofence & verification)."""
    r = _get_report(db, report_id)
    data = await _read_image(after_image)
    after_sha, after_dhash = image_hashes(data)
    saved_name = _save_jpeg(data)
    cleanup, note = create_cleanup_submission(
        db,
        report=r,
        user=user,
        after_image_path=saved_name,
        after_sha256=after_sha,
        after_dhash=after_dhash,
        difficulty=difficulty,
        waste_kg_estimate=waste_kg_estimate,
        latitude=latitude,
        longitude=longitude,
        notes=notes,
    )
    db.commit()
    db.refresh(cleanup)
    return CleanupCreateResult(cleanup=to_cleanup_out(db, cleanup, user), message=note)


# ---------- staff ----------
def _check_scope(user: User, r: Report) -> None:
    if user.role == Role.officer and user.department_id != r.department_id:
        raise HTTPException(403, "This report belongs to another department")


@router.patch("/reports/{report_id}/status", response_model=ReportDetail)
def update_status(
    report_id: int, body: StatusUpdateIn, db: Session = Depends(get_db), user: User = Depends(require_staff)
):
    r = _get_report(db, report_id)
    _check_scope(user, r)
    r.status = body.status
    r.resolved_at = datetime.now(timezone.utc) if body.status == Status.resolved else None
    label = body.status.value.replace("_", " ")
    msg = f"Status changed to {label}" + (f" — {body.note.strip()}" if body.note.strip() else "")
    db.add(ReportEvent(report_id=r.id, kind="status", actor=f"{user.name}", message=msg))

    if body.status == Status.rejected:
        active_entries = db.scalars(
            select(PointLedger).where(
                PointLedger.source_type == "report",
                PointLedger.source_id == r.id,
                PointLedger.status == LedgerStatus.posted,
                PointLedger.delta > 0,
            )
        ).all()
        for entry in active_entries:
            reverse_ledger_entry(
                db,
                entry=entry,
                actor=user,
                reason=body.note.strip() or "Report rejected",
                apply_strike=True,
            )

    db.commit()
    db.refresh(r)
    notifications.notify_status_changed(
        reporter_email=getattr(r.reporter, "email", ""),
        reference=r.reference,
        title=r.title,
        status_label=label,
        actor=user.name,
        note=body.note.strip(),
    )
    return to_detail(db, r, user)


@router.patch("/reports/{report_id}/reassign", response_model=ReportDetail)
def reassign(
    report_id: int, body: ReassignIn, db: Session = Depends(get_db), user: User = Depends(require_staff)
):
    """Triage desk / admin re-routes a report; this is how human corrections are captured."""
    r = _get_report(db, report_id)
    if user.role == Role.officer and user.department.code != "TRIAGE" and user.department_id != r.department_id:
        raise HTTPException(403, "This report belongs to another department")
    cat = db.scalar(select(Category).where(Category.key == body.category_key))
    if cat is None:
        raise HTTPException(422, "Unknown category")
    r.category_id, r.department_id, r.needs_triage = cat.id, cat.department_id, cat.key == "other"
    r.priority = cat.default_priority
    r.title = cat.label
    r.due_at = datetime.now(timezone.utc) + timedelta(hours=cat.department.sla_hours)
    r.escalation_level = 0
    db.add(ReportEvent(report_id=r.id, kind="routed", actor=user.name, message=f"Re-routed to {cat.department.name} as {cat.label}"))
    db.commit()
    db.refresh(r)
    notifications.notify_reassigned(
        reporter_email=getattr(r.reporter, "email", ""),
        dept_email=cat.department.email,
        reference=r.reference,
        title=r.title,
        dept_name=cat.department.name,
        actor=user.name,
        due_at=r.due_at,
    )
    return to_detail(db, r, user)
