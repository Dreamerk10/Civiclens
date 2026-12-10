import { AlertCircle, ArrowUpRight, CheckCircle2, CircleDashed, CircleDot, Hammer, XCircle } from "lucide-react";
import { Badge } from "./ui/badge";
import { PRIORITY_META, STATUS_META } from "@/lib/utils";
import type { Priority, Status } from "@/lib/types";

const ICONS = {
  submitted: CircleDashed,
  assigned: CircleDot,
  in_progress: Hammer,
  resolved: CheckCircle2,
  rejected: XCircle,
} as const;

export function StatusBadge({ status }: { status: Status }) {
  const meta = STATUS_META[status];
  const Icon = ICONS[status];
  return (
    <Badge tone={meta.tone}>
      <Icon /> {meta.label}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const meta = PRIORITY_META[priority];
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function OverdueBadge() {
  return (
    <Badge tone="danger">
      <AlertCircle /> Overdue
    </Badge>
  );
}

export function EscalatedBadge({ title }: { title: string }) {
  return (
    <Badge tone="warning">
      <ArrowUpRight /> {title}
    </Badge>
  );
}
