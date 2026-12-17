import io
import os
import random
import tempfile
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from sqlalchemy import create_engine, text

_tmp = tempfile.mkdtemp()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp}/test_rewards.db")
os.environ.setdefault("UPLOAD_DIR", f"{_tmp}/uploads_rewards")
os.environ.setdefault("ESCALATION_INTERVAL_SECONDS", "3600")

from app.database import SessionLocal, ensure_schema  # noqa: E402
from app.main import app  # noqa: E402
from app.models import LedgerStatus, PointLedger, User  # noqa: E402
from app.services.rewards import tier_for_points  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def unique_jpg(seed: int) -> bytes:
    rnd = random.Random(seed)
    img = Image.new("RGB", (320, 240), (rnd.randint(30, 120), rnd.randint(30, 120), rnd.randint(30, 120)))
    d = ImageDraw.Draw(img)
    for _ in range(10):
        x0, y0 = rnd.randint(0, 260), rnd.randint(0, 180)
        d.rectangle((x0, y0, x0 + 50, y0 + 40), fill=(rnd.randint(80, 240), rnd.randint(80, 240), rnd.randint(80, 240)))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=88)
    return buf.getvalue()


def register_and_login(client, name: str, email: str, referral_code: str | None = None, segment: str = "individual", ward: str = "Ward 9"):
    payload = {
        "name": name,
        "email": email,
        "password": "Password123!",
        "ward": ward,
        "segment": segment,
    }
    if referral_code:
        payload["referral_code"] = referral_code
    r = client.post("/api/auth/register", json=payload)
    assert r.status_code == 201, r.text
    body = r.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body["user"]


def login_headers(client, email: str, pw: str = "Demo@1234"):
    r = client.post("/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_tier_boundaries():
    assert tier_for_points(0)["key"] == "volunteer"
    assert tier_for_points(500)["key"] == "volunteer"
    assert tier_for_points(501)["key"] == "changemaker"
    assert tier_for_points(2000)["key"] == "changemaker"
    assert tier_for_points(2001)["key"] == "swachh_champion"
    assert tier_for_points(5000)["key"] == "swachh_champion"
    assert tier_for_points(5001)["key"] == "clean_india_ambassador"


def test_wallet_referrals_quests_spots_and_duplicates(client):
    h1, u1 = register_and_login(client, "Riya Verma", "riya@example.com")
    assert u1["points_balance"] == 0
    assert u1["referral_code"]

    # Invalid referral code rejected cleanly
    bad = client.post(
        "/api/auth/register",
        json={"name": "Bad Ref", "email": "badref@example.com", "password": "Password123!", "referral_code": "NOPE123"},
    )
    assert bad.status_code == 422

    # Referral awards +25 pts to referrer
    h2, _ = register_and_login(client, "Kabir Sen", "kabir@example.com", referral_code=u1["referral_code"], segment="school")
    w1 = client.get("/api/rewards/wallet", headers=h1).json()
    assert w1["points_balance"] == 25
    assert w1["referrals_count"] == 1
    assert w1["weekly_streak"] >= 1

    # Valid report awards +10 pts; duplicate photo or <50m same-category report awards 0 pts
    img1 = unique_jpg(501)
    r1 = client.post(
        "/api/reports",
        headers=h1,
        files={"image": ("p1.jpg", img1, "image/jpeg")},
        data={"category_key": "garbage", "address": "Sector 14", "latitude": "21.2510", "longitude": "81.6310"},
    )
    assert r1.status_code == 201, r1.text
    assert r1.json()["points_awarded"] == 10
    assert r1.json()["is_duplicate"] is False

    dup_photo = client.post(
        "/api/reports",
        headers=h1,
        files={"image": ("p1_dup.jpg", img1, "image/jpeg")},
        data={"category_key": "garbage", "address": "Sector 14", "latitude": "21.2600", "longitude": "81.6400"},
    )
    assert dup_photo.status_code == 201
    assert dup_photo.json()["is_duplicate"] is True
    assert dup_photo.json()["points_awarded"] == 0

    dup_loc = client.post(
        "/api/reports",
        headers=h2,
        files={"image": ("p2_diff.jpg", unique_jpg(502), "image/jpeg")},
        data={"category_key": "garbage", "address": "Sector 14", "latitude": "21.2511", "longitude": "81.6311"},
    )
    assert dup_loc.status_code == 201
    assert dup_loc.json()["is_duplicate"] is True
    assert dup_loc.json()["points_awarded"] == 0

    # Team quest join awards +15 pts once
    quests = client.get("/api/rewards/quests", headers=h1).json()
    assert len(quests) >= 1
    q_id = quests[0]["id"]
    joined1 = client.post(f"/api/rewards/quests/{q_id}/join", headers=h1).json()
    assert joined1["points_awarded"] == 15
    joined2 = client.post(f"/api/rewards/quests/{q_id}/join", headers=h1).json()
    assert joined2["points_awarded"] == 0

    # Adopt-a-Spot weekly check-in (+20 pts/week, 7-day cooldown + geofence)
    spot = client.post(
        "/api/rewards/spots",
        headers=h1,
        json={"name": "Sector 14 Corner", "address": "Main Gate", "latitude": 21.255, "longitude": 81.635},
    )
    assert spot.status_code == 201
    sid = spot.json()["id"]

    chk1 = client.post(
        f"/api/rewards/spots/{sid}/checkin",
        headers=h1,
        files={"image": ("spot1.jpg", unique_jpg(503), "image/jpeg")},
        data={"latitude": "21.2551", "longitude": "81.6351", "note": "Swept"},
    )
    assert chk1.status_code == 201
    assert chk1.json()["checkin"]["points_awarded"] == 20

    # Second check-in within same week -> 0 pts
    chk2 = client.post(
        f"/api/rewards/spots/{sid}/checkin",
        headers=h1,
        files={"image": ("spot2.jpg", unique_jpg(504), "image/jpeg")},
        data={"latitude": "21.2551", "longitude": "81.6351"},
    )
    assert chk2.status_code == 201
    assert chk2.json()["checkin"]["points_awarded"] == 0

    w1_after = client.get("/api/rewards/wallet", headers=h1).json()
    assert w1_after["points_balance"] == 25 + 10 + 15 + 20


def test_cleanup_verification_geofence_and_peer_quorum(client):
    h_rep, _ = register_and_login(client, "Clean Reporter", "cleaner1@example.com")
    h_peer1, _ = register_and_login(client, "Peer One", "peer1@example.com")
    h_peer2, _ = register_and_login(client, "Peer Two", "peer2@example.com")

    before_img = unique_jpg(601)
    rep = client.post(
        "/api/reports",
        headers=h_rep,
        files={"image": ("before.jpg", before_img, "image/jpeg")},
        data={"category_key": "garbage", "address": "Market Road", "latitude": "21.2700", "longitude": "81.6500"},
    ).json()
    rid = rep["id"]

    # Re-uploading exact before photo as after photo is rejected
    dup_cu = client.post(
        f"/api/reports/{rid}/cleanups",
        headers=h_rep,
        files={"after_image": ("same.jpg", before_img, "image/jpeg")},
        data={"difficulty": "easy", "latitude": "21.2700", "longitude": "81.6500"},
    )
    assert dup_cu.status_code == 201
    assert dup_cu.json()["cleanup"]["duplicate_photo"] is True
    assert dup_cu.json()["cleanup"]["verification_status"] == "rejected"

    # High-point (hard = 150 pts) inside geofence starts as pending/held until 2 peer approvals
    hard_cu = client.post(
        f"/api/reports/{rid}/cleanups",
        headers=h_rep,
        files={"after_image": ("after_clean.jpg", unique_jpg(602), "image/jpeg")},
        data={"difficulty": "hard", "waste_kg_estimate": "3.5", "latitude": "21.2702", "longitude": "81.6502"},
    )
    assert hard_cu.status_code == 201
    cid = hard_cu.json()["cleanup"]["id"]
    assert hard_cu.json()["cleanup"]["geofence_ok"] is True
    assert hard_cu.json()["cleanup"]["verification_status"] == "pending"
    assert client.get("/api/rewards/wallet", headers=h_rep).json()["held_points"] == 150

    # Self-verification blocked
    assert client.post(f"/api/rewards/cleanups/{cid}/verify", headers=h_rep, json={"approved": True}).status_code == 403

    # Peer 1 approves -> still pending (1/2)
    v1 = client.post(f"/api/rewards/cleanups/{cid}/verify", headers=h_peer1, json={"approved": True})
    assert v1.status_code == 200 and v1.json()["verification_status"] == "pending"
    assert client.post(f"/api/rewards/cleanups/{cid}/verify", headers=h_peer1, json={"approved": True}).status_code == 409

    # Peer 2 approves -> verified & 150 pts released!
    v2 = client.post(f"/api/rewards/cleanups/{cid}/verify", headers=h_peer2, json={"approved": True})
    assert v2.status_code == 200 and v2.json()["verification_status"] == "verified"
    w_rep = client.get("/api/rewards/wallet", headers=h_rep).json()
    assert w_rep["points_balance"] == 160
    assert w_rep["held_points"] == 0

    # Impact card data reflects before/after photos & hashtags
    card = client.get(f"/api/impact/card-data?cleanup_id={cid}", headers=h_rep).json()
    assert card["before_image_url"] and card["after_image_url"]
    assert "3.5kg" in card["headline"]
    assert "#CleanIndia" in card["suggested_hashtags"]
    share = client.post(
        "/api/impact/shares",
        headers=h_rep,
        json={"cleanup_id": cid, "template": "story_9_16", "channel": "whatsapp", "hashtags": ["#CleanIndia"]},
    )
    assert share.status_code == 201


def test_fraud_reversal_strikes_and_anonymous_leaderboard(client):
    h_user, user = register_and_login(client, "Secret Student", "student@example.com", segment="school", ward="Ward 15")
    h_viewer, _ = register_and_login(client, "Other Viewer", "viewer@example.com", ward="Ward 15")
    h_admin = login_headers(client, "admin@civiclens.app")

    # Enable privacy mode
    upd = client.patch("/api/auth/me", headers=h_user, json={"public_anonymous": True})
    assert upd.status_code == 200 and upd.json()["public_anonymous"] is True

    # Submit 3 valid reports -> earn 30 pts
    for idx in range(3):
        res = client.post(
            "/api/reports",
            headers=h_user,
            files={"image": (f"u{idx}.jpg", unique_jpg(700 + idx), "image/jpeg")},
            data={"category_key": "pothole", "address": f"Lane {idx}", "latitude": f"21.{28 + idx}00", "longitude": "81.6600"},
        )
        assert res.status_code == 201 and res.json()["points_awarded"] == 10

    # Leaderboard masks anonymous user's real name for other viewers
    lb = client.get("/api/rewards/leaderboard?level=ward&segment=school&cadence=weekly", headers=h_viewer).json()
    row = next(r for r in lb["items"] if r["user_id"] == user["id"])
    assert row["is_anonymous"] is True
    assert row["display_name"] != "Secret Student"
    assert row["points"] == 30

    # Reverse all 3 ledger entries -> 3 fraud strikes -> account auto-flagged
    w = client.get("/api/rewards/wallet", headers=h_user).json()
    posted_ids = [e["id"] for e in w["recent_ledger"] if e["status"] == "posted" and e["delta"] > 0]
    assert len(posted_ids) == 3
    for eid in posted_ids:
        rev = client.post(f"/api/rewards/ledger/{eid}/reverse", headers=h_admin, json={"reason": "Staged photo"})
        assert rev.status_code == 200

    w_after = client.get("/api/rewards/wallet", headers=h_user).json()
    assert w_after["points_balance"] == 0
    assert w_after["fraud_strikes"] == 3
    assert w_after["is_flagged"] is True

    # Flagged user gets 0 pts on subsequent reports until unflagged
    flagged_rep = client.post(
        "/api/reports",
        headers=h_user,
        files={"image": ("u_flagged.jpg", unique_jpg(799), "image/jpeg")},
        data={"category_key": "pothole", "address": "Lane X", "latitude": "21.3500", "longitude": "81.7000"},
    )
    assert flagged_rep.status_code == 201
    assert flagged_rep.json()["points_awarded"] == 0

    flags = client.get("/api/rewards/anti-gaming/flags", headers=h_admin).json()
    assert any(f["user_id"] == user["id"] and f["user_flagged"] for f in flags)

    unflag = client.post(f"/api/rewards/users/{user['id']}/unflag", headers=h_admin)
    assert unflag.status_code == 200 and unflag.json()["is_flagged"] is False


def test_ensure_schema_upgrades_legacy_sqlite():
    legacy_db = f"{_tmp}/legacy.db"
    eng = create_engine(f"sqlite:///{legacy_db}", connect_args={"check_same_thread": False})
    with eng.begin() as conn:
        conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, name VARCHAR(80), email VARCHAR(120))"))
        conn.execute(text("CREATE TABLE reports (id INTEGER PRIMARY KEY, reference VARCHAR(20))"))
        conn.execute(text("INSERT INTO users (id, name, email) VALUES (1, 'Old User', 'old@x.com')"))

    ensure_schema(eng)

    with eng.begin() as conn:
        code = conn.execute(text("SELECT referral_code FROM users WHERE id = 1")).scalar()
        assert code and code.startswith("CL")
        cols = {row[1] for row in conn.execute(text("PRAGMA table_info(reports)")).fetchall()}
        assert {"image_sha256", "image_dhash", "is_duplicate", "after_image_path"}.issubset(cols)
    eng.dispose()
