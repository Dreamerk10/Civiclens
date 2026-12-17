import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowUpRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import type { UserSegment } from "@/lib/types";

const DEMOS = [
  { label: "Citizen", email: "demo@civiclens.app" },
  { label: "Roads officer", email: "roads@civiclens.app" },
  { label: "Admin", email: "admin@civiclens.app" },
];

const POINTS = [
  { n: "01", title: "Snap it", text: "One photo is all it takes to report a civic problem." },
  { n: "02", title: "AI sorts it", text: "Our model identifies the issue and picks the right department." },
  { n: "03", title: "It climbs the ladder", text: "Miss the deadline and it escalates automatically, from ward to commissioner." },
];

function Hero({ compact = false }: { compact?: boolean }) {
  return (
    <div className="relative">
      <h1 className={compact ? "font-display text-[44px] font-extrabold leading-[0.95] tracking-tight" : "font-display text-[64px] font-extrabold leading-[0.92] tracking-[-0.035em] xl:text-[76px]"}>
        Fix your city,{" "}
        <mark className={compact ? "rounded-2xl bg-white px-3 text-teal-700 [box-decoration-break:clone]" : "bg-hero rounded-2xl px-3 text-white [box-decoration-break:clone]"}>one photo</mark> at a time.
      </h1>
      {!compact && (
        <p className="mt-6 max-w-md text-[16px] leading-relaxed text-muted-foreground">
          CivicLens routes every report to the department that can act on it, and keeps pushing until it's resolved.
        </p>
      )}
    </div>
  );
}

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [referralCode, setReferralCode] = useState(() => searchParams.get("ref") ?? "");
  const [ward, setWard] = useState("Ward 9");
  const [segment, setSegment] = useState<UserSegment>("individual");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLogin = mode === "login";

  if (user) return <Navigate to="/" replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = isLogin
        ? await login(email, password)
        : await register({
            name,
            email,
            password,
            referral_code: referralCode.trim() || undefined,
            ward: ward.trim() || "Ward 9",
            segment,
          });
      toast.success(`Welcome${isLogin ? " back" : ""}, ${u.name.split(" ")[0]}`);
      navigate("/", { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel: always dark, whatever the app theme */}
      <aside className="dark relative hidden overflow-hidden bg-[radial-gradient(50rem_30rem_at_0%_0%,rgb(45_212_191/0.18),transparent_60%),radial-gradient(40rem_30rem_at_100%_100%,rgb(56_189_248/0.12),transparent_60%)] bg-background p-12 text-foreground lg:flex lg:flex-col xl:p-16">
        <div className="bg-grid pointer-events-none absolute inset-0 text-foreground opacity-[0.35] [mask-image:radial-gradient(ellipse_at_70%_30%,black,transparent_70%)]" />
        <div className="pointer-events-none absolute -right-24 top-1/3 size-[28rem] rounded-full border border-signal/20" />
        <div className="pointer-events-none absolute -right-40 top-[22%] size-[40rem] rounded-full border border-dashed border-signal/10" />

        <Logo className="relative" />

        <div className="relative my-auto">
          <Hero />
          <ol className="mt-12 grid max-w-lg gap-5">
            {POINTS.map(({ n, title, text }, i) => (
              <motion.li key={n} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.1, ease: [0.22, 1, 0.36, 1] }} className="flex gap-5 border-t pt-4">
                <span className="font-mono text-xs text-signal">{n}</span>
                <div>
                  <p className="font-display text-lg font-bold">{title}</p>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </div>
              </motion.li>
            ))}
          </ol>
        </div>

        {/* Floating routing chips */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="animate-drift absolute right-14 top-24 hidden rotate-3 items-center gap-3 rounded-2xl border bg-card/90 p-3 pr-5 shadow-2xl backdrop-blur 2xl:flex">
          <span className="relative flex size-9 items-center justify-center rounded-xl bg-signal text-signal-foreground">
            <span className="absolute inset-0 animate-ping rounded-xl bg-signal/40" />
            <ShieldCheck className="relative size-[18px]" />
          </span>
          <div>
            <p className="eyebrow !text-[10px]">Pothole detected · 94%</p>
            <p className="text-sm font-bold">Sent to Roads Department</p>
          </div>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }} className="animate-drift absolute bottom-40 right-24 hidden -rotate-2 items-center gap-3 rounded-2xl border bg-card/90 p-3 pr-5 shadow-2xl backdrop-blur [animation-delay:1.4s] 2xl:flex">
          <span className="grid size-9 place-items-center rounded-xl bg-warning-soft text-warning"><ArrowUpRight className="size-[18px]" /></span>
          <div>
            <p className="eyebrow !text-[10px]">Deadline passed</p>
            <p className="text-sm font-bold">Escalated to Department Head</p>
          </div>
        </motion.div>

        <p className="relative flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
          <ShieldCheck className="size-4" /> Photos are re-encoded and stripped of location metadata
        </p>
      </aside>

      <main className="flex flex-col">
        {/* Phone hero */}
        <div className="bg-hero relative overflow-hidden rounded-b-[36px] px-6 pb-9 pt-safe text-white lg:hidden">
          <div className="bg-grid pointer-events-none absolute inset-0 text-foreground opacity-30 [mask-image:radial-gradient(ellipse_at_80%_0%,black,transparent_70%)]" />
          <Logo className="relative pb-8 pt-6 [&_.text-primary]:text-teal-100" />
          <div className="relative"><Hero compact /></div>
        </div>

        <div className="flex flex-1 items-center justify-center px-6 py-10">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ ease: [0.22, 1, 0.36, 1] }} className="w-full max-w-sm">
            <p className="eyebrow mb-2 flex items-center gap-2"><span className="size-1.5 rounded-full bg-signal" />{isLogin ? "Sign in" : "Get started"}</p>
            <h2 className="font-display text-[34px] font-extrabold leading-none tracking-tight">{isLogin ? "Welcome back" : "Create your account"}</h2>
            <p className="mt-2.5 text-[15px] text-muted-foreground">{isLogin ? "Sign in to track your reports." : "Takes less than a minute."}</p>

            <form onSubmit={submit} className="mt-7 space-y-4" noValidate>
              {!isLogin && (
                <div>
                  <Label htmlFor="name">Full name</Label>
                  <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} placeholder="Aarav Sharma" />
                </div>
              )}
              <div>
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
              </div>
              <div>
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={show ? "text" : "password"}
                    autoComplete={isLogin ? "current-password" : "new-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={isLogin ? 1 : 8}
                    placeholder={isLogin ? "Your password" : "At least 8 characters"}
                    className="pr-12"
                  />
                  <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-muted">
                    {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>
              {!isLogin && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="ward">Ward / Area</Label>
                      <Input id="ward" value={ward} onChange={(e) => setWard(e.target.value)} placeholder="Ward 9" />
                    </div>
                    <div>
                      <Label htmlFor="segment">Segment</Label>
                      <Select id="segment" value={segment} onChange={(e) => setSegment(e.target.value as UserSegment)}>
                        <option value="individual">Citizen</option>
                        <option value="school">School / NSS</option>
                        <option value="company">Company</option>
                        <option value="rwa">RWA</option>
                      </Select>
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="ref">Referral code <span className="font-normal normal-case tracking-normal text-muted-foreground">(optional · +25 pts for friend)</span></Label>
                    <Input id="ref" value={referralCode} onChange={(e) => setReferralCode(e.target.value.toUpperCase())} placeholder="e.g. CLAARAV9" maxLength={16} />
                  </div>
                </>
              )}
              {error && (
                <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email || !password || (!isLogin && name.trim().length < 2)}>
                {isLogin ? "Sign in" : "Create account"}
              </Button>
            </form>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              {isLogin ? "New to CivicLens? " : "Already have an account? "}
              <Link to={isLogin ? "/register" : "/login"} className="font-bold text-foreground underline underline-offset-4">
                {isLogin ? "Create an account" : "Sign in"}
              </Link>
            </p>

            {isLogin && (
              <div className="mt-8 rounded-3xl border border-dashed p-4">
                <p className="eyebrow">Demo accounts</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {DEMOS.map((d) => (
                    <button
                      key={d.email}
                      type="button"
                      onClick={() => {
                        setEmail(d.email);
                        setPassword("Demo@1234");
                        setError(null);
                      }}
                      className="rounded-full border bg-card px-3.5 py-1.5 text-[13px] font-semibold transition-colors hover:bg-signal hover:text-signal-foreground"
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted-foreground">Tap one to fill the form, then sign in.</p>
              </div>
            )}
          </motion.div>
        </div>
      </main>
    </div>
  );
}
