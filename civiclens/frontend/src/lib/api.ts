import type {
  Category,
  ClassifyResult,
  Dashboard,
  Department,
  EmailAuthorityResult,
  Health,
  ReportDetail,
  ReportList,
  Status,
  User,
} from "./types";

const TOKEN_KEY = "civiclens.token";
const SERVER_KEY = "civiclens.server";
const CACHE_PREFIX = "civiclens.cache.";

/** Offline copies of reports, saved in localStorage. Deleted on login/logout. */
function cacheGet<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function cacheSet(key: string, value: unknown) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable */
  }
}

function cacheClear() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(CACHE_PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* storage unavailable */
  }
}

/** Server URL priority: user-set (Profile -> Server) -> build-time VITE_API_URL -> same origin (dev proxy). */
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
  set: (t: string) => {
    cacheClear();
    localStorage.setItem(TOKEN_KEY, t);
  },
  clear: () => {
    cacheClear();
    localStorage.removeItem(TOKEN_KEY);
  },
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

/** GET with offline fallback: save the answer; if there is no connection, use the saved one. */
async function requestCached<T>(path: string, save = true): Promise<T> {
  try {
    const data = await request<T>(path);
    if (save) cacheSet(path, data);
    return data;
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) {
      const saved = cacheGet<T>(path);
      if (saved) return saved;
    }
    throw e;
  }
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

export const api = {
  login: (email: string, password: string) =>
    request<{ access_token: string; user: User }>("/api/auth/login", { method: "POST", body: json({ email, password }) }),
  register: (name: string, email: string, password: string) =>
    request<{ access_token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: json({ name, email, password }),
    }),
  me: () => request<User>("/api/auth/me"),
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
    // Only the first page without a search word is saved for offline use.
    return requestCached<ReportList>(`/api/reports?${p.toString()}`, !query.offset && !query.q);
  },
  report: (id: number) => requestCached<ReportDetail>(`/api/reports/${id}`),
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
};
