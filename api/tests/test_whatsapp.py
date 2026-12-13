import base64
import hashlib
import hmac
import json

import pytest
from conftest import sign_in
from fastapi.testclient import TestClient

from app import db, users
from app.config import reset_settings
from app.main import app
from app.security import limiter
from app.whatsapp.providers import MetaCloudProvider, TwilioProvider

PHONE = "+263770000111"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "wa.db"))
    monkeypatch.setenv("SEED_DEMO_DATA", "false")
    monkeypatch.setenv("WHATSAPP_APP_SECRET", "app-secret")
    monkeypatch.setenv("WHATSAPP_VERIFY_TOKEN", "verify-me")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "twilio-token")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    reset_settings()
    db.reset_cache()
    users.reset_cache()
    limiter.reset()
    yield sign_in(TestClient(app))
    reset_settings()


def say(client, text, phone=PHONE, file=None):
    files = {"file": file} if file else None
    r = client.post("/api/whatsapp/simulate", data={"phone": phone, "text": text}, files=files)
    assert r.status_code == 200, r.text
    return r.json()["replies"]


def test_consent_is_required_first(client):
    assert "Reply *YES*" in say(client, "1")[0]
    assert "Consent recorded" in say(client, "yes")[0]


def test_no_consent_means_no_processing(client):
    say(client, "hi")
    assert "won't process" in say(client, "no")[0]
    assert "Reply *YES*" in say(client, "demo")[0]


def test_demo_flow_creates_linked_application(client):
    say(client, "hi")
    say(client, "yes")
    say(client, "demo")
    reply = say(client, "2")[0]
    assert "Reference *CF-" in reply
    assert "credit score" in say(client, "1")[0]
    assert "Indicative offer" in say(client, "2")[0]
    apps_ = client.get("/api/applications").json()
    assert apps_[0]["source"] == "whatsapp"


def test_statement_upload(client):
    say(client, "hi")
    say(client, "yes")
    say(client, "5")
    with open("../data/samples/amina-salon.csv", "rb") as fh:
        replies = say(client, "", file=("statement.csv", fh.read(), "text/csv"))
    assert "Statement received" in replies[0]


def test_pdf_and_excel_statements_over_whatsapp(client):
    from tests.test_documents import make_pdf, make_xlsx, statement_rows

    say(client, "hi")
    say(client, "yes")
    say(client, "5")
    replies = say(client, "", file=("march.pdf", make_pdf(statement_rows(), ruled=True), "application/pdf"))
    assert "Statement received: 24 transactions" in replies[0]
    say(client, "menu")
    say(client, "5")
    replies = say(client, "", file=("march.xlsx", make_xlsx(statement_rows()), "application/octet-stream"))
    assert "Statement received: 24 transactions" in replies[0]


def test_twilio_media_type_sets_the_extension():
    from app.whatsapp.providers import _extension_for

    assert _extension_for("application/pdf") == ".pdf"
    assert _extension_for("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") == ".xlsx"
    assert _extension_for("text/csv") == ".csv"


def test_bad_statement_is_explained(client):
    say(client, "hi")
    say(client, "yes")
    replies = say(client, "", file=("bad.csv", b"foo,bar\n1,2\n", "text/csv"))
    assert "couldn't read that file" in replies[0]


def test_stop_opts_out(client):
    say(client, "hi")
    say(client, "yes")
    assert "opted out" in say(client, "STOP")[0]
    assert "Reply *YES*" in say(client, "1")[0]


def test_officer_decision_notifies_merchant(client):
    say(client, "hi")
    say(client, "yes")
    say(client, "demo")
    say(client, "1")  # Tendai: model approves
    app_id = client.get("/api/applications").json()[0]["id"]
    r = client.post(f"/api/applications/{app_id}/decision", json={"action": "approve"}).json()
    assert r["whatsapp"]["status"] == "simulated"
    msgs = client.get(f"/api/whatsapp/conversations/{PHONE}").json()["messages"]
    assert "approved" in msgs[-1]["body"]


def test_callback_request_flags_application(client):
    say(client, "hi")
    say(client, "yes")
    say(client, "demo")
    say(client, "2")
    assert "call you" in say(client, "6")[0]
    assert client.get("/api/applications").json()[0]["needs_callback"] is True


def test_reset_simulator_conversation(client):
    say(client, "hi")
    assert client.delete(f"/api/whatsapp/conversations/{PHONE}").status_code == 204
    assert client.get(f"/api/whatsapp/conversations/{PHONE}").json()["session"] is None


# ---------------------------------------------------------------- Meta webhook


def meta_payload(text="hi", mid="wamid.1"):
    return {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "contacts": [{"wa_id": "263770000222", "profile": {"name": "Rudo"}}],
                            "messages": [{"from": "263770000222", "id": mid, "type": "text", "text": {"body": text}}],
                        }
                    }
                ]
            }
        ]
    }


def sign(body: bytes) -> str:
    return "sha256=" + hmac.new(b"app-secret", body, hashlib.sha256).hexdigest()


def test_meta_verification_handshake(client):
    ok = client.get(
        "/webhooks/whatsapp/meta",
        params={"hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "42"},
    )
    assert ok.status_code == 200 and ok.text == "42"
    bad = client.get(
        "/webhooks/whatsapp/meta", params={"hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "42"}
    )
    assert bad.status_code == 403


def test_meta_rejects_bad_signature(client):
    body = json.dumps(meta_payload()).encode()
    r = client.post("/webhooks/whatsapp/meta", content=body, headers={"X-Hub-Signature-256": "sha256=deadbeef"})
    assert r.status_code == 403


def test_meta_inbound_is_idempotent(client):
    body = json.dumps(meta_payload()).encode()
    headers = {"X-Hub-Signature-256": sign(body), "Content-Type": "application/json"}
    # No WHATSAPP_TOKEN: replies are attempted and recorded as failed, never crash the webhook.
    assert client.post("/webhooks/whatsapp/meta", content=body, headers=headers).status_code == 200
    assert client.post("/webhooks/whatsapp/meta", content=body, headers=headers).status_code == 200
    msgs = client.get("/api/whatsapp/conversations/+263770000222").json()["messages"]
    assert sum(1 for m in msgs if m["direction"] == "in") == 1


def test_meta_parse_document():
    payload = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "messages": [
                                {
                                    "from": "263770000333",
                                    "id": "wamid.2",
                                    "type": "document",
                                    "document": {"id": "MEDIA1", "filename": "march.csv", "mime_type": "text/csv"},
                                }
                            ]
                        }
                    }
                ]
            }
        ]
    }
    (msg,) = MetaCloudProvider.parse(payload)
    assert msg.phone == "+263770000333" and msg.media_ref == "MEDIA1" and msg.media_name == "march.csv"


# ---------------------------------------------------------------- Twilio webhook


def test_twilio_signature(client, monkeypatch):
    from app.config import get_settings

    url = "http://testserver/webhooks/whatsapp/twilio"
    form = {"From": "whatsapp:+263770000444", "Body": "hi", "MessageSid": "SM1", "NumMedia": "0"}
    data = url + "".join(f"{k}{form[k]}" for k in sorted(form))
    sig = base64.b64encode(hmac.new(b"twilio-token", data.encode(), hashlib.sha1).digest()).decode()
    assert TwilioProvider(get_settings()).verify_signature(url, form, sig)
    assert client.post("/webhooks/whatsapp/twilio", data=form, headers={"X-Twilio-Signature": "bad"}).status_code == 403
    r = client.post("/webhooks/whatsapp/twilio", data=form, headers={"X-Twilio-Signature": sig})
    assert r.status_code == 200
