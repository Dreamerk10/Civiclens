import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Clock, MapPin, ThumbsUp } from "lucide-react";
import { EscalatedBadge, OverdueBadge, StatusBadge } from "./badges";
import { categoryIcon, cn, dueLabel, timeAgo } from "@/lib/utils";
import { imageUrl } from "@/lib/api";
import type { ReportBrief } from "@/lib/types";

export function ReportCard({ report, index = 0 }: { report: ReportBrief; index?: number }) {
  const Icon = categoryIcon(report.category.key);
  const closed = report.status === "resolved" || report.status === "rejected";
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 8) * 0.04, duration: 0.3 }}>
      <Link
        to={`/reports/${report.id}`}
        className="group flex gap-3.5 rounded-2xl border bg-card p-3 transition-colors hover:border-primary/40 active:bg-muted/50"
      >
        <div className="relative size-[88px] shrink-0 overflow-hidden rounded-xl bg-muted">
          <img src={imageUrl(report.image_url)} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
          <span className="absolute bottom-1.5 left-1.5 grid size-6 place-items-center rounded-lg bg-black/55 text-white backdrop-blur">
            <Icon className="size-3.5" />
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col py-0.5">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate font-display text-[15px] font-semibold leading-snug">{report.title}</h3>
            <span className="shrink-0 pt-0.5 text-xs text-muted-foreground">{timeAgo(report.created_at)}</span>
          </div>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[13px] text-muted-foreground">
            <MapPin className="size-3 shrink-0" />
            <span className="truncate">{report.address || report.department.name}</span>
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
            <StatusBadge status={report.status} />
            {report.is_overdue && <OverdueBadge />}
            {!report.is_overdue && report.escalation_level > 0 && !closed && <EscalatedBadge title={`L${report.escalation_level}`} />}
            <span className={cn("ml-auto flex items-center gap-3 text-xs text-muted-foreground")}>
              {!closed && (
                <span className="hidden items-center gap-1 min-[380px]:flex">
                  <Clock className="size-3" />
                  {dueLabel(report.due_at)}
                </span>
              )}
              <span className="flex items-center gap-1">
                <ThumbsUp className={cn("size-3", report.has_upvoted && "fill-primary text-primary")} />
                {report.upvote_count}
              </span>
            </span>
          </div>
        </div>
      </Link>
    </motion.div>
  );
}
