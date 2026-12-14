export type Role = "citizen" | "officer" | "admin";
export type Status = "submitted" | "assigned" | "in_progress" | "resolved" | "rejected";
export type Priority = "low" | "medium" | "high" | "critical";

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

export interface ReportBrief {
  id: number;
  reference: string;
  title: string;
  status: Status;
  priority: Priority;
  image_url: string;
  category: Category;
  department: Department;
  address: string;
  escalation_level: number;
  escalation_title: string;
  due_at: string;
  is_overdue: boolean;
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
  ai_confidence: number;
  ai_model: string;
  user_overrode_ai: boolean;
  reporter_name: string;
  can_escalate: boolean;
  events: ReportEvent[];
  resolved_at: string | null;
}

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
