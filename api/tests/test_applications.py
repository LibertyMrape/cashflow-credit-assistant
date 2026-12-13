import pytest
from conftest import sign_in
from fastapi.testclient import TestClient

from app import applications as apps
from app import db, users
from app.config import reset_settings
from app.main import app
from app.security import limiter


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "test.db"))
    monkeypatch.setenv("SEED_DEMO_DATA", "true")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("OFFICER_API_KEYS", raising=False)
    reset_settings()
    db.reset_cache()
    users.reset_cache()
    limiter.reset()
    yield sign_in(TestClient(app))
    reset_settings()


def _by_status(client, status):
    return next(a for a in client.get("/api/applications").json() if a["status"] == status)


def test_demo_portfolio_is_seeded(client):
    summary = client.get("/api/portfolio/summary").json()
    assert summary["total_applications"] == 5
    assert summary["by_status"]["disbursed"] == 1
    assert summary["fraud_referrals"] == 1


def test_phone_is_masked_in_lists_but_not_detail(client):
    row = _by_status(client, "in_review")
    assert "•" in row["phone_masked"] and "phone" not in row
    detail = client.get(f"/api/applications/{row['id']}").json()
    assert detail["phone"].startswith("+")


def test_approve_at_model_offer_needs_no_reason(client):
    row = _by_status(client, "in_review")
    r = client.post(f"/api/applications/{row['id']}/decision", json={"action": "approve"})
    assert r.status_code == 200
    app_ = r.json()["application"]
    assert app_["status"] == "approved" and app_["approved_amount"] == row["offered_amount"]
    assert app_["is_override"] is False


def test_override_requires_reason_and_is_audited(client):
    row = _by_status(client, "in_review")
    bigger = row["offered_amount"] + 200
    r = client.post(f"/api/applications/{row['id']}/decision", json={"action": "approve", "amount": bigger})
    assert r.status_code == 422 and "override" in r.json()["detail"]
    r = client.post(
        f"/api/applications/{row['id']}/decision",
        json={"action": "approve", "amount": bigger, "reason": "Verified extra stock contract with supplier."},
    )
    assert r.status_code == 200 and r.json()["application"]["is_override"] is True
    audit = client.get(f"/api/applications/{row['id']}/audit").json()
    assert audit[-1]["action"] == "approve" and audit[-1]["detail"]["override"]


def test_exposure_limit_cannot_be_overridden(client):
    row = _by_status(client, "in_review")
    r = client.post(
        f"/api/applications/{row['id']}/decision",
        json={"action": "approve", "amount": 10_000_000, "reason": "Trying to exceed the hard limit here."},
    )
    assert r.status_code == 422 and "hard exposure limit" in r.json()["detail"]


def test_invalid_transition_is_rejected(client):
    row = _by_status(client, "disbursed")
    r = client.post(f"/api/applications/{row['id']}/decision", json={"action": "approve"})
    assert r.status_code == 409


def test_decline_requires_reason(client):
    row = _by_status(client, "in_review")
    r = client.post(f"/api/applications/{row['id']}/decision", json={"action": "decline", "reason": "no"})
    assert r.status_code == 422


def test_schedule_amortises_to_zero(client):
    row = _by_status(client, "approved")
    sched = client.get(f"/api/applications/{row['id']}/schedule").json()
    assert sched["rows"][-1]["closing_balance"] == 0
    assert abs(sum(r["principal"] for r in sched["rows"]) - sched["amount"]) < 0.05


def test_simulation_verdicts(client):
    row = _by_status(client, "in_review")
    ok = client.post(f"/api/applications/{row['id']}/simulate", json={"amount": 500, "tenor_months": 12}).json()
    assert ok["verdict"] == "within_policy"
    bad = client.post(f"/api/applications/{row['id']}/simulate", json={"amount": 9_000_000, "tenor_months": 12}).json()
    assert bad["verdict"] == "outside_policy"


def test_upload_requires_consent(client):
    files = {"file": ("s.csv", b"timestamp,amount\n2026-01-01,1\n", "text/csv")}
    r = client.post("/api/applications/upload", data={"merchant_name": "Test shop"}, files=files)
    assert r.status_code == 422 and "consent" in r.json()["detail"]


def test_invalid_phone_rejected(client):
    r = client.post("/api/applications", json={"sample_id": "amina-salon", "phone": "12"})
    assert r.status_code == 422


def test_service_key_works_without_a_session(client, monkeypatch):
    monkeypatch.setenv("OFFICER_API_KEYS", "secret-1,secret-2")
    reset_settings()
    anon = TestClient(app)
    assert anon.get("/api/applications").status_code == 401
    assert anon.get("/api/applications", headers={"X-API-Key": "wrong"}).status_code == 401
    assert anon.get("/api/applications", headers={"X-API-Key": "secret-2"}).status_code == 200
    # A service key acts as admin and records X-Officer in the audit trail.
    row = _by_status(client, "in_review")
    headers = {"X-API-Key": "secret-1", "X-Officer": "Batch script"}
    r = anon.post(f"/api/applications/{row['id']}/decision", json={"action": "approve"}, headers=headers)
    assert r.status_code == 200
    event = anon.get(f"/api/applications/{row['id']}/audit", headers=headers).json()[-1]
    assert (event["actor"], event["actor_role"]) == ("Batch script", "admin")


def test_session_required_without_service_keys(client):
    r = TestClient(app).get("/api/applications")
    assert r.status_code == 401 and r.json()["detail"] == "Please sign in."


def test_rate_limit(client, monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_ASSESS_PER_MIN", "2")
    reset_settings()
    codes = [client.post("/api/applications", json={"sample_id": "amina-salon"}).status_code for _ in range(3)]
    assert codes == [201, 201, 429]


def test_security_headers(client):
    r = client.get("/api/applications")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["Cache-Control"] == "no-store"
    assert r.headers["X-Request-ID"]


@pytest.mark.parametrize(
    "raw,expected", [("263771234567", "+263771234567"), ("whatsapp:+263 77 123 4567", "+263771234567")]
)
def test_normalise_phone(raw, expected):
    assert apps.normalise_phone(raw) == expected


def test_root_redirects_to_docs(client):
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/docs"


def test_trends_and_activity(client):
    trends = client.get("/api/portfolio/trends?days=30").json()
    assert trends["days"] == 30 and len(trends["points"]) == 30
    cur, prev = trends["current"], trends["previous"]
    # Demo history: two applications this period (8 and 3 days ago, plus 19), two before it.
    assert cur["applications"] + prev["applications"] >= 4
    assert sum(p["applications"] for p in trends["points"]) == cur["applications"]
    assert client.get("/api/portfolio/trends?days=3").status_code == 422

    events = client.get("/api/activity?limit=5").json()
    assert 0 < len(events) <= 5
    assert events[0]["at"] >= events[-1]["at"]
    assert all("merchant_name" in e for e in events)
    approvals = client.get("/api/activity?action=approve").json()
    assert approvals and all(e["action"] == "approve" for e in approvals)
