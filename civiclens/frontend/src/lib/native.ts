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

export async function getPosition(): Promise<Coords | null> {
  try {
    if (isNative()) {
      const perm = await Geolocation.requestPermissions();
      if (perm.location === "denied") return null;
      const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
      return { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy };
    }
    if (!("geolocation" in navigator)) return null;
    return await new Promise<Coords | null>((resolve) =>
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 10000 },
      ),
    );
  } catch {
    return null;
  }
}
