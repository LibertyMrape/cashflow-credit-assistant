import json

import pandas as pd
import pytest

from app import ingest


def _rows(n=12):
    return [
        {"Date": f"2026-03-{i + 1:02d}", "Time": "10:30", "Amount": 10 + i, "Type": "Credit", "Customer": f"C{i}"}
        for i in range(n)
    ]


def test_aliases_and_separate_time_column():
    df = ingest.normalise(pd.DataFrame(_rows()))
    assert list(df.columns) == ingest.CANONICAL_COLUMNS
    assert (df["direction"] == "in").all()
    assert df["timestamp"].iloc[0] == pd.Timestamp("2026-03-01 10:30")
    assert df["counterparty"].iloc[0] == "C0"


def test_signed_amounts_without_direction():
    rows = [{"timestamp": f"2026-03-{i + 1:02d} 09:00", "amount": (-5 if i % 2 else 20)} for i in range(12)]
    df = ingest.normalise(pd.DataFrame(rows))
    assert set(df["direction"]) == {"in", "out"}
    assert (df["amount"] > 0).all()


def test_amounts_with_thousand_separators():
    rows = [{"date": "2026-01-01", "amount": "1,250.50", "direction": "in"}] * 10
    df = ingest.normalise(pd.DataFrame(rows))
    assert df["amount"].iloc[0] == pytest.approx(1250.5)


def test_missing_required_columns():
    with pytest.raises(ingest.IngestError, match="date/timestamp"):
        ingest.normalise(pd.DataFrame({"foo": [1, 2], "bar": [3, 4]}))


def test_too_few_rows():
    with pytest.raises(ingest.IngestError, match="At least 10"):
        ingest.normalise(pd.DataFrame(_rows(3)))


def test_json_payload_shapes():
    body = {"transactions": [{"timestamp": "2026-01-01T08:00:00", "amount": 5, "direction": "in"}] * 10}
    assert len(ingest.from_json_bytes(json.dumps(body).encode())) == 10
    with pytest.raises(ingest.IngestError):
        ingest.from_json_bytes(b'{"nope": 1}')


def test_upload_rejects_unknown_extension():
    with pytest.raises(ingest.IngestError, match="Unsupported"):
        ingest.from_upload("statement.zip", b"\x00\x01binary")


def test_legacy_office_files_get_a_clear_message():
    with pytest.raises(ingest.IngestError, match="xlsx"):
        ingest.from_upload("statement.xls", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 100)
