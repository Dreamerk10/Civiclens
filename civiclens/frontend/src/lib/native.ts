import { Capacitor } from "@capacitor/core";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import { Geolocation } from "@capacitor/geolocation";

export const isNative = () => Capacitor.isNativePlatform();

async function uriToFile(uri: string, name: string): Promise<File> {
  const blob = await (await fetch(uri)).blob();
  return new File([blob], name, { type: blob.type || "image/jpeg" });
}

/** Web fallback: a transient <input type=file>. Must be called from a user gesture. */
function pickFromInput(source: "camera" | "gallery"): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (source === "camera") input.setAttribute("capture", "environment");
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

/** Opens the native camera (or gallery). Resolves null if the user cancels. */
export async function pickPhoto(source: "camera" | "gallery"): Promise<File | null> {
  if (!isNative()) return pickFromInput(source);
  try {
    const photo = await Camera.getPhoto({
      source: source === "camera" ? CameraSource.Camera : CameraSource.Photos,
      resultType: CameraResultType.Uri,
      quality: 82,
      width: 1600,
      correctOrientation: true,
      saveToGallery: false,
    });
    return photo.webPath ? await uriToFile(photo.webPath, `civic-${Date.now()}.jpg`) : null;
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).toLowerCase();
    if (msg.includes("cancel") || msg.includes("no image picked")) return null;
    throw e;
  }
}

export interface Coords {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

export type LocationFailure = "denied" | "disabled" | "unavailable";

export type PositionResult =
  | { coords: Coords; reason?: undefined }
  | { coords: null; reason: LocationFailure };

export async function getPositionDetailed(): Promise<PositionResult> {
  try {
    if (isNative()) {
      const perm = await Geolocation.requestPermissions();
      if (perm.location === "denied" && perm.coarseLocation === "denied") {
        return { coords: null, reason: "denied" };
      }
      try {
        const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
        return { coords: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy } };
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).toLowerCase();
        if (msg.includes("denied") || msg.includes("permission")) return { coords: null, reason: "denied" };
        if (msg.includes("disabled") || msg.includes("location services")) return { coords: null, reason: "disabled" };
        return { coords: null, reason: "unavailable" };
      }
    }
    if (!("geolocation" in navigator)) return { coords: null, reason: "unavailable" };
    return await new Promise<PositionResult>((resolve) =>
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ coords: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy } }),
        (err) => {
          if (err.code === err.PERMISSION_DENIED) resolve({ coords: null, reason: "denied" });
          else if (err.code === err.POSITION_UNAVAILABLE) resolve({ coords: null, reason: "disabled" });
          else resolve({ coords: null, reason: "unavailable" });
        },
        { enableHighAccuracy: true, timeout: 10000 },
      ),
    );
  } catch {
    return { coords: null, reason: "unavailable" };
  }
}

export async function getPosition(): Promise<Coords | null> {
  const res = await getPositionDetailed();
  return res.coords;
}

/**
 * Subscribe to real-time GPS updates (Capacitor on Android/iOS, browser Geolocation on web).
 * Returns an unsubscribe function.
 */
export function watchPosition(onUpdate: (coords: Coords) => void, onError?: () => void): () => void {
  if (isNative()) {
    let watchId: string | null = null;
    let active = true;
    Geolocation.requestPermissions()
      .then((perm) => {
        if (!active || perm.location === "denied") {
          onError?.();
          return;
        }
        return Geolocation.watchPosition({ enableHighAccuracy: true }, (p, err) => {
          if (err || !p) {
            onError?.();
            return;
          }
          onUpdate({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy });
        });
      })
      .then((id) => {
        if (typeof id === "string") watchId = id;
      })
      .catch(() => onError?.());
    return () => {
      active = false;
      if (watchId) Geolocation.clearWatch({ id: watchId }).catch(() => {});
    };
  }
  if (!("geolocation" in navigator)) {
    onError?.();
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (p) => onUpdate({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
    () => onError?.(),
    { enableHighAccuracy: true, maximumAge: 5000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** Distance in meters between two WGS84 coordinates. */
export function haversineMeters(a: Coords, b: Coords): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Best-effort reverse geocoding (Nominatim + BigDataCloud fallback); returns null if offline. */
export async function reverseGeocode(lat: number, lon: number): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
      { headers: { Accept: "application/json" }, signal: controller.signal },
    );
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        display_name?: string;
        address?: Record<string, string | undefined>;
      };
      const addr = data.address;
      if (addr) {
        const street = [addr.house_number, addr.road].filter(Boolean).join(" ").trim();
        const area = addr.neighbourhood || addr.suburb || addr.quarter || addr.residential;
        const city = addr.city || addr.town || addr.village || addr.municipality;
        const parts = [street, area, city].filter((p): p is string => Boolean(p && p.trim()));
        if (parts.length > 0) return parts.join(", ");
      }
      if (data.display_name) return data.display_name.split(",").slice(0, 3).join(",").trim();
    }
  } catch {
    /* try fallback */
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=en`,
      { headers: { Accept: "application/json" }, signal: controller.signal },
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { locality?: string; city?: string; principalSubdivision?: string };
    const parts = [data.locality, data.city, data.principalSubdivision].filter(
      (p): p is string => Boolean(p && p.trim()),
    );
    return parts.length > 0 ? Array.from(new Set(parts)).join(", ") : null;
  } catch {
    return null;
  }
}
