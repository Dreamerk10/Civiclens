"""SLA-driven escalation up the municipal ladder."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import SessionLocal
from ..models import ESCALATION_LADDER, Report, ReportEvent, Status
from . import notifications

log = logging.getLogger("civiclens.escalation")
MAX_LEVEL = len(ESCALATION_LADDER) - 1
CLOSED = (Status.resolved, Status.rejected)


def as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def level_deadline(report: Report, from_time: datetime | None = None) -> datetime:
    """Each higher level gets half the previous window, so serious neglect moves fast."""
    base = report.department.sla_hours
    hours = max(base / (2 ** report.escalation_level), 1)
    return (from_time or datetime.now(timezone.utc)) + timedelta(hours=hours)


def is_overdue(report: Report) -> bool:
    return report.status not in CLOSED and as_utc(report.due_at) < datetime.now(timezone.utc)


def escalate(db: Session, report: Report, *, actor: str, reason: str) -> bool:
    if report.status in CLOSED or report.escalation_level >= MAX_LEVEL:
        return False
    report.escalation_level += 1
    report.due_at = level_deadline(report)
    db.add(
        ReportEvent(
            report_id=report.id,
            kind="escalated",
            actor=actor,
            message=f"Escalated to {ESCALATION_LADDER[report.escalation_level]} — {reason}",
        )
    )
    notifications.notify_escalated(
        reporter_email=getattr(report.reporter, "email", ""),
        dept_email=getattr(report.department, "email", ""),
        reference=report.reference,
        title=report.title,
        level_title=ESCALATION_LADDER[report.escalation_level],
        reason=reason,
        due_at=report.due_at,
    )
    return True


def run_sla_sweep(db: Session) -> int:
    now = datetime.now(timezone.utc)
    rows = db.execute(select(Report).where(Report.status.notin_(CLOSED))).scalars().all()
    count = 0
    for r in rows:
        if as_utc(r.due_at) < now and escalate(db, r, actor="System", reason="SLA deadline missed"):
            count += 1
    if count:
        db.commit()
    return count


async def escalation_loop() -> None:
    interval = get_settings().escalation_interval_seconds
    while True:
        try:
            with SessionLocal() as db:
                n = await asyncio.to_thread(run_sla_sweep, db)
                if n:
                    log.info("Auto-escalated %d report(s)", n)
        except Exception:  # noqa: BLE001
            log.exception("SLA sweep failed")
        await asyncio.sleep(interval)
