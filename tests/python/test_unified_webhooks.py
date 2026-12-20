import json
import time
from pathlib import Path

import pytest

from fikashop_gateway import (
    WEBHOOK_EVENT_TYPES,
    InMemoryUnifiedWebhookHandler,
    create_webhook_router,
    extract_invoice_reference,
    parse_unified_webhook,
    process_unified_webhook,
)
from fikashop_gateway.webhooks import compute_unified_fikashop_signature

FIXTURES = Path(__file__).resolve().parents[2] / "contracts" / "fixtures"


def test_parse_unified_webhook_fixture():
    payload = json.loads((FIXTURES / "webhook-event-envelope.json").read_text())
    body = json.dumps(payload, separators=(",", ":")).encode()
    event = parse_unified_webhook(payload, body)
    assert event.event_type == "payment.succeeded"
    assert event.event_id.startswith("evt_")
    assert extract_invoice_reference(event) == "ext-inv-rider-8842"


def test_create_webhook_router_dispatches_subscription_event():
    payload = json.loads((FIXTURES / "webhook-subscription-updated.json").read_text())
    body = json.dumps(payload, separators=(",", ":")).encode()
    event = parse_unified_webhook(payload, body)
    seen: list[str] = []

    def on_updated(obj, ev):
        seen.append(str(obj.get("subscription_id")))

    route = create_webhook_router({"subscription.updated": on_updated})
    assert route(event, payload) is True
    assert seen == ["c3d4e5f6-a7b8-9012-cdef-123456789012"]


def test_process_unified_webhook_verifies_signature():
    payload = json.loads((FIXTURES / "webhook-event-envelope.json").read_text())
    body = json.dumps(payload, separators=(",", ":")).encode()
    ts = int(time.time())
    sig = compute_unified_fikashop_signature("test-secret", ts, body)
    header = f"t={ts},v1={sig}"
    handler = InMemoryUnifiedWebhookHandler()
    result = process_unified_webhook(
        raw_body=body,
        fikashop_signature=header,
        secret="test-secret",
        handler=handler,
    )
    assert result.status_code == 200
    assert handler.events[0][0] == "payment.succeeded"


def test_webhook_event_types_cover_full_v1_catalog():
    assert len(WEBHOOK_EVENT_TYPES) == 27
    assert "checkout.session.completed" in WEBHOOK_EVENT_TYPES
    assert "invoice.fiscal.accepted" in WEBHOOK_EVENT_TYPES
    assert "wallet.transfer_succeeded" in WEBHOOK_EVENT_TYPES
    assert "invoice.deleted" in WEBHOOK_EVENT_TYPES


def _signed(body: bytes, secret: str = "test-secret"):
    ts = int(time.time())
    sig = compute_unified_fikashop_signature(secret, ts, body)
    return f"t={ts},v1={sig}"


def test_process_unified_webhook_rejects_missing_and_invalid_signature():
    payload = json.loads((FIXTURES / "webhook-event-envelope.json").read_text())
    body = json.dumps(payload, separators=(",", ":")).encode()
    handler = InMemoryUnifiedWebhookHandler()

    missing = process_unified_webhook(
        raw_body=body, fikashop_signature="", secret="test-secret", handler=handler
    )
    assert missing.status_code == 403

    invalid = process_unified_webhook(
        raw_body=body,
        fikashop_signature=_signed(body, secret="wrong-secret"),
        secret="test-secret",
        handler=handler,
    )
    assert invalid.status_code == 403
    assert handler.events == []


def test_process_unified_webhook_duplicate_delivery_is_acknowledged():
    payload = json.loads((FIXTURES / "webhook-event-envelope.json").read_text())
    body = json.dumps(payload, separators=(",", ":")).encode()
    header = _signed(body)
    handler = InMemoryUnifiedWebhookHandler()

    first = process_unified_webhook(
        raw_body=body, fikashop_signature=header, secret="test-secret", handler=handler
    )
    second = process_unified_webhook(
        raw_body=body, fikashop_signature=header, secret="test-secret", handler=handler
    )
    assert first.status_code == 200
    assert second.status_code == 200
    assert second.body == {"received": True, "duplicate": True}
    assert len(handler.events) == 1


def test_process_unified_webhook_without_secret_skips_verification():
    # Blank endpoint secret => unsigned deliveries (documented behavior).
    payload = json.loads((FIXTURES / "webhook-event-envelope.json").read_text())
    body = json.dumps(payload, separators=(",", ":")).encode()
    handler = InMemoryUnifiedWebhookHandler()
    result = process_unified_webhook(
        raw_body=body, fikashop_signature="", secret=None, handler=handler
    )
    assert result.status_code == 200


def test_derive_event_id_fallback_matches_ts_shape():
    from fikashop_gateway import derive_event_id

    body = b'{"invoice_id":"inv-1","status":"Confirmed"}'
    payload = json.loads(body)
    event_id = derive_event_id(payload, body)
    assert event_id.startswith("invoice:inv-1:status:confirmed:sha256:")
    assert derive_event_id(payload, body) == event_id
