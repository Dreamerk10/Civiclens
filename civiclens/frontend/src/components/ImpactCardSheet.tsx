import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, MessageCircle, Share2, Sparkles, Tag, X as XIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Sheet } from "./ui/sheet";
import { Skeleton } from "./ui/skeleton";
import { api, imageUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ImpactCardData } from "@/lib/types";

type TemplateFormat = "square_1_1" | "story_9_16";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (img.width - sw) / 2;
  const sy = (img.height - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

async function renderCardPng(data: ImpactCardData, format: TemplateFormat, tags: string[]): Promise<Blob | null> {
  const width = 1080;
  const height = format === "story_9_16" ? 1920 : 1080;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Background gradient matching CivicLens teal identity
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#042f2e");
  bg.addColorStop(0.5, "#0f766e");
  bg.addColorStop(1, "#021817");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative grid
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  for (let gx = 0; gx < width; gx += 60) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 0; gy < height; gy += 60) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  const pad = 72;
  const isStory = format === "story_9_16";

  // Top header pills
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  drawRoundedRect(ctx, pad, pad, 360, 56, 28);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 24px system-ui, -apple-system, sans-serif";
  ctx.fillText("CivicLens × Clean India", pad + 26, pad + 36);

  const ptsText = `+${data.points_earned} SWACHH PTS`;
  ctx.font = "700 22px ui-monospace, monospace";
  const ptsW = Math.max(220, ctx.measureText(ptsText).width + 48);
  ctx.fillStyle = "#2dd4bf";
  drawRoundedRect(ctx, width - pad - ptsW, pad, ptsW, 56, 28);
  ctx.fill();
  ctx.fillStyle = "#042f2e";
  ctx.fillText(ptsText, width - pad - ptsW + 24, pad + 36);

  // Photo box
  const photoY = pad + 92;
  const photoW = width - pad * 2;
  const photoH = isStory ? 820 : 410;
  const [beforeImg, afterImg] = await Promise.all([
    data.before_image_url ? loadImage(imageUrl(data.before_image_url)) : Promise.resolve(null),
    data.after_image_url ? loadImage(imageUrl(data.after_image_url)) : Promise.resolve(null),
  ]);

  ctx.save();
  drawRoundedRect(ctx, pad, photoY, photoW, photoH, 36);
  ctx.clip();
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(pad, photoY, photoW, photoH);

  if (beforeImg && afterImg) {
    const halfW = photoW / 2 - 4;
    drawCoverImage(ctx, beforeImg, pad, photoY, halfW, photoH);
    drawCoverImage(ctx, afterImg, pad + halfW + 8, photoY, halfW, photoH);
    ctx.fillStyle = "#042f2e";
    ctx.fillRect(pad + halfW, photoY, 8, photoH);
    // Before / After tags
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    drawRoundedRect(ctx, pad + 20, photoY + 20, 130, 40, 20);
    ctx.fill();
    drawRoundedRect(ctx, pad + halfW + 28, photoY + 20, 118, 40, 20);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 18px ui-monospace, monospace";
    ctx.fillText("BEFORE", pad + 42, photoY + 46);
    ctx.fillText("AFTER", pad + halfW + 52, photoY + 46);
  } else if (afterImg || beforeImg) {
    drawCoverImage(ctx, (afterImg || beforeImg)!, pad, photoY, photoW, photoH);
  } else {
    ctx.fillStyle = "rgba(45,212,191,0.18)";
    ctx.fillRect(pad, photoY, photoW, photoH);
    ctx.fillStyle = "#99f6e4";
    ctx.font = "700 32px system-ui, sans-serif";
    ctx.fillText("CLEAN INDIA IMPACT MILESTONE", pad + 48, photoY + photoH / 2);
  }
  ctx.restore();

  // Headline + subline
  let y = photoY + photoH + (isStory ? 84 : 56);
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${isStory ? 58 : 44}px system-ui, -apple-system, sans-serif`;
  const hLines = wrapLines(ctx, data.headline, photoW, 2);
  for (const line of hLines) {
    ctx.fillText(line, pad, y);
    y += isStory ? 70 : 52;
  }

  ctx.fillStyle = "rgba(226,248,243,0.85)";
  ctx.font = `500 ${isStory ? 30 : 24}px system-ui, -apple-system, sans-serif`;
  const sLines = wrapLines(ctx, data.subline, photoW, 2);
  y += 10;
  for (const line of sLines) {
    ctx.fillText(line, pad, y);
    y += isStory ? 42 : 34;
  }

  // Metadata cards
  const metaY = isStory ? height - 420 : height - 260;
  const colW = (photoW - 24) / 3;
  const stats = [
    { label: "CITIZEN", value: data.author_name },
    { label: "TEAM / WARD", value: data.team_name },
    { label: `${data.city.toUpperCase()} RANK`, value: data.city_rank ? `#${data.city_rank}` : data.tier_label },
  ];
  stats.forEach((st, idx) => {
    const bx = pad + idx * (colW + 12);
    ctx.fillStyle = "rgba(255,255,255,0.1)";
    drawRoundedRect(ctx, bx, metaY, colW, 112, 22);
    ctx.fill();
    ctx.fillStyle = "#5eead4";
    ctx.font = "600 17px ui-monospace, monospace";
    ctx.fillText(st.label, bx + 20, metaY + 36);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 24px system-ui, sans-serif";
    const clipped = st.value.length > 18 ? `${st.value.slice(0, 17)}…` : st.value;
    ctx.fillText(clipped, bx + 20, metaY + 78);
  });

  // Hashtag footer
  ctx.fillStyle = "#99f6e4";
  ctx.font = "600 24px ui-monospace, monospace";
  const tagLine = tags.join("  ");
  ctx.fillText(tagLine.slice(0, 62), pad, height - pad - 18);

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}

export function ImpactCardSheet({
  open,
  onOpenChange,
  reportId,
  cleanupId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  reportId?: number;
  cleanupId?: number;
}) {
  const [data, setData] = useState<ImpactCardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [format, setFormat] = useState<TemplateFormat>("square_1_1");
  const [selectedTags, setSelectedTags] = useState<string[]>(["#CleanIndia"]);
  const [customTag, setCustomTag] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .impactCardData({ report_id: reportId, cleanup_id: cleanupId })
      .then((res) => {
        setData(res);
        setSelectedTags(res.suggested_hashtags.slice(0, 3));
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setLoading(false));
  }, [open, reportId, cleanupId]);

  const rebuildPreview = useCallback(async () => {
    if (!data) return;
    const blob = await renderCardPng(data, format, selectedTags);
    if (!blob) return;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(blob);
    setPreviewUrl(urlRef.current);
  }, [data, format, selectedTags]);

  useEffect(() => {
    if (open && data) void rebuildPreview();
  }, [open, data, rebuildPreview]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  const shareText = useMemo(() => {
    if (!data) return "";
    return `${data.headline} ${data.subline} ${selectedTags.join(" ")}`.trim();
  }, [data, selectedTags]);

  function toggleTag(tag: string) {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  function addCustomTag() {
    const clean = customTag.trim().replace(/\s+/g, "");
    if (!clean) return;
    const formatted = clean.startsWith("#") ? clean : `#${clean}`;
    if (!selectedTags.includes(formatted)) setSelectedTags((prev) => [...prev, formatted]);
    setCustomTag("");
  }

  async function downloadPng(channel: "download" | "instagram" = "download") {
    if (!data) return;
    setBusy(true);
    try {
      const blob = await renderCardPng(data, format, selectedTags);
      if (!blob) throw new Error("Unable to generate PNG");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `civiclens-impact-${format}.png`;
      a.click();
      URL.revokeObjectURL(url);
      await api.logImpactShare({
        report_id: data.report_id,
        cleanup_id: data.cleanup_id,
        template: format,
        channel,
        hashtags: selectedTags,
      });
      toast.success(channel === "instagram" ? "Card downloaded — ready to post on Instagram!" : "Impact Card PNG saved");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function shareNativeOrWhatsapp(channel: "whatsapp" | "native" | "x") {
    if (!data) return;
    setBusy(true);
    try {
      const blob = await renderCardPng(data, format, selectedTags);
      if (channel === "native" && blob && navigator.share) {
        const file = new File([blob], "civiclens-impact.png", { type: "image/png" });
        const payload: ShareData = { title: "My Clean India Impact", text: shareText };
        if (navigator.canShare?.({ files: [file] })) payload.files = [file];
        await navigator.share(payload);
      } else if (channel === "whatsapp") {
        window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
      } else if (channel === "x") {
        window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`, "_blank", "noopener,noreferrer");
      } else {
        await navigator.clipboard?.writeText(shareText);
        toast.success("Caption copied to clipboard");
      }
      await api.logImpactShare({
        report_id: data.report_id,
        cleanup_id: data.cleanup_id,
        template: format,
        channel,
        hashtags: selectedTags,
      });
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Impact Card"
      description="Auto-generated card with your live ward rank, points, and campaign hashtags."
    >
      {loading || !data ? (
        <div className="space-y-4">
          <Skeleton className="aspect-square w-full rounded-3xl" />
          <Skeleton className="h-11 rounded-full" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-full border bg-muted/50 p-1">
            {(
              [
                ["square_1_1", "1:1 Post"],
                ["story_9_16", "9:16 Story"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setFormat(k)}
                className={cn(
                  "flex-1 rounded-full py-2 text-xs font-semibold transition-colors",
                  format === k ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex justify-center rounded-3xl bg-muted/60 p-3">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Generated Impact Card"
                className={cn(
                  "rounded-2xl shadow-xl",
                  format === "story_9_16" ? "max-h-[340px] w-auto" : "max-h-[320px] w-auto",
                )}
              />
            ) : (
              <Skeleton className="h-64 w-64 rounded-2xl" />
            )}
          </div>

          <div>
            <p className="eyebrow mb-2 flex items-center gap-1.5">
              <Tag className="size-3.5" /> Campaign hashtags
            </p>
            <div className="flex flex-wrap gap-1.5">
              {Array.from(new Set([...data.suggested_hashtags, ...selectedTags])).map((tag) => {
                const on = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => toggleTag(tag)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                      on ? "border-primary bg-primary-soft text-primary" : "bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {on && <Check className="size-3" />}
                    {tag}
                  </button>
                );
              })}
            </div>
            <div className="mt-2.5 flex gap-2">
              <Input
                value={customTag}
                onChange={(e) => setCustomTag(e.target.value)}
                placeholder="Add #hashtag"
                className="h-9 text-xs"
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustomTag())}
              />
              <Button type="button" size="sm" variant="outline" onClick={addCustomTag}>
                Add
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Badge tone="primary">+{data.points_earned} pts</Badge>
            <span>· {data.ward}</span>
            {data.city_rank && <span>· #{data.city_rank} in {data.city}</span>}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button onClick={() => shareNativeOrWhatsapp("whatsapp")} loading={busy}>
              <MessageCircle /> WhatsApp
            </Button>
            <Button variant="soft" onClick={() => downloadPng("download")} loading={busy}>
              <Download /> Save PNG
            </Button>
            <Button variant="outline" size="sm" onClick={() => downloadPng("instagram")} loading={busy}>
              <Sparkles /> Instagram
            </Button>
            <Button variant="outline" size="sm" onClick={() => shareNativeOrWhatsapp("x")} loading={busy}>
              <XIcon /> Share on X
            </Button>
          </div>
          {typeof navigator !== "undefined" && "share" in navigator && (
            <Button variant="ghost" size="sm" className="w-full" onClick={() => shareNativeOrWhatsapp("native")} loading={busy}>
              <Share2 /> Share via device sheet
            </Button>
          )}
        </div>
      )}
    </Sheet>
  );
}
