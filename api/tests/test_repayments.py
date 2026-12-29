"""Repayment outcomes of disbursed loans, portfolio at risk and the outcomes export."""

import csv
import io

import pytest
from conftest import auth_headers, sign_in
from fastapi.testclient import TestClient

from app import db, users
from app.config import reset_settings
from app.main import app
from app.security import limiter


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "repay.db"))
    monkeypatch.setenv("SEED_DEMO_DATA", "true")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("OFFICER_API_KEYS", raising=False)
    reset_settings()
    db.reset_cache()
    users.reset_cache()
    limiter.reset()
    yield sign_in(TestClient(app))
    reset_settings()


def _disbursed(client):
    return next(a for a in client.get("/api/applications").json() if a["status"] == "disbursed")


def test_new_disbursed_loan_is_untracked(client):
    book = client.get("/api/portfolio/summary").json()["repayments"]
    assert book["disbursed_loans"] == 1
    assert book["tracked_loans"] == 0
    assert book["by_status"]["untracked"] == 1
    assert book["portfolio_at_risk"] == 0


def test_late_loan_counts_toward_portfolio_at_risk(client):
    loan = _disbursed(client)
    r = client.post(f"/api/applications/{loan['id']}/repayment", json={"status": "late"})
    assert r.status_code == 200
    assert r.json()["repayment_status"] == "late"
    book = client.get("/api/portfolio/summary").json()["repayments"]
    assert book["tracked_loans"] == 1
    assert book["at_risk_amount"] == loan["approved_amount"]
    assert book["portfolio_at_risk"] == 1.0


def test_default_needs_a_note_and_is_audited(client):
    loan = _disbursed(client)
    r = client.post(f"/api/applications/{loan['id']}/repayment", json={"status": "defaulted"})
    assert r.status_code == 422
    r = client.post(
        f"/api/applications/{loan['id']}/repayment",
        json={"status": "defaulted", "note": "No payment for 90 days, shop closed."},
    )
    assert r.status_code == 200
    trail = client.get(f"/api/applications/{loan['id']}/audit").json()
    event = trail[-1]
    assert event["action"] == "repayment" and event["detail"]["to"] == "defaulted"


def test_repaid_loans_leave_the_book_at_risk(client):
    loan = _disbursed(client)
    client.post(f"/api/applications/{loan['id']}/repayment", json={"status": "repaid"})
    book = client.get("/api/portfolio/summary").json()["repayments"]
    assert book["by_status"]["repaid"] == 1
    assert book["portfolio_at_risk"] == 0


def test_only_disbursed_loans_take_repayments(client):
    other = next(a for a in client.get("/api/applications").json() if a["status"] == "in_review")
    r = client.post(f"/api/applications/{other['id']}/repayment", json={"status": "current"})
    assert r.status_code == 409


def test_viewers_cannot_record_repayments(client):
    loan = _disbursed(client)
    r = client.post(
        f"/api/applications/{loan['id']}/repayment", json={"status": "late"}, headers=auth_headers("viewer")
    )
    assert r.status_code == 403


def test_outcomes_export_has_scores_features_and_outcome_but_no_personal_data(client):
    loan = _disbursed(client)
    client.post(f"/api/applications/{loan['id']}/repayment", json={"status": "current"})
    r = client.get("/api/outcomes.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert len(rows) == 1
    row = rows[0]
    assert row["reference"] == loan["reference"]
    assert row["repayment_status"] == "current"
    assert "avg_monthly_inflow" in row and float(row["score"]) > 0
    assert not any(k in row for k in ("merchant_name", "phone"))
