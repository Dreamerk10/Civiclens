import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { cn, LADDER } from "@/lib/utils";

/** Four-rung municipal ladder; lit up to the current escalation level. */
export function EscalationLadder({ level, closed }: { level: number; closed: boolean }) {
  return (
    <ol className="relative">
      {LADDER.map((name, i) => {
        const reached = i <= level;
        const current = i === level && !closed;
        return (
          <li key={name} className="relative flex gap-4 pb-6 last:pb-0">
            {i < LADDER.length - 1 && (
              <span className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-[2px] overflow-hidden rounded-full bg-border">
                <motion.span
                  className="block w-full bg-primary"
                  initial={{ height: 0 }}
                  animate={{ height: i < level ? "100%" : 0 }}
                  transition={{ duration: 0.6, delay: i * 0.15 }}
                />
              </span>
            )}
            <span className="relative z-10 grid size-8 shrink-0 place-items-center">
              {current && <span className="absolute inset-0 animate-ping rounded-full bg-signal/40" />}
              <motion.span
                initial={{ scale: 0.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: i * 0.08, type: "spring", stiffness: 400, damping: 20 }}
                className={cn(
                  "relative grid size-8 place-items-center rounded-full border-2 font-mono text-xs font-semibold",
                  reached ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
                  current && "glow-signal",
                )}
              >
                {reached && !current ? <Check className="size-4" strokeWidth={3} /> : i + 1}
              </motion.span>
            </span>
            <div className="pt-1">
              <p className={cn("text-[15px] font-semibold leading-tight", !reached && "text-muted-foreground")}>{name}</p>
              <p className="eyebrow mt-1 !text-[10.5px]">
                {current ? "Currently with" : reached ? "Passed" : i === level + 1 && !closed ? "Next if unresolved" : "—"}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
