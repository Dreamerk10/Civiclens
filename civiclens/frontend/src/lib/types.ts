export type Role = "citizen" | "officer" | "admin";
export type Status = "submitted" | "assigned" | "in_progress" | "resolved" | "rejected";
export type Priority = "low" | "medium" | "high" | "critical";
export type UserSegment = "individual" | "school" | "company" | "rwa";
export type CleanupDifficulty = "easy" | "medium" | "hard" | "critical";
export type VerificationStatus = "pending" | "verified" | "rejected";
export type LedgerStatus = "posted" | "held" | "reversed";

export interface Department {
  id: number;
  code: string;
  name: string;
  description: string;
  email?: string;
  sla_hours: number;
}

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  department: Department | null;
  referral_code?: string | null;
  ward?: string;
  city?: string;
  state?: string;
  segment?: UserSegment;
  org_name?: string;
  points_balance?: number;
  lifetime_points?: number;
  tier_key?: string;
  tier_label?: string;
  fraud_strikes?: number;
  is_flagged?: boolean;
  public_anonymous?: boolean;
}

export interface Category {
  id: number;
  key: string;
  label: string;
  default_priority: Priority;
  department: Department;
}

export interface PredictionItem {
  key: string;
  label: string;
  confidence: number;
}

export interface ClassifyResult {
  top: PredictionItem;
  alternatives: PredictionItem[];
  department: Department;
  needs_triage: boolean;
  model_name: string;
  model_ready: boolean;
  message: string;
}

export interface ReportEvent {
  id: number;
  kind: "created" | "routed" | "status" | "escalated" | "note" | string;
  message: string;
  actor: string;
  created_at: string;
}

export interface CleanupItem {
  id: number;
  report_id: number | null;
  user_id: number;
  user_name: string;
  before_image_url: string;
  after_image_url: string;
  difficulty: CleanupDifficulty;
  points_awarded: number;
  waste_kg_estimate: number;
  distance_meters: number | null;
  geofence_ok: boolean;
  duplicate_photo: boolean;
  verification_status: VerificationStatus;
  peer_approvals: number;
  peer_rejections: number;
  my_vote: boolean | null;
  notes: string;
  created_at: string;
  verified_at: string | null;
}

export interface CleanupCreateResult {
  cleanup: CleanupItem;
  message: string;
}

export interface ReportBrief {
  id: number;
  reference: string;
  title: string;
  status: Status;
  priority: Priority;
  image_url: string;
  after_image_url?: string | null;
  category: Category;
  department: Department;
  address: string;
  ward?: string;
  city?: string;
  escalation_level: number;
  escalation_title: string;
  due_at: string;
  is_overdue: boolean;
  is_duplicate?: boolean;
  upvote_count: number;
  has_upvoted: boolean;
  solved_count: number;
  not_solved_count: number;
  my_review: boolean | null;
  needs_triage: boolean;
  created_at: string;
}

export interface ReportDetail extends ReportBrief {
  description: string;
  latitude: number | null;
  longitude: number | null;
  ai_label: string;
  ai_confidence: floatOrNumber;
  ai_model: string;
  user_overrode_ai: boolean;
  reporter_name: string;
  can_escalate: boolean;
  events: ReportEvent[];
  cleanups: CleanupItem[];
  points_awarded: number;
  reward_note: string;
  resolved_at: string | null;
}

type floatOrNumber = number;

export interface ReportList {
  items: ReportBrief[];
  total: number;
}

export interface Dashboard {
  scope: "mine" | "city" | "department";
  stats: {
    total: number;
    open: number;
    resolved: number;
    overdue: number;
    escalated: number;
    avg_resolution_hours: number | null;
  };
  by_category: { key: string; label: string; count: number }[];
  last_14_days: { date: string; reported: number; resolved: number }[];
  by_department: { code: string; name: string; open: number; overdue: number }[];
}

export interface Health {
  status: string;
  model_ready: boolean;
  labels: string[];
}

export interface EmailAuthorityResult {
  to_name: string;
  to_email: string;
  from_name: string;
  from_email: string;
  subject: string;
  body: string;
  mailto_url: string;
  sent_via_smtp: boolean;
  report: ReportDetail;
}

export interface TierInfo {
  key: string;
  label: string;
  min_points: number;
  max_points: number | null;
  perk: string;
  next_tier_label: string | null;
  next_tier_points: number | null;
  points_to_next: number;
  progress_pct: number;
}

export interface TierSummary {
  key: string;
  label: string;
  min_points: number;
  max_points: number | null;
  perk: string;
  unlocked: boolean;
}

export interface CivicBadge {
  key: string;
  title: string;
  description: string;
  unlocked: boolean;
}

export interface LedgerEntry {
  id: number;
  delta: number;
  action_type: string;
  status: LedgerStatus;
  source_type: string;
  source_id: number | null;
  description: string;
  expires_at: string | null;
  created_at: string;
}

export interface WalletSummary {
  points_balance: number;
  lifetime_points: number;
  held_points: number;
  points_expiring: number;
  next_expiry_at: string | null;
  weekly_streak: number;
  tier: TierInfo;
  tiers: TierSummary[];
  badges: CivicBadge[];
  referral_code: string;
  referrals_count: number;
  fraud_strikes: number;
  is_flagged: boolean;
  public_anonymous: boolean;
  ward: string;
  city: string;
  state: string;
  segment: UserSegment;
  org_name: string;
  recent_ledger: LedgerEntry[];
}

export interface LeaderboardRow {
  rank: number;
  user_id: number;
  display_name: string;
  segment: UserSegment;
  ward: string;
  city: string;
  tier_label: string;
  points: number;
  lifetime_points: number;
  is_me: boolean;
  is_anonymous: boolean;
}

export interface Leaderboard {
  level: "ward" | "city" | "state" | "national" | string;
  location: string;
  segment: string;
  cadence: "weekly" | "monthly" | string;
  window_start: string;
  items: LeaderboardRow[];
  my_rank: number | null;
  my_points: number;
}

export interface AdoptedSpot {
  id: number;
  name: string;
  address: string;
  ward: string;
  latitude: number | null;
  longitude: number | null;
  last_checkin_at: string | null;
  can_earn_this_week: boolean;
  checkin_count: number;
  created_at: string;
}

export interface SpotCheckinResult {
  checkin: {
    id: number;
    spot_id: number;
    image_url: string;
    distance_meters: number | null;
    geofence_ok: boolean;
    points_awarded: number;
    note: string;
    created_at: string;
  };
  message: string;
}

export interface TeamQuest {
  id: number;
  slug: string;
  title: string;
  description: string;
  ward: string;
  city: string;
  hashtag: string;
  target_members: number;
  member_count: number;
  reward_points: number;
  joined: boolean;
  ends_at: string;
  is_active: boolean;
}

export interface QuestJoinResult {
  quest: TeamQuest;
  points_awarded: number;
  message: string;
}

export interface AntiGamingFlag {
  id: number;
  user_id: number;
  user_name: string;
  user_strikes: number;
  user_flagged: boolean;
  entity_type: string;
  entity_id: number;
  flag_type: string;
  severity: string;
  details: string;
  resolved: boolean;
  created_at: string;
}

export interface ImpactCardData {
  kind: "cleanup" | "report" | "milestone" | string;
  report_id: number | null;
  cleanup_id: number | null;
  reference: string;
  headline: string;
  subline: string;
  before_image_url: string | null;
  after_image_url: string | null;
  points_earned: number;
  tier_label: string;
  author_name: string;
  team_name: string;
  ward: string;
  city: string;
  city_rank: number | null;
  ward_rank: number | null;
  citizens_joined_this_week: number;
  waste_kg: number;
  suggested_hashtags: string[];
}

export interface CampaignHashtag {
  id: number;
  tag: string;
  title: string;
  category_key: string | null;
  priority: number;
}
