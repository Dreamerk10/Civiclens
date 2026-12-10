import io
import os
import tempfile

import pytest
from PIL import Image

_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["UPLOAD_DIR"] = f"{_tmp}/uploads"
os.environ["ESCALATION_INTERVAL_SECONDS"] = "3600"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def jpg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (320, 240), (90, 90, 90)).save(buf, "JPEG")
    return buf.getvalue()


def login(client, email="demo@civiclens.app", pw="Demo@1234"):
    r = client.post("/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_auth_required(client):
    assert client.get("/api/reports").status_code == 401


def test_register_login_and_bad_password(client):
    r = client.post("/api/auth/register", json={"name": "Test User", "email": "t@x.com", "password": "longenough1"})
    assert r.status_code == 201
    assert client.post("/api/auth/register", json={"name": "Test User", "email": "t@x.com", "password": "longenough1"}).status_code == 409
    assert client.post("/api/auth/login", json={"email": "t@x.com", "password": "wrong"}).status_code == 401


def test_classify_without_model_goes_to_triage(client):
    h = login(client)
    r = client.post("/api/classify", headers=h, files={"image": ("a.jpg", jpg(), "image/jpeg")})
    assert r.status_code == 200
    body = r.json()
    assert body["model_ready"] is False and body["needs_triage"] is True
    assert body["department"]["code"] == "TRIAGE"


def test_rejects_non_image(client):
    h = login(client)
    r = client.post("/api/classify", headers=h, files={"image": ("a.jpg", b"not an image", "image/jpeg")})
    assert r.status_code == 422


def test_create_report_with_citizen_category_routes_to_department(client):
    h = login(client)
    r = client.post(
        "/api/reports",
        headers=h,
        files={"image": ("a.jpg", jpg(), "image/jpeg")},
        data={"category_key": "pothole", "address": "MG Road", "latitude": "21.25", "longitude": "81.63"},
    )
    assert r.status_code == 201, r.text
    rep = r.json()
    assert rep["department"]["code"] == "ROADS" and rep["category"]["key"] == "pothole"
    assert rep["escalation_level"] == 0 and len(rep["events"]) == 2


def test_escalate_upvote_and_staff_flow(client):
    h = login(client)
    rid = client.post("/api/reports", headers=h, files={"image": ("a.jpg", jpg(), "image/jpeg")}, data={"category_key": "garbage"}).json()["id"]

    up = client.post(f"/api/reports/{rid}/upvote", headers=h).json()
    assert up["upvote_count"] == 1 and up["has_upvoted"] is True

    esc = client.post(f"/api/reports/{rid}/escalate", headers=h)
    assert esc.status_code == 200 and esc.json()["escalation_level"] == 1
    assert client.post(f"/api/reports/{rid}/escalate", headers=h).status_code == 429  # cooldown

    # citizens can't use staff endpoints
    assert client.patch(f"/api/reports/{rid}/status", headers=h, json={"status": "resolved"}).status_code == 403
    # wrong-department officer is refused, right one succeeds
    roads = login(client, "roads@civiclens.app")
    assert client.patch(f"/api/reports/{rid}/status", headers=roads, json={"status": "resolved"}).status_code == 403
    sani = login(client, "sani@civiclens.app")
    done = client.patch(f"/api/reports/{rid}/status", headers=sani, json={"status": "resolved", "note": "Cleared"})
    assert done.status_code == 200 and done.json()["status"] == "resolved"
    assert client.post(f"/api/reports/{rid}/escalate", headers=h).status_code == 409


def test_sla_sweep_escalates_overdue(client):
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import select

    from app.database import SessionLocal
    from app.models import Report, Status
    from app.services.escalation import run_sla_sweep

    with SessionLocal() as db:
        r = db.scalars(select(Report).where(Report.status != Status.resolved)).first()
        before, rid = r.escalation_level, r.id
        r.due_at = datetime.now(timezone.utc) - timedelta(hours=1)
        db.commit()
        run_sla_sweep(db)
        db.refresh(r)
        assert r.id == rid and r.escalation_level == min(before + 1, 3)


def test_dashboard_scopes(client):
    h = login(client)
    mine = client.get("/api/dashboard?scope=mine", headers=h).json()
    assert mine["scope"] == "mine" and mine["by_department"] == []
    # citizens asking for "department" are clamped to their own data
    assert client.get("/api/dashboard?scope=department", headers=h).json()["scope"] == "mine"
    admin = login(client, "admin@civiclens.app")
    city = client.get("/api/dashboard?scope=city", headers=admin).json()
    assert city["scope"] == "city" and city["stats"]["total"] >= 18 and len(city["by_department"]) == 7
