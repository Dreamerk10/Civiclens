import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowRight, Camera, CheckCircle2, Clock3, FolderOpen, Timer, TrendingUp } from "lucide-react";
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
import { categoryIcon, isStaff } from "@/lib/utils";
import type { Dashboard } from "@/lib/types";

type Scope = "mine" | "department" | "city";

function Trend({ data }: { data: Dashboard["last_14_days"] }) {
  const rows = data.map((d) => ({ ...d, label: new Date(d.date).toLocaleDateString(undefined, { day: "numeric", month: "short" }) }));
  return (
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
          <defs>
            <linearGradient id="gRep" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} interval="preserveStartEnd" minTickGap={28} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
          <Tooltip
            cursor={{ stroke: "var(--border)" }}
            contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12, boxShadow: "none" }}
            labelStyle={{ fontWeight: 600, marginBottom: 2 }}
          />
          <Area type="monotone" dataKey="reported" name="Reported" stroke="var(--primary)" strokeWidth={2.2} fill="url(#gRep)" />
          <Area type="monotone" dataKey="resolved" name="Resolved" stroke="var(--success)" strokeWidth={2} fill="none" strokeDasharray="4 3" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function CategoryBars({ data }: { data: Dashboard["by_category"] }) {
  const max = Math.max(...data.map((d) => d.count), 1);
  if (!data.length) return <p className="py-6 text-center text-sm text-muted-foreground">No reports yet.</p>;
  return (
    <ul className="space-y-3.5">
      {data.map((c, i) => {
        const Icon = categoryIcon(c.key);
        return (
          <li key={c.key}>
            <div className="mb-1.5 flex items-center justify-between text-[13px]">
              <span className="flex items-center gap-2 font-medium">
                <Icon className="size-3.5 text-muted-foreground" /> {c.label}
              </span>
              <span className="tabular text-muted-foreground">{c.count}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <motion.div className="h-full rounded-full bg-primary" initial={{ width: 0 }} animate={{ width: `${(c.count / max) * 100}%` }} transition={{ duration: 0.7, delay: i * 0.06, ease: "easeOut" }} />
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

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const d = dash.data;

  return (
    <>
      <PageHeader title={`${greeting}, ${user?.name.split(" ")[0]}`} subtitle={scope === "mine" ? "Here's where your reports stand." : "A live view of civic issues across the city."} />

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

      {/* Primary action */}
      <Card className="relative mb-5 overflow-hidden border-primary/20 bg-primary-soft/60">
        <CardContent className="flex items-center gap-4 p-5">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-semibold leading-snug">See something broken?</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Take a photo — we'll identify it and notify the right team.</p>
          </div>
          <Button size="lg" onClick={() => navigate("/report")} className="hidden shrink-0 sm:inline-flex">
            <Camera /> Report an issue
          </Button>
          <Button size="icon" onClick={() => navigate("/report")} aria-label="Report an issue" className="size-12 shrink-0 sm:hidden">
            <Camera className="size-5" />
          </Button>
        </CardContent>
      </Card>

      {dash.error ? (
        <ErrorState message={dash.error} onRetry={dash.reload} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {dash.loading || !d
              ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[116px] rounded-2xl" />)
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
                  <div key={dep.code} className="flex items-center justify-between rounded-xl bg-muted/60 px-3.5 py-3">
                    <span className="text-sm font-medium">{dep.name}</span>
                    <span className="flex items-center gap-3 text-sm tabular">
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

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">Recent reports</h2>
          <Link to="/reports" className="flex items-center gap-1 text-sm font-medium text-primary hover:underline">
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
