"""WhatsApp providers behind one small interface.

* ``SimulatorProvider``  default; never leaves the server. Powers the in-app simulator and tests.
* ``MetaCloudProvider``  WhatsApp Business Platform (Cloud API) via the Graph API.
* ``TwilioProvider``     Twilio's WhatsApp API (also has a free sandbox for testing).

The bot only talks to this interface, so switching provider is a config change.
Outbound HTTP uses the standard library to keep the API dependency-free.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Protocol

from ..config import Settings, get_settings

log = logging.getLogger(__name__)

MAX_MEDIA_BYTES = 5 * 1024 * 1024


@dataclass
class InboundMessage:
    phone: str
    text: str = ""
    provider_message_id: str | None = None
    media_ref: str | None = None  # provider-specific id or URL
    media_name: str | None = None
    media_type: str | None = None
    media_bytes: bytes | None = None  # filled directly by the simulator
    profile_name: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)


@dataclass
class SendResult:
    ok: bool
    status: str  # sent | simulated | failed
    provider_message_id: str | None = None
    error: str | None = None


class Provider(Protocol):
    name: str

    def configured(self) -> bool: ...

    def send_text(self, to: str, body: str) -> SendResult: ...

    def send_template(self, to: str, template: str, params: list[str]) -> SendResult: ...

    def fetch_media(self, msg: InboundMessage) -> tuple[str, bytes]: ...


class ProviderError(RuntimeError):
    pass


def _http(req: urllib.request.Request, timeout: float = 15.0) -> bytes:
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed provider hosts
        data = resp.read(MAX_MEDIA_BYTES + 1)
    if len(data) > MAX_MEDIA_BYTES:
        raise ProviderError("Media file is larger than 5 MB.")
    return data


# ---------------------------------------------------------------- simulator


class SimulatorProvider:
    name = "simulator"

    def configured(self) -> bool:
        return True

    def send_text(self, to: str, body: str) -> SendResult:
        return SendResult(ok=True, status="simulated")

    def send_template(self, to: str, template: str, params: list[str]) -> SendResult:
        return SendResult(ok=True, status="simulated")

    def fetch_media(self, msg: InboundMessage) -> tuple[str, bytes]:
        if msg.media_bytes is None:
            raise ProviderError("No file attached.")
        return msg.media_name or "statement.csv", msg.media_bytes


# ---------------------------------------------------------------- Meta Cloud API


class MetaCloudProvider:
    name = "meta"

    def __init__(self, settings: Settings):
        self.s = settings

    @property
    def _base(self) -> str:
        return f"https://graph.facebook.com/{self.s.meta_graph_version}"

    def configured(self) -> bool:
        return bool(self.s.meta_token and self.s.meta_phone_number_id and self.s.meta_app_secret)

    # --- webhook security
    def verify_signature(self, raw_body: bytes, header: str | None) -> bool:
        """X-Hub-Signature-256 is an HMAC-SHA256 of the raw body keyed with the app secret."""
        if not (self.s.meta_app_secret and header and header.startswith("sha256=")):
            return False
        expected = hmac.new(self.s.meta_app_secret.encode(), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, header.removeprefix("sha256="))

    def verify_subscription(self, mode: str | None, token: str | None) -> bool:
        return bool(
            mode == "subscribe"
            and self.s.meta_verify_token
            and hmac.compare_digest(token or "", self.s.meta_verify_token)
        )

    @staticmethod
    def parse(payload: dict[str, Any]) -> list[InboundMessage]:
        out: list[InboundMessage] = []
        for entry in payload.get("entry", []):
            for change in entry.get("changes", []):
                value = change.get("value", {})
                names = {c.get("wa_id"): c.get("profile", {}).get("name") for c in value.get("contacts", [])}
                for m in value.get("messages", []):
                    wa_id = m.get("from", "")
                    msg = InboundMessage(
                        phone="+" + wa_id.lstrip("+"),
                        provider_message_id=m.get("id"),
                        profile_name=names.get(wa_id),
                    )
                    kind = m.get("type")
                    if kind == "text":
                        msg.text = m.get("text", {}).get("body", "")
                    elif kind == "interactive":
                        inter = m.get("interactive", {})
                        reply = inter.get("button_reply") or inter.get("list_reply") or {}
                        msg.text = reply.get("id") or reply.get("title", "")
                    elif kind == "button":
                        msg.text = m.get("button", {}).get("payload") or m.get("button", {}).get("text", "")
                    elif kind == "document":
                        doc = m.get("document", {})
                        msg.media_ref = doc.get("id")
                        msg.media_name = doc.get("filename")
                        msg.media_type = doc.get("mime_type")
                        msg.text = doc.get("caption", "")
                    else:
                        msg.extra["unsupported_type"] = kind
                    out.append(msg)
        return out

    # --- outbound
    def _post(self, payload: dict[str, Any]) -> SendResult:
        req = urllib.request.Request(
            f"{self._base}/{self.s.meta_phone_number_id}/messages",
            data=json.dumps(payload).encode(),
            headers={"Authorization": f"Bearer {self.s.meta_token}", "Content-Type": "application/json"},
            method="POST",
        )
        try:
            data = json.loads(_http(req))
            mid = (data.get("messages") or [{}])[0].get("id")
            return SendResult(ok=True, status="sent", provider_message_id=mid)
        except Exception as exc:  # network, 4xx/5xx: report, never crash the webhook
            log.warning("WhatsApp Cloud API send failed: %s", type(exc).__name__)
            return SendResult(ok=False, status="failed", error=type(exc).__name__)

    def send_text(self, to: str, body: str) -> SendResult:
        return self._post(
            {
                "messaging_product": "whatsapp",
                "recipient_type": "individual",
                "to": to.lstrip("+"),
                "type": "text",
                "text": {"preview_url": False, "body": body[:4096]},
            }
        )

    def send_template(self, to: str, template: str, params: list[str]) -> SendResult:
        return self._post(
            {
                "messaging_product": "whatsapp",
                "to": to.lstrip("+"),
                "type": "template",
                "template": {
                    "name": template,
                    "language": {"code": "en"},
                    "components": [{"type": "body", "parameters": [{"type": "text", "text": p} for p in params]}],
                },
            }
        )

    def fetch_media(self, msg: InboundMessage) -> tuple[str, bytes]:
        if not msg.media_ref:
            raise ProviderError("No file attached.")
        auth = {"Authorization": f"Bearer {self.s.meta_token}"}
        meta = json.loads(_http(urllib.request.Request(f"{self._base}/{msg.media_ref}", headers=auth)))
        url = meta.get("url", "")
        if not urllib.parse.urlparse(url).scheme == "https":
            raise ProviderError("Unexpected media URL.")
        return msg.media_name or "statement.csv", _http(urllib.request.Request(url, headers=auth))


# ---------------------------------------------------------------- Twilio


class TwilioProvider:
    name = "twilio"

    def __init__(self, settings: Settings):
        self.s = settings

    def configured(self) -> bool:
        return bool(self.s.twilio_account_sid and self.s.twilio_auth_token and self.s.twilio_from)

    def verify_signature(self, url: str, params: dict[str, str], header: str | None) -> bool:
        """X-Twilio-Signature: base64(HMAC-SHA1(auth_token, url + sorted key/value pairs))."""
        if not (self.s.twilio_auth_token and header):
            return False
        data = url + "".join(f"{k}{params[k]}" for k in sorted(params))
        digest = hmac.new(self.s.twilio_auth_token.encode(), data.encode(), hashlib.sha1).digest()
        return hmac.compare_digest(base64.b64encode(digest).decode(), header)

    @staticmethod
    def parse(form: dict[str, str]) -> list[InboundMessage]:
        msg = InboundMessage(
            phone=form.get("From", "").removeprefix("whatsapp:"),
            text=form.get("Body", ""),
            provider_message_id=form.get("MessageSid"),
            profile_name=form.get("ProfileName"),
        )
        if int(form.get("NumMedia", "0") or 0) > 0:
            msg.media_ref = form.get("MediaUrl0")
            msg.media_type = form.get("MediaContentType0")
            msg.media_name = "statement" + _extension_for(msg.media_type)
        return [msg]

    def _auth(self) -> str:
        token = f"{self.s.twilio_account_sid}:{self.s.twilio_auth_token}".encode()
        return "Basic " + base64.b64encode(token).decode()

    def send_text(self, to: str, body: str) -> SendResult:
        url = f"https://api.twilio.com/2010-04-01/Accounts/{self.s.twilio_account_sid}/Messages.json"
        form = urllib.parse.urlencode({"From": self.s.twilio_from, "To": f"whatsapp:{to}", "Body": body[:1600]})
        req = urllib.request.Request(url, data=form.encode(), headers={"Authorization": self._auth()}, method="POST")
        try:
            data = json.loads(_http(req))
            return SendResult(ok=True, status="sent", provider_message_id=data.get("sid"))
        except Exception as exc:
            log.warning("Twilio send failed: %s", type(exc).__name__)
            return SendResult(ok=False, status="failed", error=type(exc).__name__)

    def send_template(self, to: str, template: str, params: list[str]) -> SendResult:
        # Twilio templates are referenced by ContentSid; fall back to plain text.
        return self.send_text(to, " ".join(params))

    def fetch_media(self, msg: InboundMessage) -> tuple[str, bytes]:
        url = msg.media_ref or ""
        host = urllib.parse.urlparse(url).hostname or ""
        if not (url.startswith("https://") and (host == "api.twilio.com" or host.endswith(".twilio.com"))):
            raise ProviderError("Unexpected media URL.")
        req = urllib.request.Request(url, headers={"Authorization": self._auth()})
        return msg.media_name or "statement.csv", _http(req)


def provider_for(channel: str, settings: Settings | None = None) -> Provider:
    """Outbound provider for a conversation. Real sends only happen for real channels with credentials."""
    s = settings or get_settings()
    if channel == "meta":
        return MetaCloudProvider(s)
    if channel == "twilio":
        return TwilioProvider(s)
    return SimulatorProvider()


_MEDIA_EXTENSIONS = {
    "application/pdf": ".pdf",
    "application/json": ".json",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
}


def _extension_for(media_type: str | None) -> str:
    """Twilio sends no file name, only the media type. The file's own bytes are checked again when it is read."""
    return _MEDIA_EXTENSIONS.get((media_type or "").split(";")[0].strip().lower(), ".csv")
