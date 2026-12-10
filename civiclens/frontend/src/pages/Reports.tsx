import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, Loader2, Search, SearchX } from "lucide-react";
import { PageHeader } from "@/components/layout/AppShell";
import { ReportCard } from "@/components/ReportCard";
import { EmptyState, ErrorState, ReportCardSkeleton } from "@/components/States";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { api } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import type { ReportBrief, Status } from "@/lib/types";

type Scope = "mine" | "all";
type Filter = "all" | "open" | "resolved" | "overdue";
const PAGE = 12;

export function ReportsPage() {
  const navigate = useNavigate();
  const [scope, setScope] = useState<Scope>("mine");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q, 350);

  const [items, setItems] = useState<ReportBrief[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const query = (offset: number) => ({
    scope,
    q: debouncedQ || undefined,
    status: (filter === "resolved" ? "resolved" : "") as Status | "",
    overdue: filter === "overdue",
    open: filter === "open",
    limit: PAGE,
    offset,
  });

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api
      .reports(query(0))
      .then((r) => {
        if (!live) return;
        setItems(r.items);
        setTotal(r.total);
      })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, filter, debouncedQ, tick]);

  async function loadMore() {
    setMore(true);
    try {
      const r = await api.reports(query(items.length));
      setItems((prev) => [...prev, ...r.items]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMore(false);
    }
  }

  return (
    <>
      <PageHeader eyebrow="Tracker" title="Reports" subtitle={scope === "mine" ? "Everything you've reported." : "Issues reported by people around you."} />
      <div className="space-y-3">
        <Segmented<Scope> value={scope} onChange={setScope} options={[{ value: "mine", label: "Mine" }, { value: "all", label: "Community" }]} className="max-w-xs" />
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by place or reference" className="pl-11" aria-label="Search reports" />
        </div>
        <div className="scrollbar-none -mx-4 overflow-x-auto px-4">
          <Segmented<Filter>
            size="sm"
            value={filter}
            onChange={setFilter}
            className="min-w-[22rem]"
            options={[
              { value: "all", label: "All" },
              { value: "open", label: "Open" },
              { value: "overdue", label: "Overdue" },
              { value: "resolved", label: "Resolved" },
            ]}
          />
        </div>
      </div>

      <div className="mt-5">
        {error ? (
          <ErrorState message={error} onRetry={() => setTick((t) => t + 1)} />
        ) : loading ? (
          <div className="grid gap-3 lg:grid-cols-2">{Array.from({ length: 5 }).map((_, i) => <ReportCardSkeleton key={i} />)}</div>
        ) : items.length === 0 ? (
          debouncedQ || filter !== "all" ? (
            <EmptyState icon={SearchX} title="Nothing matches" description="Try a different search or filter." action={<Button variant="outline" size="sm" onClick={() => { setQ(""); setFilter("all"); }}>Clear filters</Button>} />
          ) : (
            <EmptyState icon={Camera} title={scope === "mine" ? "You haven't reported anything yet" : "No community reports yet"} description="Spot a problem? A photo is all it takes." action={<Button onClick={() => navigate("/report")}><Camera /> Report an issue</Button>} />
          )
        ) : (
          <>
            <div className="grid gap-3 lg:grid-cols-2">{items.map((r, i) => <ReportCard key={r.id} report={r} index={i} />)}</div>
            {items.length < total && (
              <div className="mt-5 flex justify-center">
                <Button variant="outline" onClick={loadMore} disabled={more}>
                  {more && <Loader2 className="animate-spin" />} Load more ({total - items.length})
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
