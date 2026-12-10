import { motion } from "framer-motion";

export function ConfidenceRing({ value, size = 72 }: { value: number; size?: number }) {
  const stroke = 6;
  const r = (size - stroke - 2) / 2;
  const c = 2 * Math.PI * r;
  const tone = value >= 0.55 ? "var(--primary)" : "var(--warning)";
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={`Confidence ${Math.round(value * 100)} percent`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - value) }}
          transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <span className="absolute font-display text-[17px] font-extrabold tabular">{Math.round(value * 100)}<span className="text-[10px] font-bold opacity-60">%</span></span>
    </div>
  );
}
