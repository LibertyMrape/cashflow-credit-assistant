"""Checks on the statement file itself: running balances and signs of PDF editing."""

from __future__ import annotations

import io

import pandas as pd
from conftest import steady_rows
from fpdf import FPDF

from app import fraud, ingest


def _statement_csv(rows: list[tuple], *, tamper: dict[int, float] | None = None, newest_first: bool = False) -> bytes:
    balance = 1000.0
    lines = []
    for ts, amount, direction, party in rows:
        balance += amount if direction == "in" else -amount
        lines.append(
            [str(ts), amount if direction == "in" else "", amount if direction == "out" else "", party, balance]
        )
    for i, value in (tamper or {}).items():
        lines[i][1] = value  # change the amount but leave the printed balance alone
    if newest_first:
        lines.reverse()
    df = pd.DataFrame(lines, columns=["Date", "Credit", "Debit", "Details", "Balance"])
    return df.to_csv(index=False).encode()


def test_statement_that_adds_up_raises_nothing():
    df = ingest.from_upload("s.csv", _statement_csv(steady_rows(months=3)))
    assert df.attrs["balance_check"]["breaks"] == 0
    assert fraud.detect_balance_breaks(df) is None


def test_newest_first_statements_are_checked_in_their_own_order():
    df = ingest.from_upload("s.csv", _statement_csv(steady_rows(months=3), newest_first=True))
    assert df.attrs["balance_check"]["breaks"] == 0


def test_inflated_credits_break_the_running_balance():
    rows = steady_rows(months=3)
    credits = [i for i, r in enumerate(rows) if r[2] == "in"][:20]
    df = ingest.from_upload("s.csv", _statement_csv(rows, tamper={i: 900.0 for i in credits}))
    flag = fraud.detect_balance_breaks(df)
    assert flag is not None and flag.severity == "high"
    assert flag.count >= 19  # the first row has no earlier balance to compare with
    assert fraud.detect_fraud(df).risk_level == "high"


def test_one_break_is_only_a_note():
    rows = steady_rows(months=3)
    df = ingest.from_upload("s.csv", _statement_csv(rows, tamper={10: 101.0}))
    flag = fraud.detect_balance_breaks(df)
    assert flag is not None and flag.severity == "low"


def test_statement_without_balance_column_is_not_judged(steady_df):
    assert fraud.detect_balance_breaks(steady_df) is None


def _pdf(producer: str, created: str | None = None, modified: str | None = None) -> bytes:
    pdf = FPDF()
    pdf.set_producer(producer)
    pdf.set_creator(producer)
    pdf.add_page()
    pdf.set_font("Helvetica", size=8)
    widths = (40, 25, 25, 45)
    for cells in [("Date", "Amount", "Type", "Customer")] + [
        (f"2026-0{1 + i // 28}-{1 + i % 28:02d} 10:00", "120.00", "in" if i % 2 else "out", f"CUST-{i:03d}")
        for i in range(40)
    ]:
        for w, c in zip(widths, cells, strict=True):
            pdf.cell(w, 5, c, border=1)
        pdf.ln()
    data = bytes(pdf.output())
    if created or modified:
        # fpdf2 writes one CreationDate; rewrite the info dictionary dates so the test controls them.
        info = f"/CreationDate (D:{created or '20260301120000'}) /ModDate (D:{modified or created})".encode()
        data = data.replace(b"/CreationDate", info + b" /X", 1)
    return data


def test_bank_export_pdf_is_not_flagged():
    df = ingest.from_upload("s.pdf", _pdf("Bank Statement Engine 4.2"))
    assert df.attrs["document"]["kind"] == "pdf"
    assert fraud.detect_edited_document(df) is None


def test_pdf_made_with_an_editor_is_flagged():
    df = ingest.from_upload("s.pdf", _pdf("iLovePDF"))
    flag = fraud.detect_edited_document(df)
    assert flag is not None and flag.severity == "medium"
    assert any("iLovePDF" in e for e in flag.evidence)


def test_pdf_edited_long_after_it_was_made_is_flagged_high_with_an_editor():
    df = ingest.from_upload("s.pdf", _pdf("Smallpdf", created="20260301120000", modified="20260320093000"))
    flag = fraud.detect_edited_document(df)
    assert flag is not None and flag.severity == "high"


def test_pdf_dates_are_read():
    assert ingest._pdf_date("D:20260301120000+02'00'") == "2026-03-01T12:00:00"
    assert ingest._pdf_date(b"D:2026") == "2026-01-01T00:00:00"
    assert ingest._pdf_date("garbage") is None


def test_ecocash_style_columns_are_understood():
    csv = io.StringIO()
    rows = steady_rows(months=2)
    pd.DataFrame(
        {
            "Transaction Date Time": [str(r[0]) for r in rows],
            "Amount": [r[1] if r[2] == "in" else -r[1] for r in rows],
            "Sender/Receiver": [r[3] for r in rows],
            "Transaction Details": ["Payment"] * len(rows),
        }
    ).to_csv(csv, index=False)
    df = ingest.from_upload("ecocash.csv", csv.getvalue().encode())
    assert len(df) == len(rows)
    assert df["counterparty"].iloc[0].startswith("CUST-")
    assert set(df["direction"]) == {"in", "out"}
