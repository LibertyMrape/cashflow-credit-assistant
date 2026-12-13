import io

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.synth import PROFILES, generate_merchant


@pytest.fixture(scope="module")
def client():
    return TestClient(app)


@pytest.fixture(autouse=True)
def no_llm(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_list_samples(client):
    data = client.get("/api/samples").json()
    assert {s["id"] for s in data} == {p.id for p in PROFILES}
    assert all(s["transactions"] > 100 for s in data)


@pytest.mark.parametrize(
    "sample_id,decisions",
    [
        ("tendai-grocery", {"approve"}),
        ("amina-salon", {"approve"}),
        ("chipo-agro", {"approve"}),
        ("joseph-veg", {"decline"}),
        ("quickcash-electronics", {"refer"}),
    ],
)
def test_sample_assessments(client, sample_id, decisions):
    r = client.get(f"/api/samples/{sample_id}/assessment")
    assert r.status_code == 200
    body = r.json()
    assert 300 <= body["score"]["score"] <= 850
    assert body["loan"]["decision"] in decisions
    assert len(body["monthly"]) == 12
    assert body["narrative"]["source"] == "template"
    assert body["merchant"]["id"] == sample_id


def test_unknown_sample_404(client):
    assert client.get("/api/samples/nope/assessment").status_code == 404


def test_upload_csv(client):
    df = generate_merchant("amina-salon")
    buf = io.StringIO()
    df.to_csv(buf, index=False)
    r = client.post(
        "/api/assess/upload",
        files={"file": ("statement.csv", buf.getvalue().encode(), "text/csv")},
        data={"merchant_name": "Upload Test", "currency": "KES"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["merchant"]["name"] == "Upload Test"
    assert body["loan"]["currency"] == "KES"


def test_upload_bad_csv_returns_422(client):
    r = client.post("/api/assess/upload", files={"file": ("x.csv", b"a,b\n1,2\n", "text/csv")})
    assert r.status_code == 422
    assert "timestamp" in r.json()["detail"]


def test_assess_json(client):
    df = generate_merchant("tendai-grocery").head(3000)
    txs = [
        {"timestamp": t.isoformat(), "amount": a, "direction": d, "counterparty": c}
        for t, a, d, c in zip(df.timestamp, df.amount, df.direction, df.counterparty, strict=False)
    ]
    r = client.post("/api/assess", json={"merchant_name": "JSON Shop", "transactions": txs})
    assert r.status_code == 200, r.text
    assert r.json()["features"]["transaction_count"] == 3000


def test_assess_json_validation(client):
    r = client.post("/api/assess", json={"transactions": [{"timestamp": "2026-01-01", "amount": 1}]})
    assert r.status_code == 422


def test_upload_excel_statement(client):
    from tests.test_documents import make_xlsx, statement_rows

    r = client.post(
        "/api/assess/upload",
        files={"file": ("statement.xlsx", make_xlsx(statement_rows()), "application/octet-stream")},
        data={"merchant_name": "Excel Test"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["features"]["transaction_count"] == 24


def test_upload_pdf_statement(client):
    from tests.test_documents import make_pdf, statement_rows

    r = client.post(
        "/api/assess/upload",
        files={"file": ("statement.pdf", make_pdf(statement_rows(), ruled=True), "application/pdf")},
    )
    assert r.status_code == 200, r.text
