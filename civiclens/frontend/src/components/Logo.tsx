import { cn } from "@/lib/utils";

/** Viewfinder brackets around a signal dot: "a lens on the city". */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-9", className)} aria-hidden>
      <defs><linearGradient id="lg-mark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#14b8a6" /><stop offset="1" stopColor="#0f766e" /></linearGradient></defs>
      <rect width="64" height="64" rx="20" fill="url(#lg-mark)" />
      <path
        d="M18 27v-5a4 4 0 0 1 4-4h5M46 27v-5a4 4 0 0 0-4-4h-5M18 37v5a4 4 0 0 0 4 4h5M46 37v5a4 4 0 0 1-4 4h-5"
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        stroke="#ffffff"
      />
      <circle cx="32" cy="32" r="6" fill="#99f6e4" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display text-[19px] leading-none tracking-tight", className)}>
      <span className="font-extrabold">Civic</span>
      <span className="font-light text-primary">Lens</span>
    </span>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <Wordmark />
    </div>
  );
}
