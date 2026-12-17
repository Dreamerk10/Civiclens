import { useState } from "react";
import {
  AlertTriangle,
  Award,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  MapPin,
  MessageCircle,
  ShieldAlert,
  Sparkles,
  Trophy,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { ImpactCardSheet } from "@/components/ImpactCardSheet";
import { PageHeader } from "@/components/layout/AppShell";
import { EmptyState, ErrorState } from "@/components/States";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { api, imageUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useAsync } from "@/lib/hooks";
import { getPositionDetailed, pickPhoto } from "@/lib/native";
import { cn, timeAgo } from "@/lib/utils";
import type { AdoptedSpot, CleanupItem } from "@/lib/types";

type Tab = "overview" | "leaderboard" | "quests" | "history";
type LbLevel = "ward" | "city" | "state" | "national";
type LbSegment = "all" | "individual" | "school" | "company" | "rwa";
type LbCadence = "weekly" | "monthly";

export function RewardsPage() {
  const { user, refreshUser } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");
  const [level, setLevel] = useState<LbLevel>("city");
  const [segment, setSegment] = useState<LbSegment>("all");
  const [cadence, setCadence] = useState<LbCadence>("weekly");
  const [tick, setTick] = useState(0);

  const wallet = useAsync(() => api.wallet(), [tick]);
  const lb = useAsync(() => api.leaderboard({ level, segment, cadence }), [level, segment, cadence, tick]);
  const spots = useAsync(() => api.spots(), [tick]);
  const quests = useAsync(() => api.quests(), [tick]);
  const pendingCleanups = useAsync(() => api.pendingCleanups(), [tick]);

  const [impactOpen, setImpactOpen] = useState(false);
  const [impactCleanupId, setImpactCleanupId] = useState<number | undefined>(undefined);
  const [adoptOpen, setAdoptOpen] = useState(false);
  const [spotName, setSpotName] = useState("");
  const [spotAddress, setSpotAddress] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const reloadAll = async () => {
    setTick((t) => t + 1);
    await refreshUser().catch(() => {});
  };

  async function copyReferral() {
    const code = wallet.data?.referral_code || user?.referral_code;
    if (!code) return;
    const link = `${window.location.origin}/register?ref=${code}`;
    await navigator.clipboard?.writeText(link).catch(() => {});
    toast.success(`Referral link copied (${code})`);
  }

  function inviteWhatsapp() {
    const code = wallet.data?.referral_code || user?.referral_code || "";
    const text = `Join me on CivicLens Clean India! Use my referral code ${code} at ${window.location.origin}/register?ref=${code} to report civic issues and earn Swachh Points.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  async function handleAdoptSpot(e: React.FormEvent) {
    e.preventDefault();
    if (!spotName.trim()) return;
    setBusyKey("adopt");
    try {
      const loc = await getPositionDetailed();
      await api.adoptSpot({
        name: spotName.trim(),
        address: spotAddress.trim(),
        ward: wallet.data?.ward || user?.ward,
        latitude: loc.coords?.latitude,
        longitude: loc.coords?.longitude,
      });
      toast.success("Spot adopted! Log a photo check-in for +20 pts/week.");
      setSpotName("");
      setSpotAddress("");
      setAdoptOpen(false);
      await reloadAll();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSpotCheckin(spot: AdoptedSpot) {
    let photo: File | null = null;
    try {
      photo = await pickPhoto("camera");
    } catch (e) {
      toast.error((e as Error).message);
      return;
    }
    if (!photo) return;
    setBusyKey(`spot-${spot.id}`);
    try {
      const loc = await getPositionDetailed();
      const res = await api.spotCheckin(spot.id, {
        image: photo,
        latitude: loc.coords?.latitude,
        longitude: loc.coords?.longitude,
      });
      toast.success(res.message);
      await reloadAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleJoinQuest(questId: number) {
    setBusyKey(`quest-${questId}`);
    try {
      const res = await api.joinQuest(questId);
      toast.success(res.message);
      await reloadAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePeerVerify(c: CleanupItem, approved: boolean) {
    setBusyKey(`verify-${c.id}`);
    try {
      await api.peerVerifyCleanup(c.id, approved);
      toast.success(approved ? "Approved clean-up proof" : "Flagged clean-up for review");
      await reloadAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyKey(null);
    }
  }

  const w = wallet.data;

  return (
    <>
      <PageHeader
        eyebrow="Swachh Economy"
        title="Rewards & Impact"
        subtitle="Earn verified Swachh Points, climb ward rankings, and share your impact."
        action={
          <Button
            size="sm"
            variant="soft"
            onClick={() => {
              setImpactCleanupId(undefined);
              setImpactOpen(true);
            }}
          >
            <Sparkles /> Impact Card
          </Button>
        }
      />

      {wallet.error ? (
        <ErrorState message={wallet.error} onRetry={wallet.reload} />
      ) : wallet.loading || !w ? (
        <div className="space-y-4">
          <Skeleton className="h-52 rounded-[32px]" />
          <Skeleton className="h-12 rounded-full" />
          <Skeleton className="h-64 rounded-3xl" />
        </div>
      ) : (
        <>
          {w.is_flagged && (
            <div className="mb-5 flex items-start gap-3 rounded-3xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger">
              <ShieldAlert className="mt-0.5 size-5 shrink-0" />
              <div>
                <p className="font-bold">Points temporarily suspended ({w.fraud_strikes} fraud strikes)</p>
                <p className="mt-0.5 text-xs opacity-90">
                  Repeated duplicate or invalid submissions pause rewards until reviewed by an administrator.
                </p>
              </div>
            </div>
          )}

          {/* Swachh Points Wallet Hero */}
          <div className="bg-hero relative mb-6 overflow-hidden rounded-[32px] p-6 text-white shadow-2xl shadow-teal-950/30 lg:p-8">
            <div className="bg-grid pointer-events-none absolute inset-0 text-white opacity-20" />
            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-teal-100/75">Swachh Points Wallet</p>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="font-display text-5xl font-extrabold tracking-tight tabular lg:text-6xl">
                    {w.points_balance.toLocaleString()}
                  </span>
                  <span className="text-sm font-semibold text-teal-100/80">pts available</span>
                </div>
                <p className="mt-1.5 text-xs text-teal-100/80">
                  {w.lifetime_points.toLocaleString()} lifetime pts
                  {w.held_points > 0 ? ` · ${w.held_points} pts pending verification` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="glass inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold">
                  <Award className="size-4 text-teal-200" /> {w.tier.label}
                </span>
                <span className="glass inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-xs font-semibold">
                  <Flame className="size-4 text-amber-300" /> {w.weekly_streak}w streak
                </span>
              </div>
            </div>

            <div className="relative mt-6">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-teal-50">
                <span>
                  {w.tier.next_tier_label
                    ? `${w.tier.points_to_next.toLocaleString()} pts to ${w.tier.next_tier_label}`
                    : "Top civic tier unlocked!"}
                </span>
                <span className="font-mono">{w.tier.progress_pct}%</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-black/25">
                <div
                  className="h-full rounded-full bg-white transition-all duration-700"
                  style={{ width: `${Math.max(4, w.tier.progress_pct)}%` }}
                />
              </div>
            </div>

            <div className="relative mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-xs">
              <span className="flex items-center gap-1.5 text-teal-50/90">
                <Clock className="size-3.5" />
                {w.points_expiring > 0 && w.next_expiry_at
                  ? `${w.points_expiring} pts expiring by ${new Date(w.next_expiry_at).toLocaleDateString()}`
                  : "0 pts expiring in the next 30 days"}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-black/25 px-3 py-1 font-mono font-semibold">
                  Ref: {w.referral_code}
                </span>
                <button
                  onClick={copyReferral}
                  className="glass inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold hover:bg-white/20"
                >
                  <Copy className="size-3" /> Copy invite (+25 pts)
                </button>
                <button
                  onClick={inviteWhatsapp}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-semibold text-teal-900 hover:bg-teal-50"
                >
                  <MessageCircle className="size-3" /> WhatsApp
                </button>
              </div>
            </div>
          </div>

          <div className="scrollbar-none -mx-4 mb-5 overflow-x-auto px-4 lg:mx-0 lg:px-0">
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              className="min-w-[24rem] lg:max-w-xl"
              options={[
                { value: "overview", label: "Tiers & Badges" },
                { value: "leaderboard", label: "Leaderboards" },
                { value: "quests", label: "Adopt & Quests" },
                { value: "history", label: "Ledger" },
              ]}
            />
          </div>

          {tab === "overview" && (
            <div className="space-y-5">
              {/* Earn Cheat-Sheet */}
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>How to earn Swachh Points</CardTitle>
                    <CardDescription>Verified civic actions convert directly into tier perks.</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                  {[
                    ["Valid report", "+10 pts"],
                    ["Verified clean-up", "+50–200 pts"],
                    ["Adopt-a-Spot upkeep", "+20 pts/wk"],
                    ["Refer a friend", "+25 pts"],
                    ["Join a team quest", "+15 pts"],
                  ].map(([title, pts]) => (
                    <div key={title} className="rounded-2xl bg-muted/60 px-3.5 py-3">
                      <p className="text-xs font-semibold text-muted-foreground">{title}</p>
                      <p className="mt-1 font-mono text-base font-bold text-primary">{pts}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              {/* Tiers + Badges */}
              <div className="grid gap-5 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle>Tier roadmap</CardTitle>
                      <CardDescription>Unlock tangible perks as your lifetime impact grows.</CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {w.tiers.map((t) => (
                      <div
                        key={t.key}
                        className={cn(
                          "flex items-center justify-between gap-3 rounded-2xl border p-3.5",
                          t.unlocked ? "border-primary/40 bg-primary-soft/50" : "bg-card opacity-75",
                        )}
                      >
                        <div>
                          <p className="flex items-center gap-2 text-sm font-bold">
                            {t.label}
                            {t.unlocked && <Badge tone="primary">Unlocked</Badge>}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{t.perk}</p>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-semibold text-muted-foreground">
                          {t.max_points ? `${t.min_points.toLocaleString()}–${t.max_points.toLocaleString()}` : "5,000+"}
                        </span>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle>Civic badges</CardTitle>
                      <CardDescription>Earned from verified reports, streaks & community drives.</CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-2.5 sm:grid-cols-2">
                    {w.badges.map((b) => (
                      <div
                        key={b.key}
                        className={cn(
                          "rounded-2xl border p-3.5 transition-opacity",
                          b.unlocked ? "border-success/40 bg-success-soft/40" : "bg-muted/30 opacity-60",
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold">{b.title}</span>
                          {b.unlocked ? (
                            <CheckCircle2 className="size-4 text-success" />
                          ) : (
                            <Clock className="size-4 text-muted-foreground" />
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{b.description}</p>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>

              {/* Community Peer Verification Queue */}
              {pendingCleanups.data && pendingCleanups.data.length > 0 && (
                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle>Peer verification queue</CardTitle>
                      <CardDescription>
                        High-point clean-ups (100–200 pts) require 2 peer checks or official sign-off before release.
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-3 md:grid-cols-2">
                    {pendingCleanups.data.map((c) => {
                      const canVote = user && c.user_id !== user.id && c.my_vote === null;
                      return (
                        <div key={c.id} className="rounded-2xl border bg-card p-3.5">
                          <div className="grid grid-cols-2 gap-2">
                            <div className="relative overflow-hidden rounded-xl bg-muted">
                              <img src={imageUrl(c.before_image_url)} alt="Before" className="aspect-[4/3] w-full object-cover" />
                              <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-white">BEFORE</span>
                            </div>
                            <div className="relative overflow-hidden rounded-xl bg-muted">
                              <img src={imageUrl(c.after_image_url)} alt="After" className="aspect-[4/3] w-full object-cover" />
                              <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-white">AFTER</span>
                            </div>
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold">{c.user_name} · +{c.points_awarded} pts</span>
                            <Badge tone={c.geofence_ok ? "success" : "warning"}>
                              {c.geofence_ok ? "Geofence OK" : "GPS check needed"}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {c.waste_kg_estimate > 0 ? `${c.waste_kg_estimate}kg removed · ` : ""}
                            {c.peer_approvals}/2 peer approvals · {timeAgo(c.created_at)}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {canVote ? (
                              <>
                                <Button size="sm" loading={busyKey === `verify-${c.id}`} onClick={() => handlePeerVerify(c, true)}>
                                  <Check /> Verify
                                </Button>
                                <Button size="sm" variant="outline" loading={busyKey === `verify-${c.id}`} onClick={() => handlePeerVerify(c, false)}>
                                  <XCircle /> Flag
                                </Button>
                              </>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                {c.user_id === user?.id ? "Your submission (awaiting peers)" : c.my_vote !== null ? "You voted" : ""}
                              </span>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="ml-auto"
                              onClick={() => {
                                setImpactCleanupId(c.id);
                                setImpactOpen(true);
                              }}
                            >
                              <Sparkles /> Card
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {tab === "leaderboard" && (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-3">
                <Segmented<LbLevel>
                  size="sm"
                  value={level}
                  onChange={setLevel}
                  options={[
                    { value: "ward", label: "Ward" },
                    { value: "city", label: "City" },
                    { value: "state", label: "State" },
                    { value: "national", label: "National" },
                  ]}
                />
                <Segmented<LbCadence>
                  size="sm"
                  value={cadence}
                  onChange={setCadence}
                  options={[
                    { value: "weekly", label: "Weekly reset" },
                    { value: "monthly", label: "Monthly reset" },
                  ]}
                />
                <div className="scrollbar-none overflow-x-auto">
                  <Segmented<LbSegment>
                    size="sm"
                    value={segment}
                    onChange={setSegment}
                    className="min-w-[20rem]"
                    options={[
                      { value: "all", label: "All" },
                      { value: "individual", label: "Citizens" },
                      { value: "school", label: "School" },
                      { value: "company", label: "Company" },
                      { value: "rwa", label: "RWA" },
                    ]}
                  />
                </div>
              </div>

              {lb.error ? (
                <ErrorState message={lb.error} onRetry={lb.reload} />
              ) : lb.loading || !lb.data ? (
                <Skeleton className="h-72 rounded-3xl" />
              ) : (
                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <Trophy className="size-4 text-primary" /> {lb.data.location} · {lb.data.cadence === "weekly" ? "This Week" : "This Month"}
                      </CardTitle>
                      <CardDescription>
                        {lb.data.my_rank ? `Your rank: #${lb.data.my_rank} (${lb.data.my_points} pts)` : "Earn points in this window to appear on the board."}
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {lb.data.items.length === 0 ? (
                      <EmptyState title="No rankings yet" description="Be the first in this segment to earn Swachh Points." />
                    ) : (
                      lb.data.items.map((row) => (
                        <div
                          key={row.user_id}
                          className={cn(
                            "flex items-center justify-between gap-3 rounded-2xl px-4 py-3",
                            row.is_me ? "border border-primary/40 bg-primary-soft/60" : "bg-muted/40",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={cn(
                                "grid size-8 shrink-0 place-items-center rounded-full font-mono text-xs font-bold",
                                row.rank === 1
                                  ? "bg-amber-400 text-amber-950"
                                  : row.rank === 2
                                    ? "bg-slate-300 text-slate-900"
                                    : row.rank === 3
                                      ? "bg-amber-700 text-white"
                                      : "bg-card text-muted-foreground",
                              )}
                            >
                              #{row.rank}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold">
                                {row.display_name} {row.is_me && <span className="text-primary">(You)</span>}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {row.tier_label} · {row.ward}, {row.city} · <span className="uppercase">{row.segment}</span>
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-sm font-bold text-primary tabular">{row.points} pts</span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {tab === "quests" && (
            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle className="flex items-center gap-2"><MapPin className="size-4 text-primary" /> Adopt-a-Spot (+20 pts/wk)</CardTitle>
                    <CardDescription>Adopt a street corner or bus stop and upload weekly upkeep photos.</CardDescription>
                  </div>
                  <Button size="sm" onClick={() => setAdoptOpen(true)}>Adopt spot</Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {spots.loading ? (
                    <Skeleton className="h-32 rounded-2xl" />
                  ) : !spots.data?.length ? (
                    <EmptyState title="No adopted spots yet" description="Adopt a local spot near you to earn +20 Swachh Points every week." />
                  ) : (
                    spots.data.map((s) => (
                      <div key={s.id} className="rounded-2xl border bg-card p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold">{s.name}</p>
                            <p className="text-xs text-muted-foreground">{s.address || s.ward} · {s.checkin_count} check-ins</p>
                          </div>
                          <Badge tone={s.can_earn_this_week ? "success" : "neutral"}>
                            {s.can_earn_this_week ? "+20 pts ready" : "Done this week"}
                          </Badge>
                        </div>
                        <Button
                          size="sm"
                          variant={s.can_earn_this_week ? "default" : "outline"}
                          className="mt-3 w-full"
                          loading={busyKey === `spot-${s.id}`}
                          onClick={() => handleSpotCheckin(s)}
                        >
                          <Camera /> Log upkeep photo
                        </Button>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div>
                    <CardTitle className="flex items-center gap-2"><Users className="size-4 text-primary" /> Team Quests (+15 pts)</CardTitle>
                    <CardDescription>Join ward-level drives and unlock campaign hashtags.</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {quests.loading ? (
                    <Skeleton className="h-32 rounded-2xl" />
                  ) : !quests.data?.length ? (
                    <EmptyState title="No active quests" description="Check back soon for weekend clean-up quests." />
                  ) : (
                    quests.data.map((q) => (
                      <div key={q.id} className="rounded-2xl border bg-card p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold">{q.title}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground">{q.description}</p>
                          </div>
                          <Badge tone="primary">{q.hashtag}</Badge>
                        </div>
                        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                          <span>{q.ward}, {q.city}</span>
                          <span className="font-mono">{q.member_count}/{q.target_members} joined</span>
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.min(100, Math.round((q.member_count / Math.max(q.target_members, 1)) * 100))}%` }}
                          />
                        </div>
                        <Button
                          size="sm"
                          variant={q.joined ? "soft" : "default"}
                          disabled={q.joined}
                          loading={busyKey === `quest-${q.id}`}
                          className="mt-3 w-full"
                          onClick={() => handleJoinQuest(q.id)}
                        >
                          {q.joined ? <><Check /> Joined (+{q.reward_points} pts)</> : `Join quest (+${q.reward_points} pts)`}
                        </Button>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {tab === "history" && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Points ledger</CardTitle>
                  <CardDescription>Auditable history of earned, pending, reversed & expiring Swachh Points.</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {w.recent_ledger.length === 0 ? (
                  <EmptyState title="No transactions yet" description="Submit a civic report or join a quest to start earning." />
                ) : (
                  w.recent_ledger.map((e) => (
                    <div key={e.id} className="flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3">
                      <div className="min-w-0">
                        <p className={cn("truncate text-sm font-semibold", e.status === "reversed" && "line-through opacity-60")}>
                          {e.description}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>{timeAgo(e.created_at)}</span>
                          <Badge tone={e.status === "posted" ? "success" : e.status === "held" ? "warning" : "danger"}>
                            {e.status}
                          </Badge>
                          {e.expires_at && e.status === "posted" && e.delta > 0 && (
                            <span>Expires {new Date(e.expires_at).toLocaleDateString()}</span>
                          )}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 font-mono text-sm font-bold tabular",
                          e.delta > 0 && e.status !== "reversed" ? "text-success" : "text-danger",
                        )}
                      >
                        {e.delta > 0 ? `+${e.delta}` : e.delta}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}

      <Sheet
        open={adoptOpen}
        onOpenChange={setAdoptOpen}
        title="Adopt a Spot"
        description="Commit to keeping a neighborhood spot clean and earn +20 Swachh Points every week."
      >
        <form onSubmit={handleAdoptSpot} className="space-y-4">
          <div>
            <Label htmlFor="spot-name">Spot name</Label>
            <Input
              id="spot-name"
              required
              minLength={2}
              value={spotName}
              onChange={(e) => setSpotName(e.target.value)}
              placeholder="e.g. Sector 14 Bus Stop"
            />
          </div>
          <div>
            <Label htmlFor="spot-addr">Landmark / address</Label>
            <Input
              id="spot-addr"
              value={spotAddress}
              onChange={(e) => setSpotAddress(e.target.value)}
              placeholder="Opposite Central Park Gate"
            />
          </div>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <AlertTriangle className="size-3.5 text-warning" /> Your current GPS coordinates will be saved for weekly 250m geofence checks.
          </p>
          <Button type="submit" size="lg" className="w-full" loading={busyKey === "adopt"}>
            Adopt this spot
          </Button>
        </form>
      </Sheet>

      <ImpactCardSheet open={impactOpen} onOpenChange={setImpactOpen} cleanupId={impactCleanupId} />
    </>
  );
}
