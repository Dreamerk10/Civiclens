from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Category, Department, Report, Role, User
from ..schemas import CategoryCount, DashboardOut, DayCount, DepartmentLoad, StatBlock
from ..services.escalation import CLOSED, as_utc, is_overdue
from ..models import Status

router = APIRouter(prefix="/api", tags=["dashboard"])


@router.get("/dashboard", response_model=DashboardOut)
def dashboard(
    scope: str = "mine",
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Aggregates computed in Python so the same code works on SQLite and PostgreSQL."""
    stmt = select(Report)
    if scope == "mine" or user.role == Role.citizen and scope != "city":
        scope = "mine"
        stmt = stmt.where(Report.reporter_id == user.id)
    elif scope == "department" and user.role == Role.officer and user.department_id:
        stmt = stmt.where(Report.department_id == user.department_id)
    else:
        scope = "city" if scope != "department" else "department"
    reports = db.scalars(stmt).all()

    open_ = [r for r in reports if r.status not in CLOSED]
    resolved = [r for r in reports if r.status == Status.resolved]
    durations = [
        (as_utc(r.resolved_at) - as_utc(r.created_at)).total_seconds() / 3600
        for r in resolved
        if r.resolved_at
    ]
    stats = StatBlock(
        total=len(reports),
        open=len(open_),
        resolved=len(resolved),
        overdue=sum(is_overdue(r) for r in reports),
        escalated=sum(1 for r in open_ if r.escalation_level > 0),
        avg_resolution_hours=round(sum(durations) / len(durations), 1) if durations else None,
    )

    cats = {c.id: c for c in db.scalars(select(Category))}
    counts: dict[int, int] = {}
    for r in reports:
        counts[r.category_id] = counts.get(r.category_id, 0) + 1
    by_category = [
        CategoryCount(key=cats[cid].key, label=cats[cid].label, count=n)
        for cid, n in sorted(counts.items(), key=lambda kv: -kv[1])
    ]

    today = datetime.now(timezone.utc).date()
    days = [today - timedelta(days=i) for i in range(13, -1, -1)]
    rep_by_day = {d: 0 for d in days}
    res_by_day = {d: 0 for d in days}
    for r in reports:
        d = as_utc(r.created_at).date()
        if d in rep_by_day:
            rep_by_day[d] += 1
        if r.resolved_at and as_utc(r.resolved_at).date() in res_by_day:
            res_by_day[as_utc(r.resolved_at).date()] += 1
    last_14 = [DayCount(date=d.isoformat(), reported=rep_by_day[d], resolved=res_by_day[d]) for d in days]

    by_department: list[DepartmentLoad] = []
    if scope != "mine":
        for dep in db.scalars(select(Department).order_by(Department.name)):
            mine = [r for r in reports if r.department_id == dep.id and r.status not in CLOSED]
            if mine or scope == "city":
                by_department.append(
                    DepartmentLoad(code=dep.code, name=dep.name, open=len(mine), overdue=sum(is_overdue(r) for r in mine))
                )

    return DashboardOut(
        scope=scope, stats=stats, by_category=by_category, last_14_days=last_14, by_department=by_department
    )
