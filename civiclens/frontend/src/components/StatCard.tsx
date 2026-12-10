import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { CountUp } from "./CountUp";
import { cn, type Tone } from "@/lib/utils";

const TILE: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  primary: "bg-gradient-to-br from-teal-400 to-teal-600 text-white shadow-lg shadow-teal-500/30",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
};

const DOT: Record<Tone, string> = {
  neutral: "bg-muted-foreground/50",
  primary: "bg-signal",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
};

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "primary",
  index = 0,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: Tone;
  index?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="surface relative overflow-hidden rounded-3xl p-4"
    >
      <div className="flex items-center justify-between">
        <span className="eyebrow">{label}</span>
        <span className={cn("relative grid size-9 place-items-center rounded-xl", TILE[tone])}>
          {tone === "danger" && <span className="absolute inset-0 animate-ping rounded-xl bg-danger/30" />}
          <Icon className="relative size-[18px]" strokeWidth={2.2} />
        </span>
      </div>
      <p className="mt-4 font-display text-[42px] font-extrabold leading-none tracking-tight tabular">
        <CountUp value={value} />
      </p>
      {hint && <p className="mt-2.5 text-xs text-muted-foreground">{hint}</p>}
      <span className={cn("pointer-events-none absolute -bottom-10 -right-10 size-28 rounded-full blur-2xl", DOT[tone], "opacity-20")} aria-hidden />
    </motion.div>
  );
}
