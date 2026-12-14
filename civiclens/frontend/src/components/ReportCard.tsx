import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { CheckCircle2, ChevronRight, MapPin, ThumbsUp } from "lucide-react";
import { EscalatedBadge, OverdueBadge, StatusBadge } from "./badges";
import { categoryIcon, categoryTint, cn, dueLabel, timeAgo } from "@/lib/utils";
import { imageUrl } from "@/lib/api";
import type { ReportBrief } from "@/lib/types";

/** How much of the SLA window has been used, 0..1 */
function slaUsed(createdAt: string, dueAt: string): number {
  const start = new Date(createdAt).getTime();
  const end = new Date(dueAt).getTime();
  if (!(end > start)) return 1;
  return Math.min(1, Math.max(0, (Date.now() - start) / (end - start)));
}

export function ReportCard({ report, index = 0 }: { report: ReportBrief; index?: number }) {
  const Icon = categoryIcon(report.category.key);
  const closed = report.status === "resolved" || report.status === "rejected";
  const used = slaUsed(report.created_at, report.due_at);
  const barTone = report.is_overdue || used >= 1 ? "bg-danger" : used > 0.7 ? "bg-warning" : "bg-gradient-to-r from-teal-400 to-teal-600";
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 8) * 0.05, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>
      <Link
        to={`/reports/${report.id}`}
        className="surface group relative flex gap-3.5 overflow-hidden rounded-3xl p-3 pr-4 transition-transform hover:-translate-y-0.5 active:scale-[0.985]"
      >
        <div className="relative size-[96px] shrink-0 overflow-hidden rounded-2xl bg-muted">
          <img src={imageUrl(report.image_url)} alt="" loading="lazy" className="size-full object-cover transition-transform duration-500 group-hover:scale-110" />
          <span className={cn("absolute left-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-white/90 shadow-sm backdrop-blur", categoryTint(report.category.key).split(" ").filter((c) => c.startsWith("text-") || c.startsWith("dark:text-")).join(" "))}>
            <Icon className="size-3.5" strokeWidth={2.3} />
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col py-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow truncate !text-[10.5px]">{report.reference}</span>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{timeAgo(report.created_at)}</span>
          </div>
          <h3 className="mt-1 truncate font-display text-[17px] font-bold leading-snug">{report.title}</h3>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[13px] text-muted-foreground">
            <MapPin className="size-3 shrink-0" />
            <span className="truncate">{report.address || report.department.name}</span>
          </p>

          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2.5">
            <StatusBadge status={report.status} />
            {report.is_overdue && <OverdueBadge />}
            {!report.is_overdue && report.escalation_level > 0 && !closed && <EscalatedBadge title={`L${report.escalation_level}`} />}
            {report.solved_count > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 font-mono text-[10.5px] font-semibold text-success">
                <CheckCircle2 className="size-3" /> {report.solved_count} solved
              </span>
            )}
            <span className="ml-auto flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
              <ThumbsUp className={cn("size-3", report.has_upvoted && "fill-signal text-signal")} />
              {report.upvote_count}
            </span>
          </div>

          {!closed && (
            <div className="mt-2.5 flex items-center gap-2">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                <motion.div className={cn("h-full rounded-full", barTone)} initial={{ width: 0 }} animate={{ width: `${Math.max(used, 0.04) * 100}%` }} transition={{ duration: 0.8, delay: 0.15 }} />
              </div>
              <span className={cn("font-mono text-[10.5px] uppercase tracking-wide", report.is_overdue ? "text-danger" : "text-muted-foreground")}>{dueLabel(report.due_at)}</span>
            </div>
          )}
        </div>
        <ChevronRight className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/0 transition-all group-hover:right-2.5 group-hover:text-muted-foreground" />
      </Link>
    </motion.div>
  );
}
