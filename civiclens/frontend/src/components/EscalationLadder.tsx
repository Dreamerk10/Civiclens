import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { cn, LADDER } from "@/lib/utils";

/** Four-rung municipal ladder; filled up to the current escalation level. */
export function EscalationLadder({ level, closed }: { level: number; closed: boolean }) {
  return (
    <ol className="relative space-y-0">
      {LADDER.map((name, i) => {
        const reached = i <= level;
        const current = i === level && !closed;
        return (
          <li key={name} className="relative flex gap-3.5 pb-5 last:pb-0">
            {i < LADDER.length - 1 && (
              <span className="absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-0.5 overflow-hidden rounded-full bg-border">
                <motion.span
                  className="block w-full bg-primary"
                  initial={{ height: 0 }}
                  animate={{ height: i < level ? "100%" : 0 }}
                  transition={{ duration: 0.5, delay: i * 0.12 }}
                />
              </span>
            )}
            <motion.span
              initial={{ scale: 0.8 }}
              animate={{ scale: 1 }}
              className={cn(
                "relative z-10 grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-semibold",
                reached ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
                current && "ring-4 ring-primary/20",
              )}
            >
              {reached && !current ? <Check className="size-3.5" /> : i + 1}
            </motion.span>
            <div className="pt-0.5">
              <p className={cn("text-sm font-medium leading-tight", !reached && "text-muted-foreground")}>{name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {current ? "Currently with" : reached ? "Passed" : i === level + 1 && !closed ? "Next if unresolved" : "—"}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
