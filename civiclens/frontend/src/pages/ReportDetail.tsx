import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowUpRight, Bot, Building2, CalendarClock, ChevronLeft, ExternalLink, Flag, MapPin, Shuffle, ThumbsUp, User as UserIcon } from "lucide-react";
import { toast } from "sonner";
import { EscalationLadder } from "@/components/EscalationLadder";
import { EscalatedBadge, OverdueBadge, PriorityBadge, StatusBadge } from "@/components/badges";
import { ErrorState } from "@/components/States";
import { Timeline } from "@/components/Timeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { api, imageUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useAsync } from "@/lib/hooks";
import { categoryIcon, categoryTint, dueLabel, formatDateTime, isStaff, STATUS_META } from "@/lib/utils";
import type { ReportDetail, Status } from "@/lib/types";

const STAFF_STATUSES: Status[] = ["assigned", "in_progress", "resolved", "rejected"];

function Row({ icon: Icon, label, children }: { icon: typeof MapPin; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3.5 py-3.5">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-muted"><Icon className="size-4 text-muted-foreground" /></span>
      <div className="min-w-0 flex-1">
        <p className="eyebrow !text-[10px]">{label}</p>
        <div className="mt-1 text-[15px] font-semibold">{children}</div>
      </div>
    </div>
  );
}

export function ReportDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const staff = isStaff(user?.role);
  const { data: r, error, loading, reload, setData } = useAsync(() => api.report(Number(id)), [id]);

  const [busy, setBusy] = useState<string | null>(null);
  const [confirmEsc, setConfirmEsc] = useState(false);
  const [note, setNote] = useState("");
  const [rerouteOpen, setRerouteOpen] = useState(false);
  const [rerouteKey, setRerouteKey] = useState("");
  const cats = useAsync(() => (staff ? api.categories() : Promise.resolve([])), [staff]);

  async function act(key: string, fn: () => Promise<ReportDetail>, success: string) {
    setBusy(key);
    try {
      setData(await fn());
      toast.success(success);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !r)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-24" />
        <Skeleton className="aspect-video rounded-[32px]" />
        <Skeleton className="h-28 rounded-3xl" />
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    );

  const closed = r.status === "resolved" || r.status === "rejected";
  const Icon = categoryIcon(r.category.key);
  const maps = r.latitude != null && r.longitude != null ? `https://www.google.com/maps?q=${r.latitude},${r.longitude}` : null;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/reports"))} className="mb-5 flex h-10 items-center gap-1 rounded-full border bg-card pl-2.5 pr-4 text-sm font-semibold transition-colors hover:bg-muted">
        <ChevronLeft className="size-[18px]" /> Back
      </button>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-3">
          <div className="relative overflow-hidden rounded-[32px] bg-muted">
            <img src={imageUrl(r.image_url)} alt={r.title} className="aspect-[4/3] w-full object-cover" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/20" />
            {["left-4 top-4 border-l-[3px] border-t-[3px] rounded-tl-xl", "right-4 top-4 border-r-[3px] border-t-[3px] rounded-tr-xl", "left-4 bottom-4 border-l-[3px] border-b-[3px] rounded-bl-xl", "right-4 bottom-4 border-r-[3px] border-b-[3px] rounded-br-xl"].map((c) => (
              <span key={c} className={`pointer-events-none absolute size-7 border-signal ${c}`} />
            ))}
            <div className="absolute left-7 top-7 flex gap-1.5">
              <StatusBadge status={r.status} />
              {r.is_overdue && <OverdueBadge />}
            </div>
          </div>

          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="eyebrow flex items-center gap-2"><span className={`grid size-6 place-items-center rounded-lg ${categoryTint(r.category.key)}`}><Icon className="size-3.5" strokeWidth={2.4} /></span>{r.reference}</p>
                <h1 className="mt-2 font-display text-[34px] font-extrabold leading-[0.98] tracking-tight">{r.title}</h1>
              </div>
              <Button variant={r.has_upvoted ? "soft" : "outline"} size="sm" loading={busy === "vote"} onClick={() => act("vote", () => api.upvote(r.id), r.has_upvoted ? "Support removed" : "Thanks for backing this")} aria-pressed={r.has_upvoted}>
                <ThumbsUp className={r.has_upvoted ? "fill-current" : ""} /> {r.upvote_count}
              </Button>
            </div>
            {r.description && <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{r.description}</p>}
          </div>

          <Card>
            <CardContent className="divide-y py-2">
              <Row icon={Building2} label="Responsible department">
                <span className="flex flex-wrap items-center gap-2">
                  {r.department.name}
                  {r.needs_triage && <Badge tone="warning">Awaiting triage</Badge>}
                </span>
              </Row>
              <Row icon={MapPin} label="Location">
                {r.address || "No landmark given"}
                {maps && (
                  <a href={maps} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
                    Open in maps <ExternalLink className="size-3" />
                  </a>
                )}
              </Row>
              <Row icon={Flag} label="Priority"><PriorityBadge priority={r.priority} /></Row>
              <Row icon={UserIcon} label="Reported by">{r.reporter_name} · {formatDateTime(r.created_at)}</Row>
              <Row icon={Bot} label="AI analysis">
                {r.ai_label === "none" ? (
                  <span className="text-muted-foreground">Category chosen manually (model not trained when submitted)</span>
                ) : (
                  <span className="flex flex-wrap items-center gap-2">
                    {r.ai_label.replace("_", " ")} · {Math.round(r.ai_confidence * 100)}% confidence
                    {r.user_overrode_ai && <Badge tone="info">Adjusted by citizen</Badge>}
                  </span>
                )}
              </Row>
            </CardContent>
          </Card>

          {staff && (
            <Card>
              <CardHeader><CardTitle>Official actions</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="note">Note for the timeline <span className="font-normal text-muted-foreground">(optional)</span></Label>
                  <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Crew dispatched, ETA tomorrow" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {STAFF_STATUSES.map((s) => (
                    <Button key={s} variant={r.status === s ? "default" : "outline"} size="sm" disabled={r.status === s} loading={busy === s} onClick={async () => { if (await act(s, () => api.setStatus(r.id, s, note), `Marked ${STATUS_META[s].label.toLowerCase()}`)) setNote(""); }}>
                      {STATUS_META[s].label}
                    </Button>
                  ))}
                </div>
                <Button variant="secondary" size="sm" className="w-full" onClick={() => { setRerouteKey(r.category.key); setRerouteOpen(true); }}>
                  <Shuffle /> Re-route to another department
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Escalation</CardTitle>
              {r.escalation_level > 0 && !closed && <EscalatedBadge title={r.escalation_title} />}
            </CardHeader>
            <CardContent>
              <div className={`mb-6 flex items-center gap-2.5 rounded-2xl px-4 py-3.5 text-sm ${closed ? "bg-success-soft text-success" : r.is_overdue ? "bg-danger-soft text-danger" : "bg-muted text-foreground"}`}>
                <CalendarClock className="size-4 shrink-0" />
                <span className="font-mono text-[13px] font-semibold uppercase tracking-wide">{closed ? (r.status === "resolved" ? "Resolved" : "Closed") : dueLabel(r.due_at)}</span>
                {!closed && <span className="ml-auto font-mono text-[11px] uppercase tracking-wide opacity-70">{r.escalation_title}</span>}
              </div>
              <EscalationLadder level={r.escalation_level} closed={closed} />
              {r.can_escalate && (
                <Button variant="warning" className="mt-5 w-full" onClick={() => setConfirmEsc(true)}>
                  <ArrowUpRight /> Escalate now
                </Button>
              )}
              {!closed && !r.can_escalate && r.escalation_level >= 3 && <p className="mt-4 text-center text-xs text-muted-foreground">Already with the highest authority.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Timeline</CardTitle></CardHeader>
            <CardContent><Timeline events={r.events} /></CardContent>
          </Card>
        </div>
      </div>

      <Sheet open={confirmEsc} onOpenChange={setConfirmEsc} title="Escalate this report?" description={`It will move up from ${r.escalation_title} and the department gets a shorter deadline.`}>
        <div className="grid gap-2.5">
          <Button variant="warning" size="lg" loading={busy === "esc"} onClick={async () => { if (await act("esc", () => api.escalate(r.id), "Escalated")) setConfirmEsc(false); }}>
            <ArrowUpRight /> Yes, escalate
          </Button>
          <Button variant="ghost" size="lg" onClick={() => setConfirmEsc(false)}>Cancel</Button>
        </div>
      </Sheet>

      <Sheet open={rerouteOpen} onOpenChange={setRerouteOpen} title="Re-route report" description="Pick the correct issue type. The report moves to that department and its SLA restarts.">
        <Label htmlFor="reroute">Issue type</Label>
        <Select id="reroute" value={rerouteKey} onChange={(e) => setRerouteKey(e.target.value)}>
          {cats.data?.map((c) => <option key={c.key} value={c.key}>{c.label} → {c.department.name}</option>)}
        </Select>
        <Button size="lg" className="mt-5 w-full" loading={busy === "reroute"} disabled={rerouteKey === r.category.key} onClick={async () => { if (await act("reroute", () => api.reassign(r.id, rerouteKey), "Re-routed")) setRerouteOpen(false); }}>
          Move report
        </Button>
      </Sheet>
      <Link to="/reports" className="sr-only">All reports</Link>
    </motion.div>
  );
}
