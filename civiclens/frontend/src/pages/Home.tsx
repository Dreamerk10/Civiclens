import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowRight, Award, Building2, Camera, CheckCircle2, Clock3, Flame, FolderOpen, Sparkles, Timer, TrendingUp } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { StatCard } from "@/components/StatCard";
import { ReportCard } from "@/components/ReportCard";
import { EmptyState, ErrorState, ReportCardSkeleton } from "@/components/States";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useAsync } from "@/lib/hooks";
import { categoryIcon, categoryTint, cn, isStaff } from "@/lib/utils";
import type { Dashboard } from "@/lib/types";

type Scope = "mine" | "department" | "city";

function Trend({ data }: { data: Dashboard["last_14_days"] }) {
  const rows = data.map((d) => ({ ...d, label: new Date(d.date).toLocaleDateString(undefined, { day: "numeric", month: "short" }) }));
  return (
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 8, right: 18, left: -24, bottom: 0 }}>
          <defs>
            <linearGradient id="gRep" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.4} />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="2 4" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10.5, fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)" }} interval="preserveStartEnd" minTickGap={28} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 10.5, fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)" }} />
          <Tooltip
            cursor={{ stroke: "var(--border)" }}
            contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 16, fontSize: 12, boxShadow: "0 12px 32px -12px rgb(0 0 0 / 0.5)" }}
            labelStyle={{ fontWeight: 600, marginBottom: 2 }}
          />
          <Area type="monotone" dataKey="reported" name="Reported" stroke="var(--primary)" strokeWidth={2.6} fill="url(#gRep)" activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)", fill: "var(--primary)" }} />
          <Area type="monotone" dataKey="resolved" name="Resolved" stroke="var(--muted-foreground)" strokeWidth={1.8} fill="none" strokeDasharray="4 4" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function CategoryBars({ data }: { data: Dashboard["by_category"] }) {
  const max = Math.max(...data.map((d) => d.count), 1);
  if (!data.length) return <p className="py-6 text-center text-sm text-muted-foreground">No reports yet.</p>;
  return (
    <ul className="space-y-4">
      {data.map((c, i) => {
        const Icon = categoryIcon(c.key);
        return (
          <li key={c.key}>
            <div className="mb-2 flex items-center justify-between text-[13px]">
              <span className="flex items-center gap-2 font-semibold">
                <span className={cn("grid size-7 place-items-center rounded-lg", categoryTint(c.key))}><Icon className="size-3.5" /></span> {c.label}
              </span>
              <span className="font-mono text-xs tabular text-muted-foreground">{c.count}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <motion.div className="h-full rounded-full bg-gradient-to-r from-teal-400 to-teal-600" initial={{ width: 0 }} animate={{ width: `${(c.count / max) * 100}%` }} transition={{ duration: 0.8, delay: i * 0.07, ease: [0.22, 1, 0.36, 1] }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const staff = isStaff(user?.role);
  const [scope, setScope] = useState<Scope>("mine");
  const dash = useAsync(() => api.dashboard(scope), [scope]);
  const recent = useAsync(() => api.reports({ scope: "mine", limit: 4 }), []);
  const cats = useAsync(() => api.categories(), []);
  const wallet = useAsync(() => api.wallet(), []);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const d = dash.data;

  return (
    <>
      <PageHeader eyebrow={greeting} title={`Hi, ${user?.name.split(" ")[0]}`} subtitle={scope === "mine" ? "Here's where your reports stand." : "A live view of civic issues across the city."} />

      {staff && (
        <Segmented<Scope>
          className="mb-5 max-w-sm"
          value={scope}
          onChange={setScope}
          options={[
            { value: "mine", label: "My reports" },
            ...(user?.role === "officer" ? [{ value: "department" as const, label: "Department" }] : []),
            { value: "city", label: "City-wide" },
          ]}
        />
      )}

      {/* Primary action: teal hero */}
      <motion.button
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        whileTap={{ scale: 0.985 }}
        onClick={() => navigate("/report")}
        aria-label="Report an issue"
        className="bg-hero group relative mb-5 block w-full overflow-hidden rounded-[32px] p-6 text-left text-white shadow-2xl shadow-teal-900/30 lg:p-9"
      >
        <div className="bg-grid pointer-events-none absolute inset-0 text-white opacity-25 [mask-image:radial-gradient(ellipse_at_90%_10%,black,transparent_60%)]" />
        <svg viewBox="0 0 120 120" className="animate-drift pointer-events-none absolute -right-6 -top-6 size-56 text-white opacity-30 lg:right-6 lg:top-4 lg:size-80" aria-hidden>
          <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
            <path d="M20 44V30a10 10 0 0 1 10-10h14M100 44V30a10 10 0 0 0-10-10H76M20 76v14a10 10 0 0 0 10 10h14M100 76v14a10 10 0 0 1-10 10H76" />
          </g>
          <circle cx="60" cy="60" r="5" fill="currentColor" />
          <circle cx="60" cy="60" r="16" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
          <circle cx="60" cy="60" r="28" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="2 5" opacity="0.5" />
        </svg>

        <span className="glass relative inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.14em]">
          <Sparkles className="size-3.5" /> AI-powered · 30 seconds
        </span>
        <h2 className="relative mt-5 font-display text-[52px] font-extrabold leading-[0.9] tracking-[-0.035em] lg:text-[80px]">
          See it.<br />Snap it.<br /><span className="text-teal-100/80">Sent.</span>
        </h2>

        {/* Floating result chips that hint at what happens next */}
        <div className="relative mt-6 hidden flex-wrap gap-2 min-[380px]:flex">
          <span className="glass flex items-center gap-2 rounded-2xl py-1.5 pl-1.5 pr-3 text-[12px] font-semibold">
            <span className="grid size-6 place-items-center rounded-lg bg-white text-teal-700"><Sparkles className="size-3.5" /></span> Pothole · 94%
          </span>
          <span className="glass flex items-center gap-2 rounded-2xl py-1.5 pl-1.5 pr-3 text-[12px] font-semibold">
            <span className="grid size-6 place-items-center rounded-lg bg-white text-teal-700"><Building2 className="size-3.5" /></span> Roads Dept.
          </span>
        </div>

        <div className="relative mt-6 flex items-end justify-between gap-4">
          <p className="max-w-[15rem] text-sm leading-snug text-white/80">Our AI spots the problem and sends it to the right department.</p>
          <span className="relative grid size-16 shrink-0 place-items-center rounded-full bg-white text-teal-700 shadow-xl shadow-teal-950/30 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-105">
            <span className="absolute inset-0 animate-ping rounded-full bg-white/40 [animation-duration:2.4s]" />
            <Camera className="relative size-7" strokeWidth={2.2} />
          </span>
        </div>
      </motion.button>

      {wallet.data && (
        <Link
          to="/rewards"
          className="surface mb-6 flex flex-wrap items-center justify-between gap-3 rounded-3xl px-5 py-4 transition-transform hover:-translate-y-0.5"
        >
          <div className="flex items-center gap-3.5">
            <span className="grid size-11 place-items-center rounded-2xl bg-primary-soft text-primary">
              <Award className="size-5" />
            </span>
            <div>
              <p className="eyebrow !text-[10px]">Swachh Wallet · {wallet.data.tier.label}</p>
              <p className="font-display text-xl font-extrabold tabular">
                {wallet.data.points_balance.toLocaleString()} pts
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-3 py-1 text-warning">
              <Flame className="size-3.5" /> {wallet.data.weekly_streak}w streak
            </span>
            {wallet.data.points_expiring > 0 && (
              <span className="rounded-full bg-muted px-3 py-1 text-muted-foreground">
                {wallet.data.points_expiring} expiring soon
              </span>
            )}
            <span className="flex items-center gap-1 text-primary">
              Open wallet <ArrowRight className="size-3.5" />
            </span>
          </div>
        </Link>
      )}

      {/* Quick report by issue type */}
      {cats.data && cats.data.length > 0 && (
        <div className="mb-6">
          <p className="eyebrow mb-3">Quick report</p>
          <div className="scrollbar-none -mx-5 flex gap-2.5 overflow-x-auto px-5 pb-1 lg:mx-0 lg:grid lg:grid-cols-7 lg:px-0">
            {cats.data.map((c, i) => {
              const Icon = categoryIcon(c.key);
              return (
                <motion.button
                  key={c.key}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.15 + i * 0.04 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => navigate("/report", { state: { category: c.key } })}
                  className="surface flex w-[92px] shrink-0 flex-col items-center gap-2 rounded-3xl px-2 py-3.5 text-center lg:w-auto"
                >
                  <span className={cn("grid size-11 place-items-center rounded-2xl", categoryTint(c.key))}><Icon className="size-5" /></span>
                  <span className="line-clamp-2 text-[11.5px] font-semibold leading-tight">{c.label.split(" / ")[0]}</span>
                </motion.button>
              );
            })}
          </div>
        </div>
      )}

      {dash.error ? (
        <ErrorState message={dash.error} onRetry={dash.reload} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {dash.loading || !d
              ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[148px] rounded-3xl" />)
              : [
                  <StatCard key="open" index={0} label="Open" value={d.stats.open} hint={`${d.stats.total} total`} icon={FolderOpen} tone="info" />,
                  <StatCard key="res" index={1} label="Resolved" value={d.stats.resolved} hint={d.stats.total ? `${Math.round((d.stats.resolved / d.stats.total) * 100)}% of all` : "—"} icon={CheckCircle2} tone="success" />,
                  <StatCard key="over" index={2} label="Overdue" value={d.stats.overdue} hint={`${d.stats.escalated} escalated`} icon={AlertTriangle} tone={d.stats.overdue ? "danger" : "neutral"} />,
                  <StatCard key="avg" index={3} label="Avg. fix time" value={d.stats.avg_resolution_hours != null ? `${d.stats.avg_resolution_hours}h` : "—"} hint="for resolved reports" icon={Timer} tone="primary" />,
                ]}
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader>
                <div>
                  <CardTitle>Last 14 days</CardTitle>
                  <CardDescription>Reported vs. resolved</CardDescription>
                </div>
                <TrendingUp className="size-4 text-muted-foreground" />
              </CardHeader>
              <CardContent className="pt-4">{dash.loading || !d ? <Skeleton className="h-52" /> : <Trend data={d.last_14_days} />}</CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader>
                <div>
                  <CardTitle>By issue type</CardTitle>
                  <CardDescription>What's being reported most</CardDescription>
                </div>
              </CardHeader>
              <CardContent>{dash.loading || !d ? <Skeleton className="h-44" /> : <CategoryBars data={d.by_category} />}</CardContent>
            </Card>
          </div>

          {d && d.by_department.length > 0 && (
            <Card className="mt-5">
              <CardHeader>
                <div>
                  <CardTitle>Department workload</CardTitle>
                  <CardDescription>Open reports and how many are past their deadline</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="grid gap-2.5 sm:grid-cols-2">
                {d.by_department.map((dep) => (
                  <div key={dep.code} className="flex items-center justify-between rounded-2xl bg-primary-soft/50 px-4 py-3.5">
                    <span className="text-sm font-semibold">{dep.name}</span>
                    <span className="flex items-center gap-3 font-mono text-xs tabular">
                      <span>{dep.open} open</span>
                      {dep.overdue > 0 ? <span className="flex items-center gap-1 text-danger"><Clock3 className="size-3.5" />{dep.overdue}</span> : <span className="text-muted-foreground">0 late</span>}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}

      <section className="mt-10">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-2xl font-extrabold">Recent reports</h2>
          <Link to="/reports" className="flex items-center gap-1.5 rounded-full bg-primary-soft px-3.5 py-1.5 text-[13px] font-semibold text-primary transition-opacity hover:opacity-80">
            View all <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {recent.error ? (
          <ErrorState message={recent.error} onRetry={recent.reload} />
        ) : recent.loading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <ReportCardSkeleton key={i} />)}</div>
        ) : recent.data && recent.data.items.length ? (
          <div className="grid gap-3 lg:grid-cols-2">{recent.data.items.map((r, i) => <ReportCard key={r.id} report={r} index={i} />)}</div>
        ) : (
          <Card>
            <EmptyState icon={Camera} title="No reports yet" description="Your first report is one photo away." action={<Button onClick={() => navigate("/report")}><Camera /> Report an issue</Button>} />
          </Card>
        )}
      </section>
    </>
  );
}
