import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-9", className)} aria-hidden>
      <rect width="64" height="64" rx="18" className="fill-primary" />
      <circle cx="32" cy="29" r="12" fill="none" strokeWidth="5" className="stroke-primary-foreground" />
      <circle cx="32" cy="29" r="3.5" className="fill-primary-foreground" />
      <path d="M32 54 19 40h26z" className="fill-primary-foreground" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-lg font-bold tracking-tight">CivicLens</span>
    </div>
  );
}
