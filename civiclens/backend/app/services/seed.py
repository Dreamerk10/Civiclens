"""Reference data (departments/categories/campaigns/quests) + optional demo users and reports."""
from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone

from PIL import Image, ImageDraw
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import (
    AdoptedSpot,
    CampaignHashtag,
    Category,
    CleanupDifficulty,
    CleanupSubmission,
    Department,
    LedgerStatus,
    PointLedger,
    Priority,
    QuestMember,
    Report,
    ReportEvent,
    Role,
    SpotCheckin,
    Status,
    TeamQuest,
    Upvote,
    User,
    UserSegment,
    VerificationStatus,
)
from ..security import hash_password
from .anti_gaming import image_hashes
from .escalation import level_deadline
from .rewards import award_points, recompute_user_points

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

CAMPAIGN_HASHTAGS = [
    ("#CleanIndia", "National Clean India Mission", None, 1),
    ("#CleanIndiaWeekend", "Weekend Community Clean-up Drives", "garbage", 2),
    ("#PloggingChallenge", "Walk, Pick Litter & Log Plastic", "garbage", 3),
    ("#MyStreetMyPride", "Adopt-a-Spot & Ward Pride", "graffiti", 4),
    ("#FixMyWard", "Rapid Civic Escalation & Repair", "pothole", 5),
    ("#SaveEveryDrop", "Zero Water Leakage Movement", "water_leak", 6),
]

DEMO_PASSWORD = "Demo@1234"


def seed_reference_data(db: Session) -> None:
    if not db.scalar(select(func.count()).select_from(Department)):
        depts = {}
        for code, name, desc, sla in DEPARTMENTS:
            d = Department(code=code, name=name, description=desc, sla_hours=sla, email=f"{code.lower()}@city.example")
            db.add(d)
            depts[code] = d
        db.flush()
        for key, label, code, prio in CATEGORIES:
            db.add(Category(key=key, label=label, department_id=depts[code].id, default_priority=prio))
        db.commit()

    if not db.scalar(select(func.count()).select_from(CampaignHashtag)):
        for tag, title, cat_key, prio in CAMPAIGN_HASHTAGS:
            db.add(CampaignHashtag(tag=tag, title=title, category_key=cat_key, priority=prio))
        db.commit()

    if not db.scalar(select(func.count()).select_from(TeamQuest)):
        now = datetime.now(timezone.utc)
        quests = [
            TeamQuest(
                slug="clean-india-weekend-ward9",
                title="Ward 9 Weekend Plastic Drive",
                description="Join neighbors this weekend to clear single-use plastic around market lanes.",
                ward="Ward 9",
                city="Raipur",
                hashtag="#CleanIndiaWeekend",
                target_members=40,
                reward_points=15,
                starts_at=now - timedelta(days=2),
                ends_at=now + timedelta(days=12),
            ),
            TeamQuest(
                slug="plogging-central-park",
                title="Morning Plogging Challenge",
                description="30-minute walk + litter pick around Central Park & Station Road.",
                ward="Ward 9",
                city="Raipur",
                hashtag="#PloggingChallenge",
                target_members=30,
                reward_points=15,
                starts_at=now - timedelta(days=1),
                ends_at=now + timedelta(days=21),
            ),
            TeamQuest(
                slug="my-street-my-pride",
                title="My Street My Pride",
                description="Keep your block litter-free and post a weekly Adopt-a-Spot check-in.",
                ward="Ward 12",
                city="Raipur",
                hashtag="#MyStreetMyPride",
                target_members=50,
                reward_points=15,
                starts_at=now - timedelta(days=3),
                ends_at=now + timedelta(days=30),
            ),
        ]
        db.add_all(quests)
        db.commit()


def _placeholder_image(path, label: str, seed: int) -> str:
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
    return path.read_bytes()


def seed_demo(db: Session) -> None:
    s = get_settings()
    if not s.seed_demo_data:
        return
    if db.scalar(select(func.count()).select_from(User)):
        if not db.scalar(select(func.count()).select_from(PointLedger)):
            existing_reports = db.scalars(select(Report).where(Report.is_duplicate.is_(False))).all()
            touched: set[int] = set()
            for r in existing_reports:
                owner = db.get(User, r.reporter_id)
                if owner and not owner.is_flagged:
                    award_points(
                        db,
                        user=owner,
                        delta=10,
                        action_type="report_submit",
                        source_type="report",
                        source_id=r.id,
                        description=f"Valid report {r.reference}: {r.title}",
                        created_at=r.created_at,
                    )
                    touched.add(owner.id)
            if touched:
                db.commit()
        return
    depts = {d.code: d for d in db.scalars(select(Department))}
    cats = {c.key: c for c in db.scalars(select(Category))}
    pw = hash_password(DEMO_PASSWORD)

    admin = User(
        name="City Admin",
        email="admin@civiclens.app",
        password_hash=pw,
        role=Role.admin,
        referral_code="CLADMIN01",
    )
    citizen = User(
        name="Aarav Sharma",
        email="demo@civiclens.app",
        password_hash=pw,
        referral_code="CLAARAV9",
        ward="Ward 9",
        city="Raipur",
        state="Chhattisgarh",
        segment=UserSegment.individual,
    )
    neighbour = User(
        name="Meera Iyer",
        email="meera@civiclens.app",
        password_hash=pw,
        referral_code="CLMEERA4",
        referred_by_id=None,
        ward="Ward 9",
        city="Raipur",
        state="Chhattisgarh",
        segment=UserSegment.individual,
    )
    school_unit = User(
        name="Greenwood NSS Unit",
        email="nss@civiclens.app",
        password_hash=pw,
        referral_code="CLNSS101",
        ward="Ward 9",
        city="Raipur",
        state="Chhattisgarh",
        segment=UserSegment.school,
        org_name="Greenwood Public School NSS",
    )
    rwa_group = User(
        name="Lakeview RWA",
        email="rwa@civiclens.app",
        password_hash=pw,
        referral_code="CLRWA202",
        ward="Ward 12",
        city="Raipur",
        state="Chhattisgarh",
        segment=UserSegment.rwa,
        org_name="Lakeview Colony RWA",
    )
    corp_team = User(
        name="CivicTech Volunteers",
        email="corp@civiclens.app",
        password_hash=pw,
        referral_code="CLCORP33",
        ward="Ward 9",
        city="Raipur",
        state="Chhattisgarh",
        segment=UserSegment.company,
        org_name="CivicTech India",
    )
    officers = [
        User(
            name=f"{d.name.split(' ')[0]} Officer",
            email=f"{code.lower()}@civiclens.app",
            password_hash=pw,
            role=Role.officer,
            department_id=d.id,
            referral_code=f"CL{code}OFF",
        )
        for code, d in depts.items()
    ]
    db.add_all([admin, citizen, neighbour, school_unit, rwa_group, corp_team, *officers])
    db.flush()
    neighbour.referred_by_id = citizen.id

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
    seeded_reports: list[Report] = []
    for i in range(18):
        key = keys[i % len(keys)]
        cat = cats[key]
        dept = cat.department
        created = now - timedelta(days=rnd.randint(0, 13), hours=rnd.randint(0, 20))
        fname = f"seed_{i}.jpg"
        raw = _placeholder_image(s.upload_dir / fname, cat.label, i)
        sha, dhash = image_hashes(raw)
        age_h = (now - created).total_seconds() / 3600
        status = rnd.choices(
            [Status.submitted, Status.assigned, Status.in_progress, Status.resolved],
            weights=[2, 2, 2, 4],
        )[0]
        level = 0
        if status != Status.resolved:
            level = min(3, int(age_h // max(dept.sla_hours / 1.5, 1)))
        reporter = citizen if i % 3 else neighbour
        r = Report(
            reference=f"CL-{created:%y%m%d}-{1000 + i}",
            reporter_id=reporter.id,
            category_id=cat.id,
            department_id=dept.id,
            title=cat.label,
            description="Seed report for demonstration.",
            image_path=fname,
            image_sha256=sha,
            image_dhash=dhash,
            latitude=21.25 + rnd.random() * 0.02,
            longitude=81.63 + rnd.random() * 0.02,
            address=rnd.choice(places),
            ward=reporter.ward,
            city=reporter.city,
            state=reporter.state,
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
        seeded_reports.append(r)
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
        award_points(
            db,
            user=reporter,
            delta=10,
            action_type="report_submit",
            source_type="report",
            source_id=r.id,
            description=f"Valid report {r.reference}: {cat.label}",
            created_at=created,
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

    # Seed Swachh Points depth: multi-week streak, expiring-soon entry, segment competitors, quest & cleanup proof
    award_points(
        db,
        user=citizen,
        delta=25,
        action_type="referral_bonus",
        source_type="user",
        source_id=neighbour.id,
        description="Referral bonus: Meera Iyer joined CivicLens",
        created_at=now - timedelta(days=14),
    )
    # Add an entry expiring in 12 days so the expiring-points indicator works immediately
    db.add(
        PointLedger(
            user_id=citizen.id,
            delta=120,
            action_type="cleanup_complete",
            status=LedgerStatus.posted,
            source_type="cleanup",
            source_id=None,
            description="Verified clean-up: Sector 14 Market Lane (medium)",
            expires_at=now + timedelta(days=12),
            created_at=now - timedelta(days=21),
        )
    )
    award_points(db, user=school_unit, delta=180, action_type="cleanup_complete", description="NSS Campus Clean-up Drive", created_at=now - timedelta(days=2))
    award_points(db, user=rwa_group, delta=140, action_type="cleanup_complete", description="Lakeview Colony Park Clean-up", created_at=now - timedelta(days=3))
    award_points(db, user=corp_team, delta=95, action_type="cleanup_complete", description="Station Road Plogging Sprint", created_at=now - timedelta(days=1))

    # Join first active quest for demo citizen
    first_quest = db.scalars(select(TeamQuest).order_by(TeamQuest.id.asc())).first()
    if first_quest:
        db.add(QuestMember(quest_id=first_quest.id, user_id=citizen.id))
        award_points(
            db,
            user=citizen,
            delta=15,
            action_type="quest_join",
            source_type="quest",
            source_id=first_quest.id,
            description=f"Joined quest: {first_quest.title}",
            created_at=now - timedelta(days=1),
        )

    # Seed an AdoptedSpot + past check-in (8 days ago so user can check in right now for +20 pts!)
    spot = AdoptedSpot(
        user_id=citizen.id,
        name="Central Park North Gate",
        address="MG Road, near Central Park",
        ward="Ward 9",
        latitude=21.255,
        longitude=81.635,
        last_checkin_at=now - timedelta(days=8),
    )
    db.add(spot)
    db.flush()
    spot_img = "seed_spot_0.jpg"
    spot_raw = _placeholder_image(s.upload_dir / spot_img, "Spot Upkeep", 99)
    spot_sha, _ = image_hashes(spot_raw)
    db.add(
        SpotCheckin(
            spot_id=spot.id,
            user_id=citizen.id,
            image_path=spot_img,
            image_sha256=spot_sha,
            latitude=21.255,
            longitude=81.635,
            distance_meters=4.2,
            geofence_ok=True,
            points_awarded=20,
            note="Swept leaves and cleared plastic wrappers",
            created_at=now - timedelta(days=8),
        )
    )
    award_points(
        db,
        user=citizen,
        delta=20,
        action_type="adopt_spot_upkeep",
        source_type="spot_checkin",
        source_id=spot.id,
        description="Adopt-a-Spot weekly upkeep: Central Park North Gate",
        created_at=now - timedelta(days=8),
    )

    # Seed a verified before/after cleanup on the first resolved report + a pending peer verification cleanup
    after_fname = "seed_after_0.jpg"
    after_raw = _placeholder_image(s.upload_dir / after_fname, "Clean After Photo", 123)
    after_sha, after_dhash = image_hashes(after_raw)
    target_report = next((rep for rep in seeded_reports if rep.status != Status.resolved), seeded_reports[0])
    pending_cleanup = CleanupSubmission(
        report_id=target_report.id,
        user_id=neighbour.id,
        before_image_path=target_report.image_path,
        after_image_path=after_fname,
        after_image_sha256=after_sha,
        after_image_dhash=after_dhash,
        difficulty=CleanupDifficulty.medium,
        points_awarded=100,
        waste_kg_estimate=2.5,
        latitude=target_report.latitude,
        longitude=target_report.longitude,
        distance_meters=12.0,
        geofence_ok=True,
        duplicate_photo=False,
        verification_status=VerificationStatus.pending,
        peer_approvals=1,
        notes="Cleared 2.5kg plastic and swept curb",
    )
    db.add(pending_cleanup)
    db.flush()
    award_points(
        db,
        user=neighbour,
        delta=100,
        action_type="cleanup_complete",
        status=LedgerStatus.held,
        source_type="cleanup",
        source_id=pending_cleanup.id,
        description=f"Clean-up on {target_report.reference} (medium)",
        created_at=now - timedelta(hours=3),
    )

    for u in (citizen, neighbour, school_unit, rwa_group, corp_team):
        recompute_user_points(db, u)

    db.commit()
