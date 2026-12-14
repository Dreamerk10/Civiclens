from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from .models import Priority, Role, Status


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- auth ----------
class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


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
    category: CategoryOut
    department: DepartmentOut
    address: str
    escalation_level: int
    escalation_title: str
    due_at: datetime
    is_overdue: bool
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
