import { useEffect, useState } from "react";
import { animate, useReducedMotion } from "framer-motion";

/** Counts a number (or "12h"-style string with a numeric prefix) up from zero. */
export function CountUp({ value, className }: { value: number | string; className?: string }) {
  const reduce = useReducedMotion();
  const match = typeof value === "string" ? value.match(/^(-?\d+(?:\.\d+)?)(.*)$/) : null;
  const target = typeof value === "number" ? value : match ? parseFloat(match[1]) : null;
  const suffix = typeof value === "number" ? "" : match ? match[2] : "";
  const decimals = typeof value === "string" && match && match[1].includes(".") ? match[1].split(".")[1].length : 0;
  const [n, setN] = useState(0);

  useEffect(() => {
    if (target === null) return;
    if (reduce) {
      setN(target);
      return;
    }
    const controls = animate(0, target, { duration: 0.9, ease: [0.22, 1, 0.36, 1], onUpdate: setN });
    return () => controls.stop();
  }, [target, reduce]);

  if (target === null) return <span className={className}>{value}</span>;
  return (
    <span className={className}>
      {decimals ? n.toFixed(decimals) : Math.round(n)}
      {suffix}
    </span>
  );
}
