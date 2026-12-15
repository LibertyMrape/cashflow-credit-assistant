"""Accounts, sessions, roles and permissions (docs/ACCOUNTS.md)."""

import pytest
from conftest import auth_headers
from fastapi.testclient import TestClient

from app import db, users
from app.config import reset_settings
from app.main import app
from app.security import limiter

ADMIN = ("admin@cashflow.demo", "DemoAdmin#2026")
OFFICER = ("officer@cashflow.demo", "DemoOfficer#2026")
VIEWER = ("viewer@cashflow.demo", "DemoViewer#2026")


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "accounts.db"))
    monkeypatch.setenv("SEED_DEMO_DATA", "true")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("OFFICER_API_KEYS", raising=False)
    monkeypatch.delenv("BOOTSTRAP_ADMIN_EMAIL", raising=False)
    monkeypatch.delenv("BOOTSTRAP_ADMIN_PASSWORD", raising=False)
    reset_settings()
    db.reset_cache()
    users.reset_cache()
    limiter.reset()
    yield TestClient(app)
    reset_settings()


def login(client, creds, ip="10.0.0.1"):
    email, password = creds
    return client.post("/api/auth/login", json={"email": email, "password": password}, headers={"X-Forwarded-For": ip})


def bearer(client, creds) -> dict:
    r = login(client, creds)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def in_review(client, headers):
    return next(a for a in client.get("/api/applications", headers=headers).json() if a["status"] == "in_review")


# ---------------------------------------------------------------- sign-in


def test_login_success_returns_token_and_user(client):
    r = login(client, ADMIN)
    assert r.status_code == 200
    body = r.json()
    assert len(body["token"]) >= 40 and body["expires_at"]
    assert body["user"]["role"] == "admin" and body["user"]["approval_limit"] is None
    assert body["user"]["last_login_at"] is not None
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['token']}"}).json()
    assert me["email"] == ADMIN[0] and me["initials"] == "TA"


def test_login_failure_is_identical_for_unknown_email_and_wrong_password(client):
    wrong = login(client, (ADMIN[0], "not the password"))
    unknown = login(client, ("nobody@cashflow.demo", "whatever-123"), ip="10.0.0.2")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json() == {"detail": "Email or password is incorrect."}


def test_token_is_stored_hashed(client):
    token = login(client, ADMIN).json()["token"]
    with db.connect() as conn:
        stored = [r[0] for r in conn.execute("SELECT token_hash FROM sessions")]
    assert token not in stored and len(stored[0]) == 64


def test_login_rate_limited_per_email(client):
    codes = [login(client, (ADMIN[0], "wrong-password"), ip=f"10.1.0.{i}").status_code for i in range(6)]
    assert codes == [401] * 5 + [429]
    r = login(client, ADMIN, ip="10.1.0.99")
    assert r.status_code == 429 and r.headers["Retry-After"]


def test_login_rate_limited_per_ip(client):
    codes = [login(client, (f"user{i}@x.test", "wrong-password"), ip="10.2.0.1").status_code for i in range(6)]
    assert codes[-1] == 429


def test_logout_revokes_session(client):
    headers = bearer(client, OFFICER)
    assert client.post("/api/auth/logout", headers=headers).status_code == 204
    r = client.get("/api/auth/me", headers=headers)
    assert r.status_code == 401 and r.json()["detail"] == "Please sign in."


def test_expired_session_is_rejected(client):
    headers = bearer(client, OFFICER)
    with db.connect() as conn:
        conn.execute("UPDATE sessions SET expires_at = '2000-01-01T00:00:00+00:00'")
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def _other_instance():
    """Forget every session row, as a fresh serverless instance with its own database would."""
    with db.connect() as conn:
        conn.execute("DELETE FROM sessions")


def test_signed_token_works_on_another_instance(client, monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "test-secret-for-signing")
    reset_settings()
    headers = bearer(client, OFFICER)
    _other_instance()
    r = client.get("/api/auth/me", headers=headers)
    assert r.status_code == 200 and r.json()["email"] == OFFICER[0]
    assert client.get("/api/applications", headers=headers).status_code == 200


def test_without_secret_another_instance_rejects_the_token(client):
    headers = bearer(client, OFFICER)
    _other_instance()
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_tampered_or_expired_signed_token_is_rejected(client, monkeypatch):
    from datetime import UTC, datetime, timedelta

    from app import auth

    monkeypatch.setenv("SESSION_SECRET", "test-secret-for-signing")
    reset_settings()
    token = login(client, ADMIN).json()["token"]
    _other_instance()
    random_part, payload, sig = token.split(".")
    forged = auth._b64(b'{"e":"admin@cashflow.demo","x":9999999999}')
    for bad in (f"{random_part}.{forged}.{sig}", f"{random_part}.{payload}.{sig[:-2]}AA"):
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {bad}"}).status_code == 401
    expired = auth._new_token(ADMIN[0], datetime.now(UTC) - timedelta(minutes=1))
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401
    monkeypatch.setenv("SESSION_SECRET", "a-different-secret")
    reset_settings()
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_signed_token_for_deactivated_user_is_rejected(client, monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "test-secret-for-signing")
    reset_settings()
    headers = bearer(client, VIEWER)
    with db.connect() as conn:
        conn.execute("UPDATE users SET active = 0 WHERE email = ?", (VIEWER[0],))
    _other_instance()
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_patch_me(client):
    headers = bearer(client, OFFICER)
    r = client.patch("/api/me", json={"name": "Rudo Chari", "branch": "Harare CBD", "phone": " "}, headers=headers)
    assert r.status_code == 200
    me = r.json()
    assert (me["name"], me["initials"], me["branch"], me["phone"]) == ("Rudo Chari", "RC", "Harare CBD", None)
    assert me["role"] == "officer"  # not changeable here
    assert client.patch("/api/me", json={"name": ""}, headers=headers).status_code == 422


def test_password_change_revokes_other_sessions(client):
    first, second = bearer(client, OFFICER), bearer(client, OFFICER)
    body = {"current_password": "nope-nope-nope", "new_password": "BrandNew#2026x"}
    assert client.post("/api/me/password", json=body, headers=first).status_code == 400
    short = {"current_password": OFFICER[1], "new_password": "short"}
    assert client.post("/api/me/password", json=short, headers=first).status_code == 422
    ok = {"current_password": OFFICER[1], "new_password": "BrandNew#2026x"}
    assert client.post("/api/me/password", json=ok, headers=first).status_code == 204
    assert client.get("/api/auth/me", headers=first).status_code == 200
    assert client.get("/api/auth/me", headers=second).status_code == 401
    assert login(client, OFFICER).status_code == 401
    assert login(client, (OFFICER[0], "BrandNew#2026x")).status_code == 200


def test_validation_errors_are_plain_sentences(client):
    r = client.post("/api/auth/login", json={"email": "a@b.c"})
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)


# ---------------------------------------------------------------- user management


def test_admin_manages_users(client):
    headers = bearer(client, ADMIN)
    listed = client.get("/api/users", headers=headers).json()
    assert {u["email"] for u in listed} >= {ADMIN[0], OFFICER[0], VIEWER[0]}

    new = {"email": "New.Officer@Bank.test", "name": "Nyasha Dube", "role": "officer", "password": "LongEnough#1"}
    r = client.post("/api/users", json=new, headers=headers)
    assert r.status_code == 201
    created = r.json()
    assert created["email"] == "new.officer@bank.test" and created["approval_limit"] == 5000
    assert client.post("/api/users", json=new, headers=headers).status_code == 409

    r = client.patch(f"/api/users/{created['id']}", json={"approval_limit": 750, "title": "Senior"}, headers=headers)
    assert r.json()["approval_limit"] == 750 and r.json()["title"] == "Senior"
    r = client.patch(f"/api/users/{created['id']}", json={"role": "admin"}, headers=headers)
    assert r.json()["role"] == "admin" and r.json()["approval_limit"] is None


def test_deactivated_user_is_signed_out_and_cannot_sign_in(client):
    admin, officer = bearer(client, ADMIN), bearer(client, OFFICER)
    officer_id = client.get("/api/auth/me", headers=officer).json()["id"]
    r = client.patch(f"/api/users/{officer_id}", json={"active": False}, headers=admin)
    assert r.status_code == 200 and r.json()["active"] is False
    assert client.get("/api/auth/me", headers=officer).status_code == 401
    assert login(client, OFFICER).status_code == 401


def test_admin_cannot_demote_or_deactivate_themself(client):
    headers = bearer(client, ADMIN)
    me = client.get("/api/auth/me", headers=headers).json()
    for change in ({"role": "officer"}, {"active": False}):
        r = client.patch(f"/api/users/{me['id']}", json=change, headers=headers)
        assert r.status_code == 403
        assert r.json()["detail"] == "You cannot remove your own admin role or deactivate your own account."
    assert client.patch(f"/api/users/{me['id']}", json={"title": "Head of credit"}, headers=headers).status_code == 200


@pytest.mark.parametrize("creds", [OFFICER, VIEWER])
def test_only_admins_manage_users_and_settings(client, creds):
    headers = bearer(client, creds)
    assert client.get("/api/users", headers=headers).status_code == 403
    new = {"email": "x@y.test", "name": "X", "role": "admin", "password": "LongEnough#1"}
    assert client.post("/api/users", json=new, headers=headers).status_code == 403
    assert client.patch("/api/users/1", json={"role": "admin"}, headers=headers).status_code == 403
    r = client.patch("/api/settings", json={"currency": "ZAR"}, headers=headers)
    assert r.status_code == 403 and r.json()["detail"] == "Only an admin can manage users and settings."


# ---------------------------------------------------------------- permissions


def test_viewer_can_read_but_not_change(client):
    headers = bearer(client, VIEWER)
    row = in_review(client, headers)
    detail = client.get(f"/api/applications/{row['id']}", headers=headers).json()
    assert detail["permissions"]["can_decide"] is False and detail["permissions"]["actions"] == []
    assert client.get("/api/portfolio/summary", headers=headers).status_code == 200
    assert client.get("/api/merchants", headers=headers).status_code == 200
    refusals = [
        client.post("/api/applications", json={"sample_id": "amina-salon"}, headers=headers),
        client.post(f"/api/applications/{row['id']}/decision", json={"action": "approve"}, headers=headers),
        client.post(f"/api/applications/{row['id']}/callback/done", headers=headers),
        client.post("/api/whatsapp/simulate", data={"phone": "+263770000999", "text": "hi"}, headers=headers),
        client.delete("/api/whatsapp/conversations/+263770000999", headers=headers),
    ]
    assert [r.status_code for r in refusals] == [403] * 5
    assert "viewer" in refusals[1].json()["detail"]


def test_officer_limit_blocks_large_approvals_and_admin_can_override(client):
    officer = auth_headers("officer", approval_limit=100)
    row = in_review(client, officer)
    assert row["offered_amount"] > 100
    message = "This approval is above your limit of USD 100. An admin needs to approve it."

    perms = client.get(f"/api/applications/{row['id']}", headers=officer).json()["permissions"]
    assert "approve" not in perms["actions"] and "decline" in perms["actions"]
    assert perms["reason"] == message and perms["can_decide"] is True

    r = client.post(f"/api/applications/{row['id']}/decision", json={"action": "approve"}, headers=officer)
    assert r.status_code == 403 and r.json()["detail"] == message

    small = client.post(
        f"/api/applications/{row['id']}/decision", json={"action": "approve", "amount": 80}, headers=officer
    )
    assert small.status_code == 200
    event = client.get(f"/api/applications/{row['id']}/audit", headers=officer).json()[-1]
    assert (event["actor"], event["actor_role"], event["action"]) == ("Test Officer", "officer", "approve")


def test_officer_cannot_disburse_above_limit_but_admin_can(client):
    admin = bearer(client, ADMIN)
    row = in_review(client, admin)
    approved = client.post(f"/api/applications/{row['id']}/decision", json={"action": "approve"}, headers=admin)
    amount = approved.json()["application"]["approved_amount"]
    assert approved.status_code == 200 and amount > 100

    officer = auth_headers("officer", approval_limit=100)
    r = client.post(f"/api/applications/{row['id']}/decision", json={"action": "disburse"}, headers=officer)
    assert r.status_code == 403 and r.json()["detail"].startswith("This disbursement is above your limit of USD 100.")

    r = client.post(f"/api/applications/{row['id']}/decision", json={"action": "disburse"}, headers=admin)
    assert r.status_code == 200 and r.json()["application"]["status"] == "disbursed"
    assert r.json()["application"]["permissions"]["actions"] == []
    event = client.get(f"/api/applications/{row['id']}/audit", headers=admin).json()[-1]
    assert (event["actor"], event["actor_role"]) == ("Tariro Admin", "admin")


def test_limit_message_formats_thousands_and_org_currency(client):
    admin = bearer(client, ADMIN)
    client.patch("/api/settings", json={"currency": "zar"}, headers=admin)
    officer = auth_headers("officer", approval_limit=1)
    row = in_review(client, officer)
    r = client.post(f"/api/applications/{row['id']}/decision", json={"action": "approve"}, headers=officer)
    assert r.json()["detail"] == "This approval is above your limit of ZAR 1. An admin needs to approve it."
    from app.permissions import limit_message

    assert "ZAR 12,500." in limit_message("approve", 12500)


def test_officer_can_create_and_work_applications(client):
    officer = bearer(client, OFFICER)
    r = client.post("/api/applications", json={"sample_id": "amina-salon"}, headers=officer)
    assert r.status_code == 201
    created = r.json()
    assert created["permissions"]["can_decide"] is True
    event = client.get(f"/api/applications/{created['id']}/audit", headers=officer).json()[0]
    assert (event["actor"], event["actor_role"]) == ("Rudo Moyo", "officer")


# ---------------------------------------------------------------- merchants


def test_merchants_list_and_detail(client):
    headers = bearer(client, VIEWER)
    merchants = client.get("/api/merchants", headers=headers).json()
    assert len(merchants) == 5
    first = merchants[0]
    assert {"id", "name", "phone", "whatsapp_consent", "last_activity_at", "total_approved"} <= set(first)
    assert "•" in first["phone"]  # masked in lists

    disbursed = next(m for m in merchants if m["latest_status"] == "disbursed")
    assert disbursed["total_disbursed"] > 0 and disbursed["total_approved"] == disbursed["total_disbursed"]

    profile = client.get(f"/api/merchants/{disbursed['id']}", headers=headers).json()
    assert profile["phone"].startswith("+")
    assert profile["application_list"][0]["status"] == "disbursed"
    actions = [e["action"] for e in profile["timeline"]]
    assert actions == ["disburse", "approve", "created"]  # newest first
    assert profile["whatsapp"] is None
    assert client.get("/api/merchants/no-such-shop", headers=headers).status_code == 404


def test_merchants_group_applications_and_search(client):
    officer = bearer(client, OFFICER)
    client.post("/api/applications", json={"sample_id": "amina-salon"}, headers=officer)
    merchants = client.get("/api/merchants", headers=officer).json()
    assert len(merchants) == 5
    salon = merchants[0]  # most recent activity
    assert salon["applications"] == 2 and salon["latest_status"] == "in_review"
    found = client.get("/api/merchants", params={"q": salon["name"][:5]}, headers=officer).json()
    assert salon["id"] in {m["id"] for m in found}
    assert client.get("/api/merchants", params={"q": "zzzz-nothing"}, headers=officer).json() == []


def test_merchant_whatsapp_consent_comes_from_the_bot(client):
    officer = bearer(client, OFFICER)
    for text in ("hi", "yes", "demo", "3"):
        client.post("/api/whatsapp/simulate", data={"phone": "+263770000123", "text": text}, headers=officer)
    merchant = next(m for m in client.get("/api/merchants", headers=officer).json() if m["whatsapp_consent"])
    profile = client.get(f"/api/merchants/{merchant['id']}", headers=officer).json()
    assert profile["whatsapp"]["phone"] == "+263770000123"
    assert profile["whatsapp"]["consent"] is True and profile["whatsapp"]["opted_out"] is False
    assert profile["whatsapp"]["last_message_at"]


# ---------------------------------------------------------------- settings, health, bootstrap


def test_settings_get_and_patch(client):
    viewer, admin = bearer(client, VIEWER), bearer(client, ADMIN)
    current = client.get("/api/settings", headers=viewer).json()
    assert current == {
        "organisation_name": "Cashflow Credit",
        "currency": "USD",
        "default_tenor_months": 6,
        "officer_approval_limit": 5000,
        "whatsapp_provider": "simulator",
    }
    patch = {"organisation_name": "Harare SME Lending", "officer_approval_limit": 2500, "whatsapp_provider": "meta"}
    updated = client.patch("/api/settings", json=patch, headers=admin).json()
    assert updated["organisation_name"] == "Harare SME Lending" and updated["officer_approval_limit"] == 2500
    assert updated["whatsapp_provider"] == "simulator"  # read only
    assert client.patch("/api/settings", json={"default_tenor_months": 99}, headers=admin).status_code == 422
    new = {"email": "o2@bank.test", "name": "Officer Two", "role": "officer", "password": "LongEnough#1"}
    assert client.post("/api/users", json=new, headers=admin).json()["approval_limit"] == 2500


def test_health_reports_demo_accounts(client, monkeypatch):
    assert client.get("/health").json()["demo_accounts"] is True
    monkeypatch.setenv("SEED_DEMO_DATA", "false")
    reset_settings()
    assert client.get("/health").json()["demo_accounts"] is False


def test_bootstrap_admin_without_demo_data(client, tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "prod.db"))
    monkeypatch.setenv("SEED_DEMO_DATA", "false")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", "Ops@Bank.test")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", "FirstAdmin#2026")
    reset_settings()
    assert login(client, ADMIN).status_code == 401
    r = login(client, ("ops@bank.test", "FirstAdmin#2026"))
    assert r.status_code == 200 and r.json()["user"]["role"] == "admin"
    assert client.get("/health").json()["demo_accounts"] is False


def test_public_endpoints_stay_public(client):
    assert client.get("/health").status_code == 200
    assert client.get("/api/samples").status_code == 200
    assert client.get("/api/settings").status_code == 401
    assert client.get("/api/merchants").status_code == 401
