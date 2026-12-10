import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import {
  Construction,
  Droplets,
  HelpCircle,
  Lightbulb,
  SprayCan,
  Trash2,
  TreePine,
  type LucideIcon,
} from "lucide-react";
import type { Priority, Status } from "./types";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  pothole: Construction,
  garbage: Trash2,
  water_leak: Droplets,
  streetlight: Lightbulb,
  fallen_tree: TreePine,
  graffiti: SprayCan,
  other: HelpCircle,
};
export const categoryIcon = (key: string): LucideIcon => CATEGORY_ICONS[key] ?? HelpCircle;

export type Tone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";

export const STATUS_META: Record<Status, { label: string; tone: Tone }> = {
  submitted: { label: "Submitted", tone: "info" },
  assigned: { label: "Assigned", tone: "primary" },
  in_progress: { label: "In progress", tone: "warning" },
  resolved: { label: "Resolved", tone: "success" },
  rejected: { label: "Rejected", tone: "neutral" },
};

export const PRIORITY_META: Record<Priority, { label: string; tone: Tone }> = {
  low: { label: "Low", tone: "neutral" },
  medium: { label: "Medium", tone: "info" },
  high: { label: "High", tone: "warning" },
  critical: { label: "Critical", tone: "danger" },
};

export const LADDER = ["Ward Officer", "Department Head", "Zonal Commissioner", "Municipal Commissioner"];

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function timeAgo(iso: string): string {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return "just now";
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** "due in 5h" / "overdue by 2d" */
export function dueLabel(iso: string, closed = false): string {
  if (closed) return "Closed";
  const diffH = (new Date(iso).getTime() - Date.now()) / 3.6e6;
  const abs = Math.abs(diffH);
  const text = abs < 1 ? `${Math.max(1, Math.round(abs * 60))}m` : abs < 48 ? `${Math.round(abs)}h` : `${Math.round(abs / 24)}d`;
  return diffH >= 0 ? `Due in ${text}` : `Overdue by ${text}`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export const isStaff = (role?: string) => role === "officer" || role === "admin";
