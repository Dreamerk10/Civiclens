import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Award, Bot, Building2, Camera, Check, ChevronLeft, ImagePlus, Loader2, LocateFixed, MapPin, RotateCcw, Send, Share2, Sparkles, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ConfidenceRing } from "@/components/ConfidenceRing";
import { ImpactCardSheet } from "@/components/ImpactCardSheet";
import { EmptyState } from "@/components/States";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/hooks";
import { getPositionDetailed, haversineMeters, pickPhoto, reverseGeocode, watchPosition, type Coords } from "@/lib/native";
import { categoryIcon, categoryTint, cn } from "@/lib/utils";
import type { ClassifyResult, ReportDetail } from "@/lib/types";

type Step = "capture" | "analyzing" | "review" | "done";
const STEP_ORDER: Step[] = ["capture", "analyzing", "review", "done"];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ANALYSIS_STEPS = ["Uploading photo", "Looking for the issue", "Finding the responsible department"];

function Stepper({ step }: { step: Step }) {
  const idx = Math.min(STEP_ORDER.indexOf(step), 2);
  const labels = ["Capture", "Analyse", "Confirm"];
  return (
    <div className="flex items-center gap-1.5" aria-label={`Step ${idx + 1} of 3`}>
      {labels.map((label, i) => (
        <div key={label} className="flex items-center gap-1.5">
          <span className={cn("h-1.5 rounded-full transition-all duration-500", i < idx ? "w-4 bg-foreground" : i === idx ? "w-9 bg-signal" : "w-4 bg-border")} />
        </div>
      ))}
    </div>
  );
}

const CORNERS = [
  "left-4 top-4 border-l-[3px] border-t-[3px] rounded-tl-2xl",
  "right-4 top-4 border-r-[3px] border-t-[3px] rounded-tr-2xl",
  "left-4 bottom-4 border-l-[3px] border-b-[3px] rounded-bl-2xl",
  "right-4 bottom-4 border-r-[3px] border-b-[3px] rounded-br-2xl",
];

const CORNERS_SM = [
  "left-4 top-4 border-l-2 border-t-2 rounded-tl-lg",
  "right-4 top-4 border-r-2 border-t-2 rounded-tr-lg",
  "left-4 bottom-4 border-l-2 border-b-2 rounded-bl-lg",
  "right-4 bottom-4 border-r-2 border-b-2 rounded-br-lg",
];

function Brackets({ small }: { small?: boolean }) {
  return (
    <>
      {(small ? CORNERS_SM : CORNERS).map((c) => (
        <span key={c} className={cn("pointer-events-none absolute border-signal", small ? "size-6" : "size-10", c)} />
      ))}
    </>
  );
}

function Burst() {
  const bits = useMemo(
    () =>
      Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2 + (i % 3) * 0.18;
        const d = 80 + ((i * 37) % 70);
        return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: (i * 53) % 360, c: i % 3 === 0 ? "bg-signal" : i % 3 === 1 ? "bg-foreground" : "bg-muted-foreground", w: 5 + (i % 3) * 2 };
      }),
    [],
  );
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
      {bits.map((b, i) => (
        <motion.span
          key={i}
          className={cn("absolute rounded-[2px]", b.c)}
          style={{ width: b.w, height: b.w * 1.7 }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 1 }}
          animate={{ x: b.x, y: b.y, opacity: 0, rotate: b.r, scale: 0.6 }}
          transition={{ duration: 1.15, ease: [0.16, 1, 0.3, 1], delay: 0.08 }}
        />
      ))}
    </div>
  );
}

export function ReportPage() {
  const navigate = useNavigate();
  const preset = (useLocation().state as { category?: string } | null)?.category ?? null;
  const cats = useAsync(() => api.categories(), []);
  const [step, setStep] = useState<Step>("capture");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [result, setResult] = useState<ClassifyResult | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [coords, setCoords] = useState<Coords | null>(null);
  const [locState, setLocState] = useState<"idle" | "loading" | "ok" | "denied" | "disabled" | "unavailable">("idle");
  const [geocoding, setGeocoding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<ReportDetail | null>(null);
  const [impactOpen, setImpactOpen] = useState(false);
  const [phase, setPhase] = useState(0);
  const urlRef = useRef<string | null>(null);

  const stopWatchRef = useRef<(() => void) | null>(null);
  const addressTouchedRef = useRef(false);
  const lastGeoRef = useRef<Coords | null>(null);
  const coordsRef = useRef<Coords | null>(null);
  coordsRef.current = coords;

  const stopWatching = useCallback(() => {
    stopWatchRef.current?.();
    stopWatchRef.current = null;
  }, []);

  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    stopWatching();
  }, [stopWatching]);

  // Stop live GPS tracking once the report is submitted.
  useEffect(() => {
    if (step === "done") stopWatching();
  }, [step, stopWatching]);

  const maybeGeocode = useCallback(async (pos: Coords) => {
    if (addressTouchedRef.current) return;
    const prev = lastGeoRef.current;
    const movedEnough = !prev || haversineMeters(prev, pos) >= 30;
    const muchMoreAccurate =
      prev?.accuracy != null && pos.accuracy != null && prev.accuracy > 80 && pos.accuracy <= 30;
    if (!movedEnough && !muchMoreAccurate) return;
    lastGeoRef.current = pos;
    setGeocoding(true);
    try {
      const place = await reverseGeocode(pos.latitude, pos.longitude);
      if (place && !addressTouchedRef.current) setAddress(place);
    } finally {
      setGeocoding(false);
    }
  }, []);

  const locate = useCallback(async () => {
    setLocState("loading");
    const res = await getPositionDetailed();
    if (res.coords) {
      const pos = res.coords;
      setCoords(pos);
      setLocState("ok");
      void maybeGeocode(pos);
      stopWatching();
      stopWatchRef.current = watchPosition((live) => {
        const cur = coordsRef.current;
        // Ignore sudden coarse cell-tower jumps when we already have a sharp GPS fix.
        if (cur?.accuracy != null && cur.accuracy <= 25 && live.accuracy != null && live.accuracy > Math.max(cur.accuracy * 3, 60)) {
          return;
        }
        setCoords(live);
        setLocState("ok");
        void maybeGeocode(live);
      });
    } else {
      setCoords(null);
      setLocState(res.reason);
    }
  }, [maybeGeocode, stopWatching]);

  // Request location permission & resolve place name automatically when opening the report flow.
  useEffect(() => {
    void locate();
  }, [locate]);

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
    if (locState !== "ok") void locate();
    try {
      const [res] = await Promise.all([api.classify(picked), wait(1900)]);
      setResult(res);
      setChosen(res.model_ready && res.top.key !== "other" ? res.top.key : preset);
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
    stopWatching();
    addressTouchedRef.current = false;
    lastGeoRef.current = null;
    setStep("capture");
    setFile(null);
    setPreview(null);
    setResult(null);
    setChosen(null);
    setDescription("");
    setAddress("");
    setCoords(null);
    setLocState("idle");
    setCreated(null);
    setImpactOpen(false);
  }

  const showBack = step === "capture" || step === "review";

  return (
    <div className="mx-auto max-w-xl px-1 lg:py-2">
      <div className="mb-5 flex items-center justify-between">
        {showBack ? (
          <button
            onClick={() => (step === "review" ? reset() : navigate(-1))}
            className="flex h-10 items-center gap-1 rounded-full border bg-card py-0 pl-2.5 pr-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            <ChevronLeft className="size-[18px]" /> {step === "review" ? "Retake" : "Back"}
          </button>
        ) : (
          <span className="h-10" />
        )}
        <Stepper step={step} />
        <span className="w-20" />
      </div>

      <AnimatePresence mode="wait">
        {step === "capture" && (
          <motion.div key="capture" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
            <p className="eyebrow mb-2 flex items-center gap-2"><span className="size-1.5 rounded-full bg-signal" /> Step 1 of 3</p>
            <h1 className="font-display text-[40px] font-extrabold leading-[0.95] tracking-tight">Frame the problem.</h1>
            <p className="mt-2.5 text-[15px] text-muted-foreground">Stand a few steps back so the surroundings show. One issue per photo works best.</p>

            {/* Always-dark viewfinder stage */}
            <div className="relative mt-6 aspect-[4/5] overflow-hidden rounded-[32px] bg-[#03100e] text-white sm:aspect-[4/3]">
              <div className="bg-dots absolute inset-0 opacity-40" />
              {/* rule of thirds */}
              <span className="absolute inset-y-0 left-1/3 w-px bg-white/10" />
              <span className="absolute inset-y-0 left-2/3 w-px bg-white/10" />
              <span className="absolute inset-x-0 top-1/3 h-px bg-white/10" />
              <span className="absolute inset-x-0 top-2/3 h-px bg-white/10" />
              <Brackets />
              <div className="absolute inset-0 grid place-items-center">
                <span className="relative grid size-24 place-items-center">
                  <span className="absolute inset-0 animate-ping rounded-full border border-signal/50 [animation-duration:2.6s]" />
                  <span className="absolute inset-4 rounded-full border border-white/25" />
                  <span className="size-2.5 rounded-full bg-signal" />
                </span>
              </div>
              <span className="absolute left-1/2 top-7 flex -translate-x-1/2 items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] backdrop-blur">
                <span className="size-1.5 animate-pulse rounded-full bg-signal" /> AI ready
              </span>
              <span className="absolute inset-x-14 bottom-7 text-center font-mono text-[10px] uppercase leading-relaxed tracking-[0.12em] text-white/45">Potholes · Garbage · Leaks · Lights · Trees · Graffiti</span>
            </div>

            {/* Shutter row */}
            <div className="mt-7 grid grid-cols-3 items-center">
              <button onClick={() => capture("gallery")} className="justify-self-start">
                <span className="grid size-14 place-items-center rounded-full border bg-card transition-colors hover:bg-muted" aria-label="Choose from gallery"><ImagePlus className="size-[22px]" /></span>
              </button>
              <motion.button
                whileTap={{ scale: 0.92 }}
                onClick={() => capture("camera")}
                aria-label="Take photo"
                className="grid size-[88px] place-items-center justify-self-center rounded-full border-[3px] border-primary/50 p-[5px]"
              >
                <span className="bg-hero grid size-full place-items-center rounded-full text-white glow-signal">
                  <Camera className="size-8" strokeWidth={2.2} />
                </span>
              </motion.button>
              <span className="eyebrow justify-self-end text-right !text-[10px]">Tap to<br />capture</span>
            </div>
          </motion.div>
        )}

        {step === "analyzing" && preview && (
          <motion.div key="analyzing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <p className="eyebrow mb-2 flex items-center gap-2"><span className="size-1.5 animate-pulse rounded-full bg-signal" /> Analysing</p>
            <h1 className="font-display text-[40px] font-extrabold leading-[0.95] tracking-tight">Reading the scene…</h1>
            <div className="relative mt-6 aspect-[4/5] overflow-hidden rounded-[32px] bg-[#03100e] sm:aspect-[4/3]">
              <img src={preview} alt="Your photo" className="size-full object-cover" />
              <div className="absolute inset-0 bg-black/40" />
              <div className="bg-grid absolute inset-0 text-signal opacity-25" />
              <div className="animate-scan absolute inset-x-0 h-28 border-b-2 border-signal bg-gradient-to-b from-transparent to-signal/35" />
              <Brackets />
              <div className="absolute inset-x-7 bottom-7 rounded-3xl bg-black/65 p-4 text-white backdrop-blur-xl">
                <ul className="space-y-2.5">
                  {ANALYSIS_STEPS.map((label, i) => (
                    <li key={label} className={cn("flex items-center gap-3 font-mono text-[12px] uppercase tracking-[0.08em] transition-opacity", i > phase ? "opacity-35" : "opacity-100")}>
                      {i < phase ? (
                        <span className="grid size-5 place-items-center rounded-full bg-signal text-signal-foreground"><Check className="size-3" strokeWidth={3.5} /></span>
                      ) : i === phase ? (
                        <Loader2 className="size-5 animate-spin text-signal" />
                      ) : (
                        <span className="size-5 rounded-full border border-white/30" />
                      )}
                      {label}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </motion.div>
        )}

        {step === "review" && preview && result && (
          <motion.div key="review" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-6">
            <div>
              <p className="eyebrow mb-2 flex items-center gap-2"><span className="size-1.5 rounded-full bg-signal" /> Step 3 of 3</p>
              <h1 className="font-display text-[40px] font-extrabold leading-[0.95] tracking-tight">Confirm details.</h1>
            </div>

            <div className="relative aspect-[16/10] overflow-hidden rounded-[28px] bg-muted">
              <img src={preview} alt="Your photo" className="size-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
              <Brackets small />
              {result.model_ready && (
                <motion.span initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="glass absolute bottom-5 left-5 flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-white">
                  <Sparkles className="size-3.5" /> {result.top.label} · {Math.round(result.top.confidence * 100)}%
                </motion.span>
              )}
            </div>

            {/* AI result */}
            {result.model_ready ? (
              <Card className="p-5">
                <div className="flex items-center gap-4">
                  <ConfidenceRing value={result.top.confidence} />
                  <div className="min-w-0 flex-1">
                    <p className="eyebrow flex items-center gap-1.5">
                      <Sparkles className="size-3.5 text-foreground" /> AI detected
                    </p>
                    <p className="mt-1 font-display text-2xl font-extrabold leading-tight">{result.top.label}</p>
                    <p className="mt-1 text-[13px] text-muted-foreground">{result.message}</p>
                  </div>
                </div>
                {result.alternatives.length > 0 && result.top.confidence < 0.85 && (
                  <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t pt-4 text-xs text-muted-foreground">
                    <span>Could also be:</span>
                    {result.alternatives.slice(0, 2).map((a) => (
                      <button key={a.key} onClick={() => setChosen(a.key)} className="rounded-full border px-3 py-1 font-semibold text-foreground transition-colors hover:bg-signal hover:text-signal-foreground">
                        {a.label} · {Math.round(a.confidence * 100)}%
                      </button>
                    ))}
                  </div>
                )}
              </Card>
            ) : (
              <div role="status" className="flex gap-3 rounded-3xl border border-warning/30 bg-warning-soft/60 p-4">
                <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" />
                <div>
                  <p className="text-sm font-bold">AI model isn't trained yet</p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">Pick the issue type yourself below. Once the model is trained (see <code className="rounded bg-muted px-1">ml/README.md</code>) this step becomes automatic.</p>
                </div>
              </div>
            )}

            {/* Category picker */}
            <div>
              <Label>Issue type</Label>
              {cats.loading ? (
                <div className="grid grid-cols-2 gap-2.5">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-muted" />)}</div>
              ) : cats.error ? (
                <EmptyState title="Couldn't load issue types" description={cats.error} action={<Button variant="outline" size="sm" onClick={cats.reload}><RotateCcw /> Retry</Button>} />
              ) : (
                <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Issue type">
                  {cats.data?.map((c) => {
                    const Icon = categoryIcon(c.key);
                    const on = c.key === chosen;
                    return (
                      <motion.button
                        key={c.key}
                        whileTap={{ scale: 0.97 }}
                        role="radio"
                        aria-checked={on}
                        onClick={() => setChosen(c.key)}
                        className={cn(
                          "relative flex items-center gap-3 rounded-2xl border px-3.5 py-3.5 text-left text-[13.5px] font-semibold leading-tight transition-all",
                          on ? "border-primary bg-primary-soft ring-4 ring-primary/15" : "bg-card hover:border-primary/40",
                        )}
                      >
                        <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", categoryTint(c.key))}>
                          <Icon className="size-[18px]" />
                        </span>
                        <span className="flex-1">{c.label}</span>
                        {on && <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Check className="size-3" strokeWidth={3.5} /></span>}
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Routing preview */}
            <AnimatePresence>
              {chosenCat && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                  <div className="rounded-3xl border bg-card p-4">
                    <div className="flex items-center gap-2.5">
                      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", categoryTint(chosenCat.key))}>{(() => { const I = categoryIcon(chosenCat.key); return <I className="size-[18px]" />; })()}</span>
                      <span className="relative h-px flex-1 border-t border-dashed border-foreground/30">
                        <motion.span className="absolute -top-[3px] size-1.5 rounded-full bg-signal" initial={{ left: 0 }} animate={{ left: "100%" }} transition={{ repeat: Infinity, duration: 1.6, ease: "easeInOut" }} />
                      </span>
                      <Send className="size-4 text-muted-foreground" />
                      <span className="relative h-px flex-1 border-t border-dashed border-foreground/30" />
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-teal-400 to-teal-700 text-white"><Building2 className="size-[18px]" /></span>
                    </div>
                    <div className="mt-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="eyebrow !text-[10px]">Will be sent to</p>
                        <p className="truncate text-[15px] font-bold">{chosenCat.department.name}</p>
                      </div>
                      <Badge tone="primary">{chosenCat.department.sla_hours}h SLA</Badge>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Location */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <Label className="mb-0">Location</Label>
                <button onClick={locate} className="flex items-center gap-1 text-xs font-semibold text-primary underline-offset-4 hover:underline">
                  <LocateFixed className="size-3.5" />
                  {locState === "ok" ? "Refresh" : locState === "denied" || locState === "disabled" ? "Enable location" : "Use my location"}
                </button>
              </div>
              <div className={cn("mb-2.5 flex items-center gap-2 rounded-2xl px-4 py-3 font-mono text-[12px]", locState === "ok" ? "bg-success-soft text-success" : locState === "denied" || locState === "disabled" ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground")}>
                {locState === "loading" ? <Loader2 className="size-4 shrink-0 animate-spin" /> : <MapPin className="size-4 shrink-0" />}
                {locState === "loading" && "Requesting location permission…"}
                {locState === "ok" && coords && (
                  <span>
                    Live GPS · {coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}
                    {coords.accuracy != null ? ` (±${Math.round(coords.accuracy)}m)` : ""}
                    {geocoding ? " · Looking up place name…" : ""}
                  </span>
                )}
                {locState === "denied" && "Location permission blocked — allow access & tap Enable location"}
                {locState === "disabled" && "Device location is off — turn on GPS/Location & tap Enable location"}
                {locState === "unavailable" && "Location unavailable — tap Retry or enter landmark below"}
                {locState === "idle" && "Location not attached"}
              </div>
              <Input
                value={address}
                onChange={(e) => {
                  addressTouchedRef.current = e.target.value.trim().length > 0;
                  setAddress(e.target.value);
                }}
                placeholder={geocoding ? "Resolving location name…" : "Landmark or street (auto-filled from GPS)"}
                maxLength={255}
                aria-label="Landmark or street"
              />
            </div>

            <div>
              <Label htmlFor="desc">Details <span className="font-normal normal-case tracking-normal text-muted-foreground">(optional)</span></Label>
              <Textarea id="desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="Anything that helps the team — size, how long it's been there, safety risk…" />
              <p className="mt-1.5 text-right font-mono text-[11px] text-muted-foreground tabular">{description.length}/1000</p>
            </div>

            <div>
              <Button size="lg" className="w-full" onClick={submit} loading={submitting} disabled={!chosen}>
                <Send /> Submit report
              </Button>
              {!chosen && <p className="mt-2.5 text-center text-xs text-muted-foreground">Choose an issue type to continue</p>}
            </div>
          </motion.div>
        )}

        {step === "done" && created && (
          <motion.div key="done" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center pt-4 text-center">
            <div className="relative grid size-24 place-items-center">
              <Burst />
              <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }} className="bg-hero grid size-24 place-items-center rounded-full text-white glow-signal">
                <Check className="size-12" strokeWidth={3} />
              </motion.div>
            </div>
            <h1 className="mt-7 font-display text-[40px] font-extrabold leading-[0.95] tracking-tight">Report sent.</h1>
            <p className="mt-2.5 text-[15px] text-muted-foreground">The right team has been notified.</p>

            {created.reward_note && (
              <div className={cn("mt-4 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold", created.is_duplicate ? "bg-warning-soft text-warning" : "bg-primary-soft text-primary")}>
                <Award className="size-4" />
                {created.reward_note}
              </div>
            )}

            {/* Ticket */}
            <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25, duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className="bg-hero relative mt-8 w-full overflow-hidden rounded-[28px] text-left text-white shadow-2xl shadow-teal-900/30">
              <div className="p-6 pb-5">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] opacity-60">Reference</p>
                <p className="mt-1 font-mono text-[28px] font-semibold tracking-tight tabular">{created.reference}</p>
              </div>
              <div className="relative h-6">
                <span className="absolute left-0 top-0 size-6 -translate-x-1/2 rounded-full bg-background" />
                <span className="absolute right-0 top-0 size-6 translate-x-1/2 rounded-full bg-background" />
                <span className="absolute inset-x-6 top-1/2 border-t-2 border-dashed border-white/30" />
              </div>
              <div className="space-y-4 p-6 pt-5">
                <div className="flex items-center gap-3.5">
                  <Bot className="size-5 shrink-0 opacity-70" />
                  <div className="min-w-0"><p className="font-mono text-[10.5px] uppercase tracking-[0.12em] opacity-60">Issue</p><p className="truncate text-[15px] font-bold">{created.category.label}</p></div>
                </div>
                <div className="flex items-center gap-3.5">
                  <Building2 className="size-5 shrink-0 opacity-70" />
                  <div className="min-w-0"><p className="font-mono text-[10.5px] uppercase tracking-[0.12em] opacity-60">Routed to</p><p className="truncate text-[15px] font-bold">{created.department.name}</p></div>
                </div>
                <div className="flex items-center gap-3.5">
                  <ArrowRight className="size-5 shrink-0 opacity-70" />
                  <div className="min-w-0"><p className="font-mono text-[10.5px] uppercase tracking-[0.12em] opacity-60">If unresolved</p><p className="text-[15px] font-bold">Escalates to the Department Head after {created.department.sla_hours}h</p></div>
                </div>
              </div>
            </motion.div>

            <div className="mt-6 grid w-full gap-3">
              <Button size="lg" variant="signal" onClick={() => setImpactOpen(true)}>
                <Share2 /> Share Impact Card
              </Button>
              <Button size="lg" onClick={() => navigate(`/reports/${created.id}`, { replace: true })}>Track this report</Button>
              <Button size="lg" variant="outline" onClick={reset}><Camera /> Report another</Button>
            </div>
            <ImpactCardSheet open={impactOpen} onOpenChange={setImpactOpen} reportId={created.id} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
