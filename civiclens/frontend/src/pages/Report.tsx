import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Bot, Building2, Camera, Check, ChevronLeft, ImagePlus, Loader2, LocateFixed, MapPin, RotateCcw, Send, Sparkles, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ConfidenceRing } from "@/components/ConfidenceRing";
import { EmptyState } from "@/components/States";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/hooks";
import { getPosition, pickPhoto, type Coords } from "@/lib/native";
import { categoryIcon, cn } from "@/lib/utils";
import type { ClassifyResult, ReportDetail } from "@/lib/types";

type Step = "capture" | "analyzing" | "review" | "done";
const STEP_ORDER: Step[] = ["capture", "analyzing", "review", "done"];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ANALYSIS_STEPS = ["Uploading photo", "Looking for the issue", "Finding the responsible department"];

function Stepper({ step }: { step: Step }) {
  const idx = STEP_ORDER.indexOf(step);
  return (
    <div className="flex items-center gap-1.5" aria-label={`Step ${Math.min(idx + 1, 3)} of 3`}>
      {["Capture", "Analyse", "Confirm"].map((label, i) => (
        <div key={label} className="flex items-center gap-1.5">
          <span className={cn("h-1.5 rounded-full transition-all duration-300", i <= Math.min(idx, 2) ? "w-8 bg-primary" : "w-4 bg-border")} />
        </div>
      ))}
    </div>
  );
}

export function ReportPage() {
  const navigate = useNavigate();
  const cats = useAsync(() => api.categories(), []);
  const [step, setStep] = useState<Step>("capture");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [result, setResult] = useState<ClassifyResult | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [coords, setCoords] = useState<Coords | null>(null);
  const [locState, setLocState] = useState<"idle" | "loading" | "ok" | "denied">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<ReportDetail | null>(null);
  const [phase, setPhase] = useState(0);
  const urlRef = useRef<string | null>(null);

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const locate = useCallback(async () => {
    setLocState("loading");
    const pos = await getPosition();
    setCoords(pos);
    setLocState(pos ? "ok" : "denied");
  }, []);

  // Cycle the analysis captions while the request is in flight.
  useEffect(() => {
    if (step !== "analyzing") return;
    setPhase(0);
    const t = setInterval(() => setPhase((p) => Math.min(p + 1, ANALYSIS_STEPS.length - 1)), 900);
    return () => clearInterval(t);
  }, [step]);

  async function capture(source: "camera" | "gallery") {
    let picked: File | null = null;
    try {
      picked = await pickPhoto(source);
    } catch (e) {
      toast.error("Couldn't open the camera", { description: (e as Error).message });
      return;
    }
    if (!picked) return;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(picked);
    setFile(picked);
    setPreview(urlRef.current);
    setStep("analyzing");
    void locate();
    try {
      const [res] = await Promise.all([api.classify(picked), wait(1900)]);
      setResult(res);
      setChosen(res.model_ready && res.top.key !== "other" ? res.top.key : null);
      setStep("review");
    } catch (e) {
      toast.error("Analysis failed", { description: (e as Error).message });
      setStep("capture");
    }
  }

  const chosenCat = useMemo(() => cats.data?.find((c) => c.key === chosen) ?? null, [cats.data, chosen]);

  async function submit() {
    if (!file || !chosen) return;
    setSubmitting(true);
    try {
      const r = await api.createReport({
        image: file,
        category_key: chosen,
        description: description.trim(),
        address: address.trim(),
        latitude: coords?.latitude,
        longitude: coords?.longitude,
      });
      setCreated(r);
      setStep("done");
    } catch (e) {
      toast.error("Couldn't submit your report", { description: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setStep("capture");
    setFile(null);
    setPreview(null);
    setResult(null);
    setChosen(null);
    setDescription("");
    setAddress("");
    setCreated(null);
  }

  const showBack = step === "capture" || step === "review";

  return (
    <div className="mx-auto max-w-xl lg:py-2">
      <div className="mb-5 flex items-center justify-between">
        {showBack ? (
          <button
            onClick={() => (step === "review" ? reset() : navigate(-1))}
            className="-ml-2 flex h-10 items-center gap-1 rounded-full px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="size-5" /> {step === "review" ? "Retake" : "Back"}
          </button>
        ) : (
          <span className="h-10" />
        )}
        <Stepper step={step} />
        <span className="w-16" />
      </div>

      <AnimatePresence mode="wait">
        {step === "capture" && (
          <motion.div key="capture" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
            <h1 className="font-display text-[28px] font-bold leading-tight">Report an issue</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">Take a clear photo. We'll work out what it is and who should fix it.</p>

            <div className="relative mt-6 grid aspect-[4/5] place-items-center overflow-hidden rounded-3xl border bg-muted/60 sm:aspect-[4/3]">
              {(["left-5 top-5 border-l-2 border-t-2 rounded-tl-xl", "right-5 top-5 border-r-2 border-t-2 rounded-tr-xl", "left-5 bottom-5 border-l-2 border-b-2 rounded-bl-xl", "right-5 bottom-5 border-r-2 border-b-2 rounded-br-xl"]).map((c) => (
                <span key={c} className={cn("absolute size-9 border-primary/70", c)} />
              ))}
              <div className="flex flex-col items-center px-8 text-center">
                <motion.div animate={{ scale: [1, 1.06, 1] }} transition={{ repeat: Infinity, duration: 2.6 }} className="mb-4 grid size-16 place-items-center rounded-full bg-primary-soft text-primary">
                  <Camera className="size-7" />
                </motion.div>
                <p className="font-display text-lg font-semibold">Frame the problem</p>
                <ul className="mt-2 space-y-1 text-[13px] text-muted-foreground">
                  <li>Stand a few steps back so the surroundings show</li>
                  <li>One issue per photo works best</li>
                </ul>
              </div>
            </div>

            <div className="mt-5 grid gap-3">
              <Button size="lg" onClick={() => capture("camera")}>
                <Camera /> Take photo
              </Button>
              <Button size="lg" variant="outline" onClick={() => capture("gallery")}>
                <ImagePlus /> Choose from gallery
              </Button>
            </div>
          </motion.div>
        )}

        {step === "analyzing" && preview && (
          <motion.div key="analyzing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="relative aspect-[4/5] overflow-hidden rounded-3xl border bg-muted sm:aspect-[4/3]">
              <img src={preview} alt="Your photo" className="size-full object-cover" />
              <div className="absolute inset-0 bg-black/30" />
              <div className="animate-scan absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-transparent via-primary/45 to-transparent" />
              <div className="absolute inset-x-4 bottom-4 rounded-2xl bg-black/60 p-4 text-white backdrop-blur-md">
                <div className="flex items-center gap-3">
                  <Loader2 className="size-5 animate-spin" />
                  <AnimatePresence mode="wait">
                    <motion.p key={phase} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="text-sm font-medium">
                      {ANALYSIS_STEPS[phase]}…
                    </motion.p>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {step === "review" && preview && result && (
          <motion.div key="review" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-5">
            <div className="flex gap-4">
              <img src={preview} alt="Your photo" className="size-24 shrink-0 rounded-2xl border object-cover" />
              <div className="min-w-0 flex-1 self-center">
                <h1 className="font-display text-2xl font-bold leading-tight">Confirm details</h1>
                <p className="mt-1 text-sm text-muted-foreground">Check what we found, then submit.</p>
              </div>
            </div>

            {/* AI result */}
            {result.model_ready ? (
              <Card className="p-4">
                <div className="flex items-center gap-4">
                  <ConfidenceRing value={result.top.confidence} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      <Sparkles className="size-3.5 text-primary" /> AI detected
                    </p>
                    <p className="mt-0.5 font-display text-lg font-semibold leading-tight">{result.top.label}</p>
                    <p className="mt-1 text-[13px] text-muted-foreground">{result.message}</p>
                  </div>
                </div>
                {result.alternatives.length > 0 && result.top.confidence < 0.85 && (
                  <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t pt-3 text-xs text-muted-foreground">
                    <span>Could also be:</span>
                    {result.alternatives.slice(0, 2).map((a) => (
                      <button key={a.key} onClick={() => setChosen(a.key)} className="rounded-full bg-muted px-2.5 py-1 font-medium text-foreground hover:bg-primary-soft hover:text-primary">
                        {a.label} · {Math.round(a.confidence * 100)}%
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            ) : (
              <div role="status" className="flex gap-3 rounded-2xl border border-warning/30 bg-warning-soft/60 p-4">
                <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" />
                <div>
                  <p className="text-sm font-semibold">AI model isn't trained yet</p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">Pick the issue type yourself below. Once the model is trained (see <code className="rounded bg-muted px-1">ml/README.md</code>) this step becomes automatic.</p>
                </div>
              </div>
            )}

            {/* Category picker */}
            <div>
              <Label>Issue type</Label>
              {cats.loading ? (
                <div className="grid grid-cols-2 gap-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-muted" />)}</div>
              ) : cats.error ? (
                <EmptyState title="Couldn't load issue types" description={cats.error} action={<Button variant="outline" size="sm" onClick={cats.reload}><RotateCcw /> Retry</Button>} />
              ) : (
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Issue type">
                  {cats.data?.map((c) => {
                    const Icon = categoryIcon(c.key);
                    const on = c.key === chosen;
                    return (
                      <button
                        key={c.key}
                        role="radio"
                        aria-checked={on}
                        onClick={() => setChosen(c.key)}
                        className={cn("relative flex items-center gap-2.5 rounded-xl border px-3 py-3 text-left text-[13px] font-medium leading-tight transition-all", on ? "border-primary bg-primary-soft text-primary ring-2 ring-primary/20" : "bg-card hover:border-primary/40")}
                      >
                        <Icon className="size-[18px] shrink-0" />
                        <span className="flex-1">{c.label}</span>
                        {on && <Check className="size-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Routing preview */}
            <AnimatePresence>
              {chosenCat && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                  <div className="flex items-center gap-3 rounded-2xl bg-muted/70 p-3.5">
                    <span className="grid size-10 place-items-center rounded-xl bg-card text-primary ring-1 ring-border"><Building2 className="size-[18px]" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-muted-foreground">Will be sent to</p>
                      <p className="truncate text-sm font-semibold">{chosenCat.department.name}</p>
                    </div>
                    <Badge tone="primary">{chosenCat.department.sla_hours}h SLA</Badge>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Location */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <Label className="mb-0">Location</Label>
                <button onClick={locate} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  <LocateFixed className="size-3.5" /> {locState === "ok" ? "Refresh" : "Use my location"}
                </button>
              </div>
              <div className={cn("mb-2 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[13px]", locState === "ok" ? "bg-success-soft text-success" : "bg-muted text-muted-foreground")}>
                {locState === "loading" ? <Loader2 className="size-4 animate-spin" /> : <MapPin className="size-4" />}
                {locState === "loading" && "Finding your location…"}
                {locState === "ok" && coords && `GPS attached · ${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`}
                {locState === "denied" && "Location unavailable — add a landmark below"}
                {locState === "idle" && "Location not attached"}
              </div>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Landmark or street (e.g. MG Road, near the park)" maxLength={255} aria-label="Landmark or street" />
            </div>

            <div>
              <Label htmlFor="desc">Details <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Textarea id="desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="Anything that helps the team — size, how long it's been there, safety risk…" />
              <p className="mt-1 text-right text-xs text-muted-foreground tabular">{description.length}/1000</p>
            </div>

            <Button size="lg" className="w-full" onClick={submit} loading={submitting} disabled={!chosen}>
              <Send /> Submit report
            </Button>
            {!chosen && <p className="-mt-2 text-center text-xs text-muted-foreground">Choose an issue type to continue</p>}
          </motion.div>
        )}

        {step === "done" && created && (
          <motion.div key="done" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center pt-6 text-center">
            <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }} className="grid size-20 place-items-center rounded-full bg-success-soft text-success">
              <Check className="size-10" strokeWidth={2.6} />
            </motion.div>
            <h1 className="mt-6 font-display text-[28px] font-bold leading-tight">Report submitted</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">Reference <span className="font-semibold text-foreground tabular">{created.reference}</span></p>

            <Card className="mt-7 w-full divide-y text-left">
              <div className="flex items-center gap-3 p-4">
                <Bot className="size-5 text-primary" />
                <div className="min-w-0"><p className="text-xs text-muted-foreground">Issue</p><p className="truncate text-sm font-medium">{created.category.label}</p></div>
              </div>
              <div className="flex items-center gap-3 p-4">
                <Building2 className="size-5 text-primary" />
                <div className="min-w-0"><p className="text-xs text-muted-foreground">Routed to</p><p className="truncate text-sm font-medium">{created.department.name}</p></div>
              </div>
              <div className="flex items-center gap-3 p-4">
                <ArrowRight className="size-5 text-primary" />
                <div className="min-w-0"><p className="text-xs text-muted-foreground">If unresolved</p><p className="text-sm font-medium">Escalates to the Department Head after {created.department.sla_hours}h</p></div>
              </div>
            </Card>

            <div className="mt-6 grid w-full gap-3">
              <Button size="lg" onClick={() => navigate(`/reports/${created.id}`, { replace: true })}>Track this report</Button>
              <Button size="lg" variant="outline" onClick={reset}><Camera /> Report another</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
