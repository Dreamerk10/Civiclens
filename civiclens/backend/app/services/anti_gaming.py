"""Anti-gaming checks: perceptual & SHA-256 photo hashing, geofence & duplicate detection."""
from __future__ import annotations

import hashlib
import io
import math
from datetime import datetime, timedelta, timezone

from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AntiGamingFlag, CleanupSubmission, Report

GEOFENCE_RADIUS_METERS = 250.0
DUPLICATE_REPORT_RADIUS_METERS = 50.0
DUPLICATE_WINDOW_HOURS = 24
DHASH_MAX_DISTANCE = 4


def as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6_371_000.0
    to_rad = math.radians
    dlat = to_rad(lat2 - lat1)
    dlon = to_rad(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(to_rad(lat1)) * math.cos(to_rad(lat2)) * math.sin(dlon / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def image_hashes(raw: bytes) -> tuple[str, str]:
    """Return (sha256_hex, dhash_hex). Uniform/blank images return '' for dhash to avoid false collisions."""
    sha = hashlib.sha256(raw).hexdigest()
    dhash = ""
    try:
        img = Image.open(io.BytesIO(raw)).convert("L")
        lo, hi = img.getextrema()
        if hi - lo >= 6:
            small = img.resize((9, 8), Image.Resampling.LANCZOS)
            pixels = list(small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata())
            bits = 0
            for row in range(8):
                base = row * 9
                for col in range(8):
                    bits = (bits << 1) | (1 if pixels[base + col] > pixels[base + col + 1] else 0)
            if bits not in (0, (1 << 64) - 1):
                dhash = f"{bits:016x}"
    except Exception:  # noqa: BLE001
        dhash = ""
    return sha, dhash


def hamming_distance(a: str, b: str) -> int:
    if not a or not b or len(a) != len(b):
        return 64
    return (int(a, 16) ^ int(b, 16)).bit_count()


def photos_match(sha_a: str, dhash_a: str, sha_b: str, dhash_b: str) -> bool:
    if sha_a and sha_b and sha_a == sha_b:
        return True
    if dhash_a and dhash_b and hamming_distance(dhash_a, dhash_b) <= DHASH_MAX_DISTANCE:
        return True
    return False


def find_duplicate_report(
    db: Session,
    *,
    image_sha256: str,
    image_dhash: str,
    category_id: int,
    latitude: float | None,
    longitude: float | None,
) -> tuple[Report | None, str | None, str | None]:
    """Detect duplicate photo or same-category report within 50m in the last 24 hours."""
    cutoff = datetime.now(timezone.utc) - timedelta(hours=DUPLICATE_WINDOW_HOURS)
    recent = db.scalars(select(Report).order_by(Report.id.desc()).limit(250)).all()
    for r in recent:
        if as_utc(r.created_at) < cutoff:
            continue
        if photos_match(image_sha256, image_dhash, r.image_sha256, r.image_dhash):
            return r, "duplicate_photo", f"Photo matches existing report {r.reference}"
        if (
            latitude is not None
            and longitude is not None
            and r.category_id == category_id
            and r.latitude is not None
            and r.longitude is not None
        ):
            dist = haversine_meters(latitude, longitude, r.latitude, r.longitude)
            if dist <= DUPLICATE_REPORT_RADIUS_METERS:
                return (
                    r,
                    "duplicate_location",
                    f"Similar issue reported {round(dist)}m away ({r.reference}) within {DUPLICATE_WINDOW_HOURS}h",
                )
    return None, None, None


def check_cleanup_guardrails(
    db: Session,
    *,
    report: Report,
    after_sha256: str,
    after_dhash: str,
    latitude: float | None,
    longitude: float | None,
) -> tuple[bool, bool, float | None, list[tuple[str, str]]]:
    """Validate cleanup after-photo uniqueness and 250m geofence against report location.

    Returns (geofence_ok, duplicate_photo, distance_meters, flags_to_record[(flag_type, detail)]).
    """
    flags: list[tuple[str, str]] = []
    duplicate_photo = False

    if photos_match(after_sha256, after_dhash, report.image_sha256, report.image_dhash):
        duplicate_photo = True
        flags.append(("duplicate_photo", f"After-photo matches the original before-photo on {report.reference}"))

    if not duplicate_photo:
        existing_cleanups = db.scalars(select(CleanupSubmission).order_by(CleanupSubmission.id.desc()).limit(200)).all()
        for c in existing_cleanups:
            if photos_match(after_sha256, after_dhash, c.after_image_sha256, c.after_image_dhash):
                duplicate_photo = True
                flags.append(("duplicate_photo", f"Photo already used in clean-up submission #{c.id}"))
                break

    distance_meters: float | None = None
    geofence_ok = True
    if report.latitude is not None and report.longitude is not None:
        if latitude is None or longitude is None:
            geofence_ok = False
            flags.append(("geofence_mismatch", "GPS coordinates missing for geofence verification"))
        else:
            distance_meters = round(haversine_meters(report.latitude, report.longitude, latitude, longitude), 1)
            if distance_meters > GEOFENCE_RADIUS_METERS:
                geofence_ok = False
                flags.append(
                    (
                        "geofence_mismatch",
                        f"Submitted {round(distance_meters)}m from report location (limit {int(GEOFENCE_RADIUS_METERS)}m)",
                    )
                )
    return geofence_ok, duplicate_photo, distance_meters, flags


def record_flag(
    db: Session,
    *,
    user_id: int,
    entity_type: str,
    entity_id: int,
    flag_type: str,
    severity: str,
    details: str,
) -> AntiGamingFlag:
    flag = AntiGamingFlag(
        user_id=user_id,
        entity_type=entity_type,
        entity_id=entity_id,
        flag_type=flag_type,
        severity=severity,
        details=details[:255],
    )
    db.add(flag)
    return flag
