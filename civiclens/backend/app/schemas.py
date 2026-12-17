from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from .models import (
    CleanupDifficulty,
    LedgerStatus,
    Priority,
    Role,
    Status,
    UserSegment,
    VerificationStatus,
)


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- auth ----------
class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    referral_code: str | None = Field(default=None, max_length=16)
    ward: str = Field(default="Ward 9", max_length=80)
    city: str = Field(default="Raipur", max_length=80)
    state: str = Field(default="Chhattisgarh", max_length=80)
    segment: UserSegment = UserSegment.individual
    org_name: str = Field(default="", max_length=120)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class ProfileUpdateIn(BaseModel):
    ward: str | None = Field(default=None, max_length=80)
    city: str | None = Field(default=None, max_length=80)
    state: str | None = Field(default=None, max_length=80)
    segment: UserSegment | None = None
    org_name: str | None = Field(default=None, max_length=120)
    public_anonymous: bool | None = None


class DepartmentOut(ORM):
    id: int
    code: str
    name: str
    description: str
    email: str = ""
    sla_hours: int


class UserOut(ORM):
    id: int
    name: str
    email: EmailStr
    role: Role
    department: DepartmentOut | None = None
    referral_code: str | None = None
    ward: str = "Ward 9"
    city: str = "Raipur"
    state: str = "Chhattisgarh"
    segment: UserSegment = UserSegment.individual
    org_name: str = ""
    points_balance: int = 0
    lifetime_points: int = 0
    tier_key: str = "volunteer"
    tier_label: str = "Volunteer"
    fraud_strikes: int = 0
    is_flagged: bool = False
    public_anonymous: bool = False


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# ---------- categories / classification ----------
class CategoryOut(ORM):
    id: int
    key: str
    label: str
    default_priority: Priority
    department: DepartmentOut


class PredictionItem(BaseModel):
    key: str
    label: str
    confidence: float


class ClassifyOut(BaseModel):
    top: PredictionItem
    alternatives: list[PredictionItem]
    department: DepartmentOut
    needs_triage: bool
    model_name: str
    model_ready: bool
    message: str


# ---------- clean-ups & verification ----------
class CleanupOut(ORM):
    id: int
    report_id: int | None
    user_id: int
    user_name: str
    before_image_url: str
    after_image_url: str
    difficulty: CleanupDifficulty
    points_awarded: int
    waste_kg_estimate: float
    distance_meters: float | None
    geofence_ok: bool
    duplicate_photo: bool
    verification_status: VerificationStatus
    peer_approvals: int
    peer_rejections: int
    my_vote: bool | None = None
    notes: str
    created_at: datetime
    verified_at: datetime | None


class CleanupCreateResult(BaseModel):
    cleanup: CleanupOut
    message: str


class CleanupVoteIn(BaseModel):
    approved: bool
    comment: str = Field(default="", max_length=255)


# ---------- reports ----------
class EventOut(ORM):
    id: int
    kind: str
    message: str
    actor: str
    created_at: datetime


class ReportBrief(ORM):
    id: int
    reference: str
    title: str
    status: Status
    priority: Priority
    image_url: str
    after_image_url: str | None = None
    category: CategoryOut
    department: DepartmentOut
    address: str
    ward: str = "Ward 9"
    city: str = "Raipur"
    escalation_level: int
    escalation_title: str
    due_at: datetime
    is_overdue: bool
    is_duplicate: bool = False
    upvote_count: int
    has_upvoted: bool
    solved_count: int = 0
    not_solved_count: int = 0
    my_review: bool | None = None
    needs_triage: bool
    created_at: datetime


class ReportDetail(ReportBrief):
    description: str
    latitude: float | None
    longitude: float | None
    ai_label: str
    ai_confidence: float
    ai_model: str
    user_overrode_ai: bool
    reporter_name: str
    can_escalate: bool
    events: list[EventOut]
    cleanups: list[CleanupOut] = []
    points_awarded: int = 0
    reward_note: str = ""
    resolved_at: datetime | None


class ReportList(BaseModel):
    items: list[ReportBrief]
    total: int


class StatusUpdateIn(BaseModel):
    status: Status
    note: str = Field(default="", max_length=200)


class ReassignIn(BaseModel):
    category_key: str


class EmailAuthorityIn(BaseModel):
    note: str = Field(default="", max_length=400)


class ResolutionReviewIn(BaseModel):
    is_solved: bool
    comment: str = Field(default="", max_length=255)


class EmailAuthorityOut(BaseModel):
    to_name: str
    to_email: str
    from_name: str
    from_email: str
    subject: str
    body: str
    mailto_url: str
    sent_via_smtp: bool
    report: ReportDetail


# ---------- dashboard ----------
class StatBlock(BaseModel):
    total: int
    open: int
    resolved: int
    overdue: int
    escalated: int
    avg_resolution_hours: float | None


class CategoryCount(BaseModel):
    key: str
    label: str
    count: int


class DayCount(BaseModel):
    date: str
    reported: int
    resolved: int


class DepartmentLoad(BaseModel):
    code: str
    name: str
    open: int
    overdue: int


class DashboardOut(BaseModel):
    scope: str  # "mine" | "city" | "department"
    stats: StatBlock
    by_category: list[CategoryCount]
    last_14_days: list[DayCount]
    by_department: list[DepartmentLoad]


# ---------- Module 3: Wallet, Tiers, Leaderboards, Spots, Quests, Anti-Gaming ----------
class TierInfo(BaseModel):
    key: str
    label: str
    min_points: int
    max_points: int | None
    perk: str
    next_tier_label: str | None = None
    next_tier_points: int | None = None
    points_to_next: int = 0
    progress_pct: int = 0


class TierSummary(BaseModel):
    key: str
    label: str
    min_points: int
    max_points: int | None
    perk: str
    unlocked: bool


class CivicBadgeOut(BaseModel):
    key: str
    title: str
    description: str
    unlocked: bool


class LedgerEntryOut(ORM):
    id: int
    delta: int
    action_type: str
    status: LedgerStatus
    source_type: str
    source_id: int | None
    description: str
    expires_at: datetime | None
    created_at: datetime


class WalletOut(BaseModel):
    points_balance: int
    lifetime_points: int
    held_points: int
    points_expiring: int
    next_expiry_at: datetime | None
    weekly_streak: int
    tier: TierInfo
    tiers: list[TierSummary]
    badges: list[CivicBadgeOut]
    referral_code: str
    referrals_count: int
    fraud_strikes: int
    is_flagged: bool
    public_anonymous: bool
    ward: str
    city: str
    state: str
    segment: UserSegment
    org_name: str
    recent_ledger: list[LedgerEntryOut]


class LeaderboardRow(BaseModel):
    rank: int
    user_id: int
    display_name: str
    segment: UserSegment
    ward: str
    city: str
    tier_label: str
    points: int
    lifetime_points: int
    is_me: bool
    is_anonymous: bool


class LeaderboardOut(BaseModel):
    level: str
    location: str
    segment: str
    cadence: str
    window_start: datetime
    items: list[LeaderboardRow]
    my_rank: int | None
    my_points: int


class AdoptSpotIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    address: str = Field(default="", max_length=255)
    ward: str = Field(default="", max_length=80)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class SpotCheckinOut(ORM):
    id: int
    spot_id: int
    image_url: str
    distance_meters: float | None
    geofence_ok: bool
    points_awarded: int
    note: str
    created_at: datetime


class SpotCheckinResult(BaseModel):
    checkin: SpotCheckinOut
    message: str


class AdoptedSpotOut(ORM):
    id: int
    name: str
    address: str
    ward: str
    latitude: float | None
    longitude: float | None
    last_checkin_at: datetime | None
    can_earn_this_week: bool
    checkin_count: int
    created_at: datetime


class TeamQuestOut(BaseModel):
    id: int
    slug: str
    title: str
    description: str
    ward: str
    city: str
    hashtag: str
    target_members: int
    member_count: int
    reward_points: int
    joined: bool
    ends_at: datetime
    is_active: bool


class QuestJoinOut(BaseModel):
    quest: TeamQuestOut
    points_awarded: int
    message: str


class ReverseLedgerIn(BaseModel):
    reason: str = Field(min_length=3, max_length=200)
    apply_strike: bool = True


class AntiGamingFlagOut(ORM):
    id: int
    user_id: int
    user_name: str
    user_strikes: int
    user_flagged: bool
    entity_type: str
    entity_id: int
    flag_type: str
    severity: str
    details: str
    resolved: bool
    created_at: datetime


# ---------- Module 4: Impact Cards & Hashtags ----------
class CampaignHashtagOut(ORM):
    id: int
    tag: str
    title: str
    category_key: str | None
    priority: int


class ImpactCardDataOut(BaseModel):
    kind: str
    report_id: int | None
    cleanup_id: int | None
    reference: str
    headline: str
    subline: str
    before_image_url: str | None
    after_image_url: str | None
    points_earned: int
    tier_label: str
    author_name: str
    team_name: str
    ward: str
    city: str
    city_rank: int | None
    ward_rank: int | None
    citizens_joined_this_week: int
    waste_kg: float
    suggested_hashtags: list[str]


class ImpactShareIn(BaseModel):
    report_id: int | None = None
    cleanup_id: int | None = None
    template: str = Field(default="square_1_1", pattern="^(square_1_1|story_9_16)$")
    channel: str = Field(default="whatsapp", pattern="^(download|whatsapp|instagram|x|native)$")
    hashtags: list[str] = Field(default_factory=list)


class ImpactShareOut(ORM):
    id: int
    template: str
    channel: str
    hashtags: str
    created_at: datetime
