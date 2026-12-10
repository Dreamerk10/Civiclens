import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Camera, Eye, EyeOff, Route, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";

const DEMOS = [
  { label: "Citizen", email: "demo@civiclens.app" },
  { label: "Roads officer", email: "roads@civiclens.app" },
  { label: "Admin", email: "admin@civiclens.app" },
];

const POINTS = [
  { icon: Camera, title: "Snap it", text: "One photo is all it takes to report a civic problem." },
  { icon: Sparkles, title: "AI sorts it", text: "Our on-device-trained model identifies the issue and picks the right department." },
  { icon: Route, title: "It climbs the ladder", text: "Miss the deadline and it escalates automatically — ward to commissioner." },
];

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
      const u = isLogin ? await login(email, password) : await register(name, email, password);
      toast.success(`Welcome${isLogin ? " back" : ""}, ${u.name.split(" ")[0]}`);
      navigate("/", { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r bg-primary-soft/50 p-12 lg:flex lg:flex-col">
        <Logo />
        <div className="my-auto max-w-md">
          <h1 className="font-display text-4xl font-bold leading-[1.1]">Fix your city, one photo at a time.</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
            CivicLens routes every report to the department that can act on it — and keeps pushing until it's resolved.
          </p>
          <ul className="mt-10 space-y-6">
            {POINTS.map(({ icon: Icon, title, text }, i) => (
              <motion.li key={title} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.1 }} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-primary ring-1 ring-border">
                  <Icon className="size-5" />
                </span>
                <div>
                  <p className="font-display font-semibold">{title}</p>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </div>
              </motion.li>
            ))}
          </ul>
        </div>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-4" /> Photos are re-encoded on upload and stripped of location metadata.
        </p>
      </aside>

      <main className="flex items-center justify-center px-5 py-10 pt-safe">
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm">
          <Logo className="mb-8 lg:hidden" />
          <h2 className="font-display text-[28px] font-bold leading-tight">{isLogin ? "Welcome back" : "Create your account"}</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {isLogin ? "Sign in to track your reports." : "Takes less than a minute."}
          </p>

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
                  className="pr-11"
                />
                <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            {error && (
              <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email || !password || (!isLogin && name.trim().length < 2)}>
              {isLogin ? "Sign in" : "Create account"}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {isLogin ? "New to CivicLens? " : "Already have an account? "}
            <Link to={isLogin ? "/register" : "/login"} className="font-medium text-primary hover:underline">
              {isLogin ? "Create an account" : "Sign in"}
            </Link>
          </p>

          {isLogin && (
            <div className="mt-8 rounded-2xl border border-dashed p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Demo accounts</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {DEMOS.map((d) => (
                  <button
                    key={d.email}
                    type="button"
                    onClick={() => {
                      setEmail(d.email);
                      setPassword("Demo@1234");
                      setError(null);
                    }}
                    className="rounded-full border bg-card px-3 py-1.5 text-[13px] font-medium transition-colors hover:border-primary hover:text-primary"
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <p className="mt-2.5 text-xs text-muted-foreground">Tap one to fill the form, then sign in.</p>
            </div>
          )}
        </motion.div>
      </main>
    </div>
  );
}
