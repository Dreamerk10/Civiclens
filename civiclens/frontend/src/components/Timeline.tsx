import { ArrowUpRight, Bot, CheckCircle2, MessageSquare, Send } from "lucide-react";
import { cn, formatDateTime } from "@/lib/utils";
import type { ReportEvent } from "@/lib/types";

const META: Record<string, { icon: typeof Send; tone: string }> = {
  created: { icon: Send, tone: "bg-info-soft text-info" },
  routed: { icon: Bot, tone: "bg-primary-soft text-primary" },
  status: { icon: CheckCircle2, tone: "bg-success-soft text-success" },
  escalated: { icon: ArrowUpRight, tone: "bg-warning-soft text-warning" },
  note: { icon: MessageSquare, tone: "bg-muted text-muted-foreground" },
};

export function Timeline({ events }: { events: ReportEvent[] }) {
  const items = [...events].reverse();
  return (
    <ol className="space-y-4">
      {items.map((e, i) => {
        const m = META[e.kind] ?? META.note;
        const Icon = m.icon;
        return (
          <li key={e.id} className="relative flex gap-3">
            {i < items.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-0.5rem)] w-px bg-border" />}
            <span className={cn("relative grid size-8 shrink-0 place-items-center rounded-full", m.tone)}>
              <Icon className="size-3.5" />
            </span>
            <div className="min-w-0 pb-1">
              <p className="text-sm leading-snug">{e.message}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {e.actor} · {formatDateTime(e.created_at)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
