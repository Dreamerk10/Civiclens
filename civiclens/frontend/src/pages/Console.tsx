import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, CheckCircle2, FolderOpen, Inbox, Loader2, Search, ShieldAlert, Timer, XCircle } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/AppShell";
import { OverdueBadge, PriorityBadge, StatusBadge } from "@/components/badges";
import { ReportCard } from "@/components/ReportCard";
import { EmptyState, ErrorState, ReportCardSkeleton } from "@/components/States";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { api, imageUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useAsync, useDebounced } from "@/lib/hooks";
import { categoryIcon, dueLabel, STATUS_META, timeAgo } from "@/lib/utils";
import type { AntiGamingFlag, CleanupItem, ReportBrief, Status } from "@/lib/types";

type View = "open" | "overdue" | "triage" | "trust" | "all";
const STATUSES: Status[] = ["submitted", "assigned", "in_progress", "resolved", "rejected"];

export function ConsolePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const scope = user?.role === "officer" ? "department" : "all";
  const [view, setView] = useState<View>("open");
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 350);
  const [items, setItems] = useState<ReportBrief[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [saving, setSaving] = useState<number | null>(null);
  const [pendingCleanups, setPendingCleanups] = useState<CleanupItem[]>([]);
  const [flags, setFlags] = useState<AntiGamingFlag[]>([]);
  const [trustBusy, setTrustBusy] = useState<string | null>(null);

  const dash = useAsync(() => api.dashboard(scope === "department" ? "department" : "city"), [scope, tick]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    if (view === "trust") {
      Promise.all([api.pendingCleanups(), api.antiGamingFlags()])
        .then(([cleanups, antiFlags]) => {
          if (!live) return;
          setPendingCleanups(cleanups);
          setFlags(antiFlags);
        })
        .catch((e: Error) => live && setError(e.message))
        .finally(() => live && setLoading(false));
      return () => {
        live = false;
      };
    }
    api
      .reports({ scope, q: dq || undefined, open: view === "open", overdue: view === "overdue", needs_triage: view === "triage", limit: 50 })
      .then((r) => live && setItems(r.items))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [scope, view, dq, tick]);

  async function verifyCleanup(c: CleanupItem, approved: boolean) {
    setTrustBusy(`c-${c.id}`);
    try {
      await api.officialVerifyCleanup(c.id, approved);
      toast.success(approved ? "Clean-up verified & points released" : "Clean-up rejected");
      setTick((t) => t + 1);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrustBusy(null);
    }
  }

  async function clearUserFlag(userId: number) {
    setTrustBusy(`u-${userId}`);
    try {
      await api.unflagUser(userId);
      toast.success("Account flag & fraud strikes cleared");
      setTick((t) => t + 1);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrustBusy(null);
    }
  }

  async function changeStatus(r: ReportBrief, status: Status) {
    setSaving(r.id);
    try {
      await api.setStatus(r.id, status);
      toast.success(`${r.reference} → ${STATUS_META[status].label}`);
      setTick((t) => t + 1);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(null);
    }
  }

  const s = dash.data?.stats;
  return (
    <>
      <PageHeader eyebrow="Work queue" title="Console" subtitle={user?.department ? `${user.department.name} · work queue` : "All departments · work queue"} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!s ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[148px] rounded-3xl" />)
        ) : (
          <>
            <StatCard index={0} label="Open" value={s.open} icon={FolderOpen} tone="info" hint={`${s.total} total`} />
            <StatCard index={1} label="Overdue" value={s.overdue} icon={AlertTriangle} tone={s.overdue ? "danger" : "neutral"} hint="past SLA deadline" />
            <StatCard index={2} label="Escalated" value={s.escalated} icon={ArrowUpRight} tone="warning" hint="above ward level" />
            <StatCard index={3} label="Avg. fix time" value={s.avg_resolution_hours != null ? `${s.avg_resolution_hours}h` : "—"} icon={Timer} tone="primary" />
          </>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="scrollbar-none -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <Segmented<View>
            size="sm"
            value={view}
            onChange={setView}
            className="min-w-[24rem] md:w-auto"
            options={[
              { value: "open", label: "Open" },
              { value: "overdue", label: "Overdue" },
              { value: "triage", label: "Needs triage" },
              { value: "trust", label: "Trust & Verify" },
              { value: "all", label: "All" },
            ]}
          />
        </div>
        <div className="relative md:w-72">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search reference or place" className="h-11 pl-11" aria-label="Search" />
        </div>
      </div>

      <div className="mt-4">
        {error ? (
          <ErrorState message={error} onRetry={() => setTick((t) => t + 1)} />
        ) : loading ? (
          <div className="space-y-3">{[0, 1, 2, 3].map((i) => <ReportCardSkeleton key={i} />)}</div>
        ) : view === "trust" ? (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Pending clean-up proofs ({pendingCleanups.length})</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {pendingCleanups.length === 0 ? (
                  <EmptyState icon={CheckCircle2} title="No pending clean-ups" description="All clean-up submissions have been verified." />
                ) : (
                  pendingCleanups.map((c) => (
                    <div key={c.id} className="rounded-2xl border bg-card p-3.5 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        <img src={imageUrl(c.before_image_url)} alt="Before" className="aspect-[4/3] w-full rounded-xl object-cover" />
                        <img src={imageUrl(c.after_image_url)} alt="After" className="aspect-[4/3] w-full rounded-xl object-cover" />
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <span className="font-bold">{c.user_name} · +{c.points_awarded} pts</span>
                        <Badge tone={c.geofence_ok ? "success" : "warning"}>{c.geofence_ok ? "Geofence OK" : "Out of radius"}</Badge>
                      </div>
                      <p className="mt-1 text-muted-foreground">{c.difficulty} · {c.peer_approvals} peer approvals · {timeAgo(c.created_at)}</p>
                      <div className="mt-3 flex gap-2">
                        <Button size="sm" loading={trustBusy === `c-${c.id}`} onClick={() => verifyCleanup(c, true)}>
                          <CheckCircle2 /> Approve
                        </Button>
                        <Button size="sm" variant="destructive" loading={trustBusy === `c-${c.id}`} onClick={() => verifyCleanup(c, false)}>
                          <XCircle /> Reject
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Anti-gaming & fraud alerts ({flags.length})</CardTitle></CardHeader>
              <CardContent className="space-y-2.5">
                {flags.length === 0 ? (
                  <EmptyState icon={ShieldAlert} title="No anti-gaming alerts" description="Duplicate photos, geofence mismatches & fraud strikes appear here." />
                ) : (
                  flags.map((f) => (
                    <div key={f.id} className="rounded-2xl border bg-card p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{f.user_name}</span>
                        <div className="flex items-center gap-1.5">
                          <Badge tone={f.severity === "strike" ? "danger" : "warning"}>{f.flag_type}</Badge>
                          {f.user_flagged && <Badge tone="danger">Flagged ({f.user_strikes})</Badge>}
                        </div>
                      </div>
                      <p className="mt-1 text-muted-foreground">{f.details}</p>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-[11px] text-muted-foreground">{timeAgo(f.created_at)}</span>
                        {f.user_flagged && (
                          <Button size="sm" variant="outline" loading={trustBusy === `u-${f.user_id}`} onClick={() => clearUserFlag(f.user_id)}>
                            Unflag user
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        ) : items.length === 0 ? (
          <Card><EmptyState icon={view === "triage" ? ShieldAlert : Inbox} title={view === "triage" ? "Triage queue is clear" : "Nothing here"} description="No reports match this view right now." /></Card>
        ) : (
          <>
            {/* Mobile: cards */}
            <div className="space-y-3 md:hidden">{items.map((r, i) => <ReportCard key={r.id} report={r} index={i} />)}</div>

            {/* Desktop: table */}
            <Card className="hidden overflow-hidden md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Report</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 font-medium">Priority</th>
                    <th className="px-3 py-3 font-medium">Level</th>
                    <th className="px-3 py-3 font-medium">Deadline</th>
                    <th className="px-4 py-3 text-right font-medium">Update</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {items.map((r) => {
                    const Icon = categoryIcon(r.category.key);
                    const closed = r.status === "resolved" || r.status === "rejected";
                    return (
                      <tr key={r.id} className="transition-colors hover:bg-muted/40">
                        <td className="px-4 py-3">
                          <button onClick={() => navigate(`/reports/${r.id}`)} className="flex items-center gap-3 text-left">
                            <img src={imageUrl(r.image_url)} alt="" className="size-12 rounded-xl object-cover" loading="lazy" />
                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5 font-medium"><Icon className="size-3.5" />{r.title}{r.needs_triage && <Badge tone="warning">Triage</Badge>}</span>
                              <span className="block max-w-[18rem] truncate text-xs text-muted-foreground tabular">{r.reference} · {r.address || r.department.name} · {timeAgo(r.created_at)}</span>
                            </span>
                          </button>
                        </td>
                        <td className="px-3 py-3"><StatusBadge status={r.status} /></td>
                        <td className="px-3 py-3"><PriorityBadge priority={r.priority} /></td>
                        <td className="px-3 py-3 text-muted-foreground">L{r.escalation_level} · {r.escalation_title}</td>
                        <td className="px-3 py-3">{r.is_overdue ? <OverdueBadge /> : <span className="text-muted-foreground">{dueLabel(r.due_at, closed)}</span>}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            {saving === r.id && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                            <Select aria-label={`Update status of ${r.reference}`} className="h-9 w-36 text-[13px]" value={r.status} disabled={saving === r.id} onChange={(e) => changeStatus(r, e.target.value as Status)}>
                              {STATUSES.map((st) => <option key={st} value={st}>{STATUS_META[st].label}</option>)}
                            </Select>
                            <Button variant="ghost" size="sm" onClick={() => navigate(`/reports/${r.id}`)}>Open</Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          </>
        )}
      </div>
    </>
  );
}
