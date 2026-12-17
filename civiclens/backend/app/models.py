from __future__ import annotations

import enum
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Role(str, enum.Enum):
    citizen = "citizen"
    officer = "officer"
    admin = "admin"


class Status(str, enum.Enum):
    submitted = "submitted"
    assigned = "assigned"
    in_progress = "in_progress"
    resolved = "resolved"
    rejected = "rejected"


class Priority(str, enum.Enum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


class UserSegment(str, enum.Enum):
    individual = "individual"
    school = "school"
    company = "company"
    rwa = "rwa"


class LedgerStatus(str, enum.Enum):
    posted = "posted"
    held = "held"
    reversed = "reversed"


class CleanupDifficulty(str, enum.Enum):
    easy = "easy"
    medium = "medium"
    hard = "hard"
    critical = "critical"


class VerificationStatus(str, enum.Enum):
    pending = "pending"
    verified = "verified"
    rejected = "rejected"


# Escalation ladder. Index == Report.escalation_level.
ESCALATION_LADDER = [
    "Ward Officer",
    "Department Head",
    "Zonal Commissioner",
    "Municipal Commissioner",
]


class Department(Base):
    __tablename__ = "departments"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(255), default="")
    email: Mapped[str] = mapped_column(String(120), default="")
    # Hours allowed at each escalation level before it moves up the ladder.
    sla_hours: Mapped[int] = mapped_column(Integer, default=72)

    categories: Mapped[list[Category]] = relationship(back_populates="department")


class Category(Base):
    """A problem type the AI model can output. Maps 1:1 to a model label."""

    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(32), unique=True, index=True)  # == model label
    label: Mapped[str] = mapped_column(String(80))
    default_priority: Mapped[Priority] = mapped_column(Enum(Priority), default=Priority.medium)
    department_id: Mapped[int] = mapped_column(ForeignKey("departments.id"))

    department: Mapped[Department] = relationship(back_populates="categories")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    email: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(128))
    role: Mapped[Role] = mapped_column(Enum(Role), default=Role.citizen)
    department_id: Mapped[int | None] = mapped_column(ForeignKey("departments.id"), nullable=True)

    # Module 3 & 4: Swachh rewards, hyperlocal leaderboards, referrals & privacy
    referral_code: Mapped[str | None] = mapped_column(String(16), unique=True, index=True, nullable=True)
    referred_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    ward: Mapped[str] = mapped_column(String(80), default="Ward 9")
    city: Mapped[str] = mapped_column(String(80), default="Raipur")
    state: Mapped[str] = mapped_column(String(80), default="Chhattisgarh")
    segment: Mapped[UserSegment] = mapped_column(Enum(UserSegment), default=UserSegment.individual)
    org_name: Mapped[str] = mapped_column(String(120), default="")
    points_balance: Mapped[int] = mapped_column(Integer, default=0)
    lifetime_points: Mapped[int] = mapped_column(Integer, default=0)
    fraud_strikes: Mapped[int] = mapped_column(Integer, default=0)
    is_flagged: Mapped[bool] = mapped_column(Boolean, default=False)
    public_anonymous: Mapped[bool] = mapped_column(Boolean, default=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    department: Mapped[Department | None] = relationship()
    ledger_entries: Mapped[list[PointLedger]] = relationship(
        foreign_keys="PointLedger.user_id", back_populates="user", cascade="all, delete-orphan"
    )


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    reference: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    reporter_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"))
    department_id: Mapped[int] = mapped_column(ForeignKey("departments.id"), index=True)

    title: Mapped[str] = mapped_column(String(140))
    description: Mapped[str] = mapped_column(Text, default="")
    image_path: Mapped[str] = mapped_column(String(255))
    after_image_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    image_sha256: Mapped[str] = mapped_column(String(64), default="", index=True)
    image_dhash: Mapped[str] = mapped_column(String(16), default="", index=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    address: Mapped[str] = mapped_column(String(255), default="")
    ward: Mapped[str] = mapped_column(String(80), default="Ward 9")
    city: Mapped[str] = mapped_column(String(80), default="Raipur")
    state: Mapped[str] = mapped_column(String(80), default="Chhattisgarh")
    is_duplicate: Mapped[bool] = mapped_column(Boolean, default=False)
    duplicate_of_id: Mapped[int | None] = mapped_column(ForeignKey("reports.id"), nullable=True)

    status: Mapped[Status] = mapped_column(Enum(Status), default=Status.submitted, index=True)
    priority: Mapped[Priority] = mapped_column(Enum(Priority), default=Priority.medium)

    # What the model said vs. what the citizen confirmed.
    ai_label: Mapped[str] = mapped_column(String(32))
    ai_confidence: Mapped[float] = mapped_column(Float, default=0.0)
    ai_model: Mapped[str] = mapped_column(String(64), default="")
    user_overrode_ai: Mapped[bool] = mapped_column(default=False)
    needs_triage: Mapped[bool] = mapped_column(default=False)

    escalation_level: Mapped[int] = mapped_column(Integer, default=0)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_manual_escalation_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    reporter: Mapped[User] = relationship(foreign_keys=[reporter_id])
    category: Mapped[Category] = relationship()
    department: Mapped[Department] = relationship()
    events: Mapped[list[ReportEvent]] = relationship(
        back_populates="report", order_by="ReportEvent.id", cascade="all, delete-orphan"
    )
    upvotes: Mapped[list[Upvote]] = relationship(cascade="all, delete-orphan")
    reviews: Mapped[list[ResolutionReview]] = relationship(cascade="all, delete-orphan")
    cleanups: Mapped[list[CleanupSubmission]] = relationship(
        back_populates="report", order_by="CleanupSubmission.id.desc()", cascade="all, delete-orphan"
    )


class ReportEvent(Base):
    """Timeline entry: creation, routing, status change, escalation, comment."""

    __tablename__ = "report_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("reports.id"), index=True)
    kind: Mapped[str] = mapped_column(String(24))  # created|routed|status|escalated|note
    message: Mapped[str] = mapped_column(String(255))
    actor: Mapped[str] = mapped_column(String(80), default="System")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    report: Mapped[Report] = relationship(back_populates="events")


class Upvote(Base):
    __tablename__ = "upvotes"
    __table_args__ = (UniqueConstraint("user_id", "report_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    report_id: Mapped[int] = mapped_column(ForeignKey("reports.id"), index=True)


class ResolutionReview(Base):
    """Citizen real-time verification of whether an issue is actually solved."""

    __tablename__ = "resolution_reviews"
    __table_args__ = (UniqueConstraint("user_id", "report_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    report_id: Mapped[int] = mapped_column(ForeignKey("reports.id"), index=True)
    is_solved: Mapped[bool] = mapped_column(default=True)
    comment: Mapped[str] = mapped_column(String(255), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


# ---------- Module 3 & 4: Swachh Points, Verification, Anti-Gaming & Impact ----------


class PointLedger(Base):
    """Append-only Swachh Points transaction log."""

    __tablename__ = "point_ledger"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    delta: Mapped[int] = mapped_column(Integer)
    action_type: Mapped[str] = mapped_column(String(32), index=True)
    status: Mapped[LedgerStatus] = mapped_column(Enum(LedgerStatus), default=LedgerStatus.posted, index=True)
    source_type: Mapped[str] = mapped_column(String(32), default="")
    source_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    description: Mapped[str] = mapped_column(String(255))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reversed_entry_id: Mapped[int | None] = mapped_column(ForeignKey("point_ledger.id"), nullable=True)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    user: Mapped[User] = relationship(foreign_keys=[user_id], back_populates="ledger_entries")


class CleanupSubmission(Base):
    """Before/after citizen or group clean-up proof tied to a report."""

    __tablename__ = "cleanup_submissions"

    id: Mapped[int] = mapped_column(primary_key=True)
    report_id: Mapped[int | None] = mapped_column(ForeignKey("reports.id"), nullable=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    before_image_path: Mapped[str] = mapped_column(String(255))
    after_image_path: Mapped[str] = mapped_column(String(255))
    after_image_sha256: Mapped[str] = mapped_column(String(64), default="", index=True)
    after_image_dhash: Mapped[str] = mapped_column(String(16), default="", index=True)
    difficulty: Mapped[CleanupDifficulty] = mapped_column(Enum(CleanupDifficulty), default=CleanupDifficulty.easy)
    points_awarded: Mapped[int] = mapped_column(Integer, default=50)
    waste_kg_estimate: Mapped[float] = mapped_column(Float, default=0.0)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    distance_meters: Mapped[float | None] = mapped_column(Float, nullable=True)
    geofence_ok: Mapped[bool] = mapped_column(Boolean, default=True)
    duplicate_photo: Mapped[bool] = mapped_column(Boolean, default=False)
    verification_status: Mapped[VerificationStatus] = mapped_column(
        Enum(VerificationStatus), default=VerificationStatus.pending, index=True
    )
    peer_approvals: Mapped[int] = mapped_column(Integer, default=0)
    peer_rejections: Mapped[int] = mapped_column(Integer, default=0)
    verified_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    notes: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    report: Mapped[Report | None] = relationship(back_populates="cleanups")
    user: Mapped[User] = relationship(foreign_keys=[user_id])
    votes: Mapped[list[CleanupPeerVote]] = relationship(back_populates="cleanup", cascade="all, delete-orphan")


class CleanupPeerVote(Base):
    """Independent citizen verification for clean-up proofs."""

    __tablename__ = "cleanup_peer_votes"
    __table_args__ = (UniqueConstraint("cleanup_id", "user_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    cleanup_id: Mapped[int] = mapped_column(ForeignKey("cleanup_submissions.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    approved: Mapped[bool] = mapped_column(Boolean, default=True)
    comment: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    cleanup: Mapped[CleanupSubmission] = relationship(back_populates="votes")
    voter: Mapped[User] = relationship()


class AdoptedSpot(Base):
    """Hyperlocal spot adopted by a citizen or group for weekly upkeep."""

    __tablename__ = "adopted_spots"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    address: Mapped[str] = mapped_column(String(255), default="")
    ward: Mapped[str] = mapped_column(String(80), default="Ward 9")
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    last_checkin_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    owner: Mapped[User] = relationship()
    checkins: Mapped[list[SpotCheckin]] = relationship(
        back_populates="spot", order_by="SpotCheckin.id.desc()", cascade="all, delete-orphan"
    )


class SpotCheckin(Base):
    """Weekly photo upkeep proof for an AdoptedSpot (+20 pts/week)."""

    __tablename__ = "spot_checkins"

    id: Mapped[int] = mapped_column(primary_key=True)
    spot_id: Mapped[int] = mapped_column(ForeignKey("adopted_spots.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    image_path: Mapped[str] = mapped_column(String(255))
    image_sha256: Mapped[str] = mapped_column(String(64), default="", index=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    distance_meters: Mapped[float | None] = mapped_column(Float, nullable=True)
    geofence_ok: Mapped[bool] = mapped_column(Boolean, default=True)
    points_awarded: Mapped[int] = mapped_column(Integer, default=20)
    note: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    spot: Mapped[AdoptedSpot] = relationship(back_populates="checkins")


class TeamQuest(Base):
    """Community clean-up quest tied to a ward/city and campaign hashtag."""

    __tablename__ = "team_quests"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(String(255), default="")
    ward: Mapped[str] = mapped_column(String(80), default="Ward 9")
    city: Mapped[str] = mapped_column(String(80), default="Raipur")
    hashtag: Mapped[str] = mapped_column(String(64), default="#CleanIndiaWeekend")
    target_members: Mapped[int] = mapped_column(Integer, default=25)
    reward_points: Mapped[int] = mapped_column(Integer, default=15)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    members: Mapped[list[QuestMember]] = relationship(back_populates="quest", cascade="all, delete-orphan")


class QuestMember(Base):
    __tablename__ = "quest_members"
    __table_args__ = (UniqueConstraint("quest_id", "user_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    quest_id: Mapped[int] = mapped_column(ForeignKey("team_quests.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    quest: Mapped[TeamQuest] = relationship(back_populates="members")
    user: Mapped[User] = relationship()


class AntiGamingFlag(Base):
    """Audit log of anti-gaming detections, duplicate attempts, and fraud strikes."""

    __tablename__ = "anti_gaming_flags"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    entity_type: Mapped[str] = mapped_column(String(32))
    entity_id: Mapped[int] = mapped_column(Integer, default=0)
    flag_type: Mapped[str] = mapped_column(String(40), index=True)
    severity: Mapped[str] = mapped_column(String(16), default="warn")
    details: Mapped[str] = mapped_column(String(255))
    resolved: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    user: Mapped[User] = relationship()


class CampaignHashtag(Base):
    """App-managed campaign hashtags for Impact Cards."""

    __tablename__ = "campaign_hashtags"

    id: Mapped[int] = mapped_column(primary_key=True)
    tag: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(120))
    category_key: Mapped[str | None] = mapped_column(String(32), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    priority: Mapped[int] = mapped_column(Integer, default=10)


class ImpactShare(Base):
    """Telemetry for shared Impact Cards across WhatsApp / Instagram / X."""

    __tablename__ = "impact_shares"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    report_id: Mapped[int | None] = mapped_column(ForeignKey("reports.id"), nullable=True)
    cleanup_id: Mapped[int | None] = mapped_column(ForeignKey("cleanup_submissions.id"), nullable=True)
    template: Mapped[str] = mapped_column(String(24), default="square_1_1")
    channel: Mapped[str] = mapped_column(String(24), default="whatsapp")
    hashtags: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
