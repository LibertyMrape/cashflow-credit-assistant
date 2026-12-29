"""Parse and normalise merchant transaction data.

Accepts CSV, JSON, Excel (.xlsx), Word (.docx) and PDF statements with
flexible column names (typical of bank, mobile-money and point-of-sale
exports). Title rows above the table, separate money-in and money-out
columns, "CR"/"DR" suffixes and day-first dates are all handled. Returns a
canonical DataFrame with the columns:

    timestamp (datetime64), amount (float, > 0), direction ("in" | "out"),
    counterparty (str), channel (str), description (str)
"""

from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from collections.abc import Iterable
from typing import Any
from xml.etree import ElementTree

import pandas as pd

CANONICAL_COLUMNS = ["timestamp", "amount", "direction", "counterparty", "channel", "description"]

_ALIASES: dict[str, list[str]] = {
    "timestamp": ["timestamp", "datetime", "date_time", "date", "transaction_date", "time_stamp", "created_at"],
    "time": ["time", "transaction_time"],
    "amount": ["amount", "value", "amt", "transaction_amount", "total"],
    "direction": ["direction", "type", "dr_cr", "flow", "transaction_type", "credit_debit"],
    "counterparty": [
        "counterparty",
        "party",
        "customer",
        "payer",
        "payee",
        "msisdn",
        "account",
        "other_party",
        "sender_receiver",
        "from_to",
        "beneficiary",
        "recipient",
        "mobile_number",
    ],
    "channel": ["channel", "source", "method", "payment_method"],
    "description": [
        "description",
        "details",
        "narration",
        "memo",
        "reference",
        "note",
        "particulars",
        "transaction_details",
        "transaction_description",
    ],
    # Statements that split money in and money out into two columns.
    "credit": ["credit", "credits", "credit_amount", "paid_in", "money_in", "deposit", "deposits", "received", "cr"],
    "debit": ["debit", "debits", "debit_amount", "paid_out", "money_out", "withdrawal", "withdrawals", "sent", "dr"],
    # Running balance after each transaction, used only to check that the statement adds up.
    "balance": [
        "balance",
        "running_balance",
        "balance_after",
        "closing_balance",
        "available_balance",
        "ledger_balance",
    ],
}
_TIMESTAMP_EXTRA = ["value_date", "posting_date", "trans_date", "txn_date", "date_and_time", "transaction_date_time"]
_ALIASES["timestamp"] += _TIMESTAMP_EXTRA

SUPPORTED_EXTENSIONS = (".csv", ".txt", ".json", ".xlsx", ".xlsm", ".docx", ".pdf")
SUPPORTED_LABEL = "CSV, Excel (.xlsx), Word (.docx), PDF or JSON"

_IN_WORDS = {"in", "credit", "cr", "inflow", "received", "receive", "sale", "sales", "deposit", "c"}
_OUT_WORDS = {"out", "debit", "dr", "outflow", "sent", "send", "payment", "withdrawal", "purchase", "expense", "d"}


class IngestError(ValueError):
    """Raised when uploaded data cannot be interpreted."""


def _key(name: Any) -> str:
    """'Transaction Date' -> 'transaction_date', 'Amount (USD)' -> 'amount_usd'."""
    return re.sub(r"[^a-z0-9]+", "_", str(name).strip().lower()).strip("_")


def _find(columns: Iterable[str], key: str) -> str | None:
    lookup: dict[str, str] = {}
    for c in columns:
        lookup.setdefault(_key(c), c)
    for alias in _ALIASES[key]:
        if alias in lookup:
            return lookup[alias]
    # Allow a currency or unit after the name, e.g. "amount_usd" or "credit_zwg", but not "value_date".
    for alias in _ALIASES[key]:
        for k, c in lookup.items():
            rest = k[len(alias) + 1 :]
            if len(alias) > 2 and k.startswith(alias + "_") and _UNIT.match(rest) and rest not in _NOT_UNITS:
                return c
    return None


_UNIT = re.compile(r"^[a-z]{2,4}$")
_NOT_UNITS = {"date", "time", "no", "id", "ref", "type", "code", "desc"}


_MONEY_JUNK = re.compile(r"[^0-9.\-]")


def _money(values: pd.Series) -> tuple[pd.Series, pd.Series]:
    """Parse amounts like '1,250.50', '$4.20', '(212.50)', '-5' or '300.00 CR'.

    Returns the signed amounts and the direction implied by a CR/DR suffix (or None).
    """
    text = values.astype(object).where(values.notna(), "").astype(str).str.strip()
    lower = text.str.lower()
    hint = pd.Series(
        ["in" if re.search(r"\bcr\.?$", t) else "out" if re.search(r"\bdr\.?$", t) else None for t in lower],
        index=values.index,
        dtype=object,
    )
    negative = text.str.startswith("(") & text.str.endswith(")")
    cleaned = text.str.replace(_MONEY_JUNK, "", regex=True)
    amount = pd.to_numeric(cleaned, errors="coerce")
    amount = amount.where(~negative, -amount.abs())
    return amount, hint


_DMY = re.compile(r"^\s*(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})")


def _parse_dates(ts: pd.Series) -> pd.Series:
    """Parse mixed date formats, reading 03/04/2026 day-first unless the data says otherwise."""
    sample = ts.dropna().astype(str).head(500)
    matches = [m for m in (_DMY.match(v) for v in sample) if m]
    if sample.size and len(matches) >= 0.5 * sample.size:
        firsts = [int(m.group(1)) for m in matches]
        seconds = [int(m.group(2)) for m in matches]
        dayfirst = not (max(seconds) > 12 and max(firsts) <= 12)
        return pd.to_datetime(ts, errors="coerce", dayfirst=dayfirst, format="mixed")
    return pd.to_datetime(ts, errors="coerce", utc=False, format="mixed")


def normalise(df: pd.DataFrame) -> pd.DataFrame:
    """Map an arbitrary transaction table onto the canonical schema."""
    if df is None or df.empty:
        raise IngestError("No transactions found in the uploaded data.")

    ts_col = _find(df.columns, "timestamp")
    amt_col = _find(df.columns, "amount")
    credit_col = _find(df.columns, "credit")
    debit_col = _find(df.columns, "debit")
    split_columns = amt_col is None and credit_col is not None and debit_col is not None and credit_col != debit_col
    if ts_col is None or (amt_col is None and not split_columns):
        raise IngestError(
            "Data must include a date/timestamp column and an amount column "
            "(or separate money-in and money-out columns). "
            f"Found columns: {', '.join(map(str, df.columns))}"
        )

    ts = df[ts_col].astype(str)
    time_col = _find(df.columns, "time")
    if time_col is not None and time_col != ts_col:
        ts = ts + " " + df[time_col].astype(str)
    timestamp = _parse_dates(ts)

    def by_sign(values: pd.Series) -> pd.Series:
        return values.map(lambda a: "out" if pd.notna(a) and a < 0 else "in")

    if split_columns:
        credit, _ = _money(df[credit_col])
        debit, _ = _money(df[debit_col])
        credit, debit = credit.abs().fillna(0), debit.abs().fillna(0)
        amount = credit.where(credit > 0, debit).where((credit > 0) | (debit > 0))
        direction = pd.Series(["in" if c > 0 else "out" for c in credit], index=df.index, dtype=object)
    else:
        amount, suffix = _money(df[amt_col])
        direction = suffix
        dir_col = _find(df.columns, "direction")
        if dir_col is not None:
            words = df[dir_col].astype(str).str.strip().str.lower()
            stated = pd.Series(
                ["in" if w in _IN_WORDS else "out" if w in _OUT_WORDS else None for w in words],
                index=df.index,
                dtype=object,
            )
            direction = stated.fillna(direction)
        # Fall back to the amount sign where nothing else says which way the money went.
        direction = direction.fillna(by_sign(amount))

    def _text(key: str, default: str) -> pd.Series:
        col = _find(df.columns, key)
        if col is None:
            return pd.Series(default, index=df.index)
        return df[col].fillna(default).astype(str).str.strip().replace("", default)

    out = pd.DataFrame(
        {
            "timestamp": timestamp,
            "amount": amount.abs(),
            "direction": direction,
            "counterparty": _text("counterparty", "UNKNOWN"),
            "channel": _text("channel", "mobile_money"),
            "description": _text("description", ""),
        }
    )
    balance_check = _check_balances(df, amount, direction)
    out = out.dropna(subset=["timestamp", "amount"])
    out = out[out["amount"] > 0]
    if out.empty:
        raise IngestError("No valid rows: check the date and amount columns.")
    if len(out) < 10:
        raise IngestError("At least 10 valid transactions are required for an assessment.")
    out = out.sort_values("timestamp").reset_index(drop=True)
    out.attrs = {**df.attrs}
    if balance_check:
        out.attrs["balance_check"] = balance_check
    return out


BALANCE_TOLERANCE = 0.02  # currency units; rounding on statements is to the cent


def _check_balances(df: pd.DataFrame, amount: pd.Series, direction: pd.Series) -> dict[str, Any] | None:
    """Check that each row's running balance equals the previous balance plus or minus the amount.

    Statements list oldest-first or newest-first, so both orders are tried and the better fit is kept.
    Returns None when there is no balance column or too few rows to judge.
    """
    col = _find(df.columns, "balance")
    if col is None:
        return None
    balance, _ = _money(df[col])
    signed = amount.abs().where(direction == "in", -amount.abs())
    rows = pd.DataFrame({"balance": balance, "signed": signed}).dropna().reset_index(drop=True)
    if len(rows) < 5:
        return None
    step = rows["balance"].diff()
    ascending = (step - rows["signed"]).abs()[1:]  # balance[i] = balance[i-1] + amount[i]
    descending = (-step - rows["signed"].shift(1)).abs()[1:]  # newest first: balance[i-1] = balance[i] + amount[i-1]
    errors = (
        ascending if (ascending > BALANCE_TOLERANCE).sum() <= (descending > BALANCE_TOLERANCE).sum() else descending
    )
    bad = errors[errors > BALANCE_TOLERANCE]
    examples = [
        f"Row {i + 1}: balance {rows['balance'][i]:,.2f} is {errors[i]:,.2f} away from what the amounts give"
        for i in bad.index[:3]
    ]
    return {"rows": int(len(rows)), "breaks": int(len(bad)), "examples": examples}


def _cell(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e15:
        return str(value)
    if hasattr(value, "isoformat"):
        return value.isoformat(sep=" ") if hasattr(value, "hour") else value.isoformat()
    return " ".join(str(value).split())


def _is_header(row: list[str]) -> bool:
    cols = [c for c in row if c]
    if len(cols) < 2 or _find(cols, "timestamp") is None:
        return False
    return _find(cols, "amount") is not None or (_find(cols, "credit") is not None and _find(cols, "debit") is not None)


def rows_to_frame(rows: list[list[Any]]) -> pd.DataFrame | None:
    """Find the transaction table inside rows of cells (title rows, page headers and totals are skipped).

    Returns None when no row looks like a header with a date and an amount.
    """
    table = [[_cell(c) for c in r] for r in rows]
    start = next((i for i, r in enumerate(table) if _is_header(r)), None)
    if start is None:
        return None
    header = table[start]
    keep = [i for i, h in enumerate(header) if h]
    names, seen = [], {}
    for i in keep:
        name = header[i]
        seen[name] = seen.get(name, 0) + 1
        names.append(name if seen[name] == 1 else f"{name}_{seen[name]}")
    body = []
    for r in table[start + 1 :]:
        if not any(r):
            continue
        if r[: len(header)] == header:  # header repeated on every page
            continue
        r = (r + [""] * len(header))[: len(header)]
        body.append([r[i] for i in keep])
    return pd.DataFrame(body, columns=names)


def _from_tables(tables: Iterable[list[list[Any]]], kind: str) -> pd.DataFrame:
    """Join every table that carries transactions (a statement often spans several pages or sheets)."""
    frames: list[pd.DataFrame] = []
    for t in tables:
        frame = rows_to_frame(t)
        if frame is None:
            continue
        if frames and list(frame.columns) != list(frames[0].columns):
            if len(frame.columns) == len(frames[0].columns):
                frame.columns = frames[0].columns
            else:
                continue
        frames.append(frame)
    if not frames:
        raise IngestError(
            f"I couldn't find a transaction table in this {kind}. It needs a header row with a date "
            "column and an amount column (or money-in and money-out columns)."
        )
    return normalise(pd.concat(frames, ignore_index=True))


def from_csv_bytes(content: bytes) -> pd.DataFrame:
    text = content.decode("utf-8-sig", errors="replace")
    try:
        df = pd.read_csv(io.StringIO(text))
    except Exception:  # pragma: no cover - pandas error types vary
        df = None
    if df is not None and _find(df.columns, "timestamp") is not None:
        return normalise(df)
    # Bank exports often put the account name and period above the table, and some use ; or tabs.
    for delimiter in (",", ";", "\t", "|"):
        frame = rows_to_frame(list(csv.reader(io.StringIO(text), delimiter=delimiter)))
        if frame is not None:
            return normalise(frame)
    if df is not None:
        return normalise(df)  # raises the usual message about missing columns
    raise IngestError("Could not read the CSV file. It needs a header row with a date and an amount column.")


def from_xlsx_bytes(content: bytes) -> pd.DataFrame:
    try:
        from openpyxl import load_workbook

        book = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise IngestError("Could not open the Excel file. Save it as .xlsx and try again.") from exc
    try:
        sheets = [[list(r) for r in ws.iter_rows(values_only=True)] for ws in book.worksheets]
    finally:
        book.close()
    return _from_tables(sheets, "Excel file")


_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def from_docx_bytes(content: bytes) -> pd.DataFrame:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            root = ElementTree.fromstring(z.read("word/document.xml"))
    except Exception as exc:
        raise IngestError("Could not open the Word document. Save it as .docx and try again.") from exc
    tables = []
    for tbl in root.iter(f"{_W}tbl"):
        rows = []
        for tr in tbl.iter(f"{_W}tr"):
            cells = []
            for tc in tr.findall(f"{_W}tc"):
                paras = ["".join(t.text or "" for t in p.iter(f"{_W}t")) for p in tc.iter(f"{_W}p")]
                cells.append(" ".join(x for x in paras if x))
            rows.append(cells)
        tables.append(rows)
    if not tables:
        raise IngestError(
            "This Word document has no table. Put the transactions in a table with a date and an amount column."
        )
    return _from_tables(tables, "Word document")


MAX_PDF_PAGES = 60

_PDF_DATE = re.compile(r"D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?")


def _pdf_date(value: Any) -> str | None:
    """'D:20260301120000+02'00'' -> '2026-03-01T12:00:00' (offset ignored; both dates use the same clock)."""
    if isinstance(value, bytes):
        value = value.decode("latin-1", "ignore")
    m = _PDF_DATE.match(str(value or "").strip())
    if not m:
        return None
    y, mo, d, h, mi, s = (int(g) if g else default for g, default in zip(m.groups(), (0, 1, 1, 0, 0, 0), strict=True))
    try:
        from datetime import datetime

        return datetime(y, mo, d, h, mi, s).isoformat()
    except ValueError:
        return None


def _meta_text(value: Any) -> str:
    if isinstance(value, bytes):
        value = value.decode("latin-1", "ignore")
    return " ".join(str(value or "").split())[:120]


def pdf_document_facts(content: bytes, meta: dict[str, Any]) -> dict[str, Any]:
    """What the file itself says about how it was made, for the edited-document check."""
    return {
        "kind": "pdf",
        "producer": _meta_text(meta.get("Producer")),
        "creator": _meta_text(meta.get("Creator")),
        "created": _pdf_date(meta.get("CreationDate")),
        "modified": _pdf_date(meta.get("ModDate")),
        # Each incremental save appends a new end-of-file marker.
        "saves": content.count(b"%%EOF"),
    }


def from_pdf_bytes(content: bytes) -> pd.DataFrame:
    try:
        import pdfplumber

        pdf = pdfplumber.open(io.BytesIO(content))
    except Exception as exc:
        raise IngestError("Could not open the PDF. If it is password-protected, remove the password first.") from exc
    try:
        if len(pdf.pages) > MAX_PDF_PAGES:
            raise IngestError(f"This PDF has more than {MAX_PDF_PAGES} pages. Send a shorter period.")
        ruled: list[list[list[Any]]] = []
        text_aligned: list[list[list[Any]]] = []
        for page in pdf.pages:
            ruled += page.extract_tables()
            text_aligned += page.extract_tables({"vertical_strategy": "text", "horizontal_strategy": "text"})
        has_text = any((page.extract_text() or "").strip() for page in pdf.pages[:3])
        meta = dict(pdf.metadata or {})
    finally:
        pdf.close()
    document = pdf_document_facts(content, meta)
    if not has_text:
        raise IngestError(
            "This PDF looks like a scanned image. Send the statement your bank or wallet exports as PDF, Excel or CSV."
        )
    # Prefer tables drawn with lines; fall back to columns lined up with spaces.
    for candidate in (ruled, text_aligned):
        try:
            frame = _from_tables(candidate, "PDF")
        except IngestError:
            continue
        frame.attrs["document"] = document
        return frame
    raise IngestError(
        "I couldn't find a transaction table in this PDF. It needs a header row with a date column "
        "and an amount column (or money-in and money-out columns)."
    )


def from_records(records: list[dict[str, Any]]) -> pd.DataFrame:
    return normalise(pd.DataFrame.from_records(records))


def from_json_bytes(content: bytes) -> pd.DataFrame:
    try:
        payload = json.loads(content.decode("utf-8-sig"))
    except Exception as exc:
        raise IngestError(f"Could not parse JSON: {exc}") from exc
    if isinstance(payload, dict):
        payload = payload.get("transactions", payload.get("data"))
    if not isinstance(payload, list):
        raise IngestError("JSON must be a list of transactions or an object with a 'transactions' list.")
    return from_records(payload)


def detect_kind(filename: str, content: bytes) -> str | None:
    """Work out the file type from its first bytes, falling back to the extension."""
    head = content[:8]
    if head.startswith(b"%PDF"):
        return "pdf"
    if head.startswith(b"PK"):
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as z:
                names = z.namelist()
        except zipfile.BadZipFile:
            return None
        if any(n.startswith("word/") for n in names):
            return "docx"
        if any(n.startswith("xl/") for n in names):
            return "xlsx"
        return None
    if head.startswith(b"\xd0\xcf\x11\xe0"):
        return "legacy-office"
    name = (filename or "").lower()
    if name.endswith(".json") or content.lstrip()[:1] in (b"[", b"{"):
        return "json"
    if name.endswith((".csv", ".txt")) or not name:
        return "csv"
    return None


def from_upload(filename: str, content: bytes) -> pd.DataFrame:
    kind = detect_kind(filename, content)
    if kind == "pdf":
        return from_pdf_bytes(content)
    if kind == "docx":
        return from_docx_bytes(content)
    if kind == "xlsx":
        return from_xlsx_bytes(content)
    if kind == "json":
        return from_json_bytes(content)
    if kind == "csv":
        return from_csv_bytes(content)
    if kind == "legacy-office":
        raise IngestError("Old .xls and .doc files aren't supported. Save the file as .xlsx or .docx and try again.")
    raise IngestError(f"Unsupported file type: upload a {SUPPORTED_LABEL} file.")
