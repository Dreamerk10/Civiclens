import type {
  AdoptedSpot,
  AntiGamingFlag,
  CampaignHashtag,
  Category,
  ClassifyResult,
  CleanupCreateResult,
  CleanupDifficulty,
  CleanupItem,
  Dashboard,
  Department,
  EmailAuthorityResult,
  Health,
  ImpactCardData,
  Leaderboard,
  LedgerEntry,
  QuestJoinResult,
  ReportDetail,
  ReportList,
  SpotCheckinResult,
  Status,
  TeamQuest,
  User,
  UserSegment,
  WalletSummary,
} from "./types";

const TOKEN_KEY = "civiclens.token";
const SERVER_KEY = "civiclens.server";

/** Server URL priority: user-set (Profile → Server) → build-time VITE_API_URL → same origin (dev proxy). */
export function getServerUrl(): string {
  try {
    const saved = localStorage.getItem(SERVER_KEY);
    if (saved) return saved.replace(/\/+$/, "");
  } catch {
    /* storage unavailable */
  }
  return ((import.meta.env.VITE_API_URL as string | undefined) ?? "").replace(/\/+$/, "");
}

export function setServerUrl(url: string) {
  const clean = url.trim().replace(/\/+$/, "");
  if (clean) localStorage.setItem(SERVER_KEY, clean);
  else localStorage.removeItem(SERVER_KEY);
}

export const token = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const imageUrl = (path: string) => (path.startsWith("http") ? path : `${getServerUrl()}${path}`);

function describeDetail(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg).replace(/^Value error, /, "");
  return "Something went wrong";
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const t = token.get();
  if (t) headers.set("Authorization", `Bearer ${t}`);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");

  let res: Response;
  try {
    res = await fetch(`${getServerUrl()}${path}`, { ...init, headers });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection or the server address in Profile.", 0);
  }
  if (res.status === 401 && t) {
    token.clear();
    window.dispatchEvent(new Event("civiclens:unauthorized"));
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = describeDetail((await res.json()).detail);
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(msg, res.status);
  }
  return (await res.json()) as T;
}

const json = (body: unknown) => JSON.stringify(body);

export interface ReportQuery {
  scope?: "mine" | "all" | "department";
  status?: Status | "";
  category?: string;
  q?: string;
  overdue?: boolean;
  open?: boolean;
  needs_triage?: boolean;
  limit?: number;
  offset?: number;
}

export interface NewReport {
  image: File;
  category_key?: string;
  description?: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  referral_code?: string;
  ward?: string;
  city?: string;
  state?: string;
  segment?: UserSegment;
  org_name?: string;
}

export interface ProfileUpdatePayload {
  ward?: string;
  city?: string;
  state?: string;
  segment?: UserSegment;
  org_name?: string;
  public_anonymous?: boolean;
}

export interface CleanupSubmissionInput {
  after_image: File;
  difficulty: CleanupDifficulty;
  waste_kg_estimate?: number;
  latitude?: number | null;
  longitude?: number | null;
  notes?: string;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ access_token: string; user: User }>("/api/auth/login", { method: "POST", body: json({ email, password }) }),
  register: (payload: RegisterPayload | string, email?: string, password?: string) => {
    const body = typeof payload === "string" ? { name: payload, email, password } : payload;
    return request<{ access_token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: json(body),
    });
  },
  me: () => request<User>("/api/auth/me"),
  updateMe: (payload: ProfileUpdatePayload) =>
    request<User>("/api/auth/me", { method: "PATCH", body: json(payload) }),
  health: () => request<Health>("/api/health"),
  departments: () => request<Department[]>("/api/auth/departments"),
  categories: () => request<Category[]>("/api/categories"),

  dashboard: (scope: "mine" | "city" | "department") => request<Dashboard>(`/api/dashboard?scope=${scope}`),

  classify: (image: File) => {
    const fd = new FormData();
    fd.append("image", image);
    return request<ClassifyResult>("/api/classify", { method: "POST", body: fd });
  },
  createReport: (r: NewReport) => {
    const fd = new FormData();
    fd.append("image", r.image);
    if (r.category_key) fd.append("category_key", r.category_key);
    if (r.description) fd.append("description", r.description);
    if (r.address) fd.append("address", r.address);
    if (r.latitude != null) fd.append("latitude", String(r.latitude));
    if (r.longitude != null) fd.append("longitude", String(r.longitude));
    return request<ReportDetail>("/api/reports", { method: "POST", body: fd });
  },
  reports: (query: ReportQuery = {}) => {
    const p = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== "" && v !== false) p.set(k, String(v));
    });
    return request<ReportList>(`/api/reports?${p.toString()}`);
  },
  report: (id: number) => request<ReportDetail>(`/api/reports/${id}`),
  upvote: (id: number) => request<ReportDetail>(`/api/reports/${id}/upvote`, { method: "POST" }),
  reviewReport: (id: number, is_solved: boolean, comment = "") =>
    request<ReportDetail>(`/api/reports/${id}/review`, { method: "POST", body: json({ is_solved, comment }) }),
  escalate: (id: number) => request<ReportDetail>(`/api/reports/${id}/escalate`, { method: "POST" }),
  setStatus: (id: number, status: Status, note = "") =>
    request<ReportDetail>(`/api/reports/${id}/status`, { method: "PATCH", body: json({ status, note }) }),
  reassign: (id: number, category_key: string) =>
    request<ReportDetail>(`/api/reports/${id}/reassign`, { method: "PATCH", body: json({ category_key }) }),
  emailAuthority: (id: number, note = "") =>
    request<EmailAuthorityResult>(`/api/reports/${id}/notify`, { method: "POST", body: json({ note }) }),

  submitCleanup: (reportId: number, payload: CleanupSubmissionInput) => {
    const fd = new FormData();
    fd.append("after_image", payload.after_image);
    fd.append("difficulty", payload.difficulty);
    if (payload.waste_kg_estimate != null) fd.append("waste_kg_estimate", String(payload.waste_kg_estimate));
    if (payload.latitude != null) fd.append("latitude", String(payload.latitude));
    if (payload.longitude != null) fd.append("longitude", String(payload.longitude));
    if (payload.notes) fd.append("notes", payload.notes);
    return request<CleanupCreateResult>(`/api/reports/${reportId}/cleanups`, { method: "POST", body: fd });
  },

  wallet: () => request<WalletSummary>("/api/rewards/wallet"),
  leaderboard: (params: { level?: string; segment?: string; cadence?: string; location?: string } = {}) => {
    const p = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) p.set(k, v);
    });
    return request<Leaderboard>(`/api/rewards/leaderboard?${p.toString()}`);
  },
  pendingCleanups: () => request<CleanupItem[]>("/api/rewards/cleanups/pending"),
  peerVerifyCleanup: (cleanupId: number, approved: boolean, comment = "") =>
    request<CleanupItem>(`/api/rewards/cleanups/${cleanupId}/verify`, { method: "POST", body: json({ approved, comment }) }),
  officialVerifyCleanup: (cleanupId: number, approved: boolean, comment = "") =>
    request<CleanupItem>(`/api/rewards/cleanups/${cleanupId}/official-verify`, { method: "POST", body: json({ approved, comment }) }),

  spots: () => request<AdoptedSpot[]>("/api/rewards/spots"),
  adoptSpot: (payload: { name: string; address?: string; ward?: string; latitude?: number | null; longitude?: number | null }) =>
    request<AdoptedSpot>("/api/rewards/spots", { method: "POST", body: json(payload) }),
  spotCheckin: (spotId: number, payload: { image: File; latitude?: number | null; longitude?: number | null; note?: string }) => {
    const fd = new FormData();
    fd.append("image", payload.image);
    if (payload.latitude != null) fd.append("latitude", String(payload.latitude));
    if (payload.longitude != null) fd.append("longitude", String(payload.longitude));
    if (payload.note) fd.append("note", payload.note);
    return request<SpotCheckinResult>(`/api/rewards/spots/${spotId}/checkin`, { method: "POST", body: fd });
  },

  quests: () => request<TeamQuest[]>("/api/rewards/quests"),
  joinQuest: (questId: number) => request<QuestJoinResult>(`/api/rewards/quests/${questId}/join`, { method: "POST" }),

  antiGamingFlags: () => request<AntiGamingFlag[]>("/api/rewards/anti-gaming/flags"),
  reverseLedger: (entryId: number, reason: string, apply_strike = true) =>
    request<LedgerEntry>(`/api/rewards/ledger/${entryId}/reverse`, { method: "POST", body: json({ reason, apply_strike }) }),
  unflagUser: (userId: number) => request<{ status: string; user_id: number; is_flagged: boolean }>(`/api/rewards/users/${userId}/unflag`, { method: "POST" }),

  impactCardData: (params: { report_id?: number; cleanup_id?: number } = {}) => {
    const p = new URLSearchParams();
    if (params.report_id != null) p.set("report_id", String(params.report_id));
    if (params.cleanup_id != null) p.set("cleanup_id", String(params.cleanup_id));
    const qs = p.toString();
    return request<ImpactCardData>(`/api/impact/card-data${qs ? `?${qs}` : ""}`);
  },
  hashtags: () => request<CampaignHashtag[]>("/api/impact/hashtags"),
  logImpactShare: (payload: { report_id?: number | null; cleanup_id?: number | null; template: string; channel: string; hashtags: string[] }) =>
    request<{ id: number }>("/api/impact/shares", { method: "POST", body: json(payload) }),
};
