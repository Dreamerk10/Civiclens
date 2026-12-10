"""Reference data (departments/categories) + optional demo users and reports."""
from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

from PIL import Image, ImageDraw
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import (
    Category,
    Department,
    Priority,
    Report,
    ReportEvent,
    Role,
    Status,
    Upvote,
    User,
)
from ..security import hash_password
from .escalation import level_deadline

DEPARTMENTS = [
    ("ROADS", "Roads & Infrastructure", "Potholes, road damage, footpaths", 72),
    ("SANI", "Sanitation & Solid Waste", "Garbage collection and street cleaning", 48),
    ("WATER", "Water Supply & Sewerage", "Leaks, burst pipes, sewage overflow", 24),
    ("ELEC", "Street Lighting & Electrical", "Streetlights and public electrical faults", 48),
    ("HORT", "Parks & Horticulture", "Fallen trees, public gardens", 36),
    ("ENF", "Municipal Enforcement", "Defacement, encroachment, illegal postings", 96),
    ("TRIAGE", "Citizen Services Desk", "Unclassified or low-confidence reports awaiting human routing", 24),
]

# key == label emitted by the ML model (see ml/classes.json)
CATEGORIES = [
    ("pothole", "Pothole / Road damage", "ROADS", Priority.high),
    ("garbage", "Garbage / Overflowing bin", "SANI", Priority.medium),
    ("water_leak", "Water leak / Sewage", "WATER", Priority.high),
    ("streetlight", "Broken streetlight", "ELEC", Priority.medium),
    ("fallen_tree", "Fallen tree", "HORT", Priority.critical),
    ("graffiti", "Graffiti / Defacement", "ENF", Priority.low),
    ("other", "Other / Unclear", "TRIAGE", Priority.low),
]

DEMO_PASSWORD = "Demo@1234"


def seed_reference_data(db: Session) -> None:
    if db.scalar(select(func.count()).select_from(Department)):
        return
    depts = {}
    for code, name, desc, sla in DEPARTMENTS:
        d = Department(code=code, name=name, description=desc, sla_hours=sla, email=f"{code.lower()}@city.example")
        db.add(d)
        depts[code] = d
    db.flush()
    for key, label, code, prio in CATEGORIES:
        db.add(Category(key=key, label=label, department_id=depts[code].id, default_priority=prio))
    db.commit()


def _placeholder_image(path, label: str, seed: int) -> None:
    rnd = random.Random(seed)
    img = Image.new("RGB", (640, 480), (rnd.randint(40, 90), rnd.randint(50, 100), rnd.randint(60, 110)))
    d = ImageDraw.Draw(img)
    for _ in range(14):
        x, y = rnd.randint(0, 640), rnd.randint(0, 480)
        r = rnd.randint(30, 140)
        c = tuple(min(255, v + rnd.randint(10, 60)) for v in img.getpixel((min(x, 639), min(y, 479))))
        d.ellipse((x - r, y - r, x + r, y + r), fill=c)
    d.rectangle((0, 420, 640, 480), fill=(15, 23, 42))
    d.text((18, 438), f"DEMO SEED IMAGE · {label}", fill=(226, 232, 240))
    img.save(path, "JPEG", quality=82)


def seed_demo(db: Session) -> None:
    s = get_settings()
    if not s.seed_demo_data or db.scalar(select(func.count()).select_from(User)):
        return
    depts = {d.code: d for d in db.scalars(select(Department))}
    cats = {c.key: c for c in db.scalars(select(Category))}
    pw = hash_password(DEMO_PASSWORD)

    admin = User(name="City Admin", email="admin@civiclens.app", password_hash=pw, role=Role.admin)
    citizen = User(name="Aarav Sharma", email="demo@civiclens.app", password_hash=pw)
    neighbour = User(name="Meera Iyer", email="meera@civiclens.app", password_hash=pw)
    officers = [
        User(
            name=f"{d.name.split(' ')[0]} Officer",
            email=f"{code.lower()}@civiclens.app",
            password_hash=pw,
            role=Role.officer,
            department_id=d.id,
        )
        for code, d in depts.items()
    ]
    db.add_all([admin, citizen, neighbour, *officers])
    db.flush()

    s.upload_dir.mkdir(parents=True, exist_ok=True)
    rnd = random.Random(7)
    places = [
        "MG Road, near Central Park",
        "Sector 12 Market, Gate 2",
        "Lakeview Colony, Lane 4",
        "Station Road crossing",
        "Civil Lines, opposite Library",
        "Ring Road, Ward 9",
    ]
    keys = ["pothole", "garbage", "water_leak", "streetlight", "fallen_tree", "graffiti"]
    now = datetime.now(timezone.utc)
    for i in range(18):
        key = keys[i % len(keys)]
        cat = cats[key]
        dept = cat.department
        created = now - timedelta(days=rnd.randint(0, 13), hours=rnd.randint(0, 20))
        fname = f"seed_{i}.jpg"
        _placeholder_image(s.upload_dir / fname, cat.label, i)
        age_h = (now - created).total_seconds() / 3600
        status = rnd.choices(
            [Status.submitted, Status.assigned, Status.in_progress, Status.resolved],
            weights=[2, 2, 2, 4],
        )[0]
        level = 0
        if status != Status.resolved:
            level = min(3, int(age_h // max(dept.sla_hours / 1.5, 1)))
        r = Report(
            reference=f"CL-{created:%y%m%d}-{1000 + i}",
            reporter_id=(citizen if i % 3 else neighbour).id,
            category_id=cat.id,
            department_id=dept.id,
            title=cat.label,
            description="Seed report for demonstration.",
            image_path=fname,
            latitude=21.25 + rnd.random() * 0.02,
            longitude=81.63 + rnd.random() * 0.02,
            address=rnd.choice(places),
            status=status,
            priority=cat.default_priority,
            ai_label=key,
            ai_confidence=round(rnd.uniform(0.72, 0.98), 3),
            ai_model="seed-data",
            escalation_level=level,
            due_at=created + timedelta(hours=dept.sla_hours),
            created_at=created,
            updated_at=created,
        )
        db.add(r)
        db.flush()
        db.add(ReportEvent(report_id=r.id, kind="created", actor="Citizen", message="Report submitted", created_at=created))
        db.add(
            ReportEvent(
                report_id=r.id,
                kind="routed",
                actor="CivicLens AI",
                message=f"Classified as {cat.label} and routed to {dept.name}",
                created_at=created,
            )
        )
        if level:
            r.due_at = level_deadline(r, now)
            db.add(ReportEvent(report_id=r.id, kind="escalated", actor="System", message=f"Escalated to level {level} — SLA deadline missed", created_at=created + timedelta(hours=dept.sla_hours)))
        if status == Status.resolved:
            r.resolved_at = created + timedelta(hours=rnd.randint(6, min(dept.sla_hours, 90)))
            r.updated_at = r.resolved_at
            db.add(ReportEvent(report_id=r.id, kind="status", actor=f"{dept.name} team", message="Marked as resolved", created_at=r.resolved_at))
        if i % 2 == 0:
            db.add(Upvote(user_id=neighbour.id if r.reporter_id != neighbour.id else citizen.id, report_id=r.id))
    db.commit()
