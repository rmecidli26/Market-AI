"""Reads uploaded tables from .xlsx, .csv and .sql files into (headers, rows).

SQL files are NEVER executed. Only ``INSERT INTO table (col, ...) VALUES (...), (...);`` statements are
parsed, literal by literal (strings, numbers, NULL, TRUE/FALSE, DATE '...'); anything else is rejected.
That way a dump from another POS / ERP system can be uploaded safely.
"""
from __future__ import annotations

import csv
import io
import re

from openpyxl import Workbook, load_workbook

from .excel import MAX_FILE_BYTES, MAX_ROWS


class TableError(ValueError):
    """code = stable error code shown to the user."""


KINDS = {".xlsx": "xlsx", ".xls": "xls", ".csv": "csv", ".txt": "csv", ".sql": "sql"}


def kind_of(filename: str | None) -> str:
    name = (filename or "").lower()
    for ext, kind in KINDS.items():
        if name.endswith(ext):
            return kind
    raise TableError("UNSUPPORTED_FILE")


def read_table(filename: str | None, content: bytes) -> tuple[list[str], list[tuple]]:
    if not content:
        raise TableError("EMPTY_FILE")
    if len(content) > MAX_FILE_BYTES:
        raise TableError("FILE_TOO_LARGE")
    kind = kind_of(filename)
    if kind == "xlsx":
        return _read_xlsx(content)
    if kind == "xls":
        return _read_xls(content)
    text = _decode(content)
    if kind == "csv":
        return _read_csv(text)
    try:
        return _read_sql(text)
    except IndexError:
        raise TableError("SQL_SYNTAX")


def to_xlsx(headers: list[str], rows: list[tuple]) -> bytes:
    """Re-packs any table as .xlsx so the existing validated Excel importers can be reused unchanged."""
    wb = Workbook()
    ws = wb.active
    ws.append(list(headers))
    for r in rows:
        ws.append(list(r))
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ------------------------------------------------------------------ readers
def _decode(content: bytes) -> str:
    for enc in ("utf-8-sig", "cp1254", "cp1251", "latin-1"):
        try:
            return content.decode(enc)
        except UnicodeDecodeError:
            continue
    raise TableError("UNREADABLE_TEXT")


def _read_xlsx(content: bytes):
    if content[:2] != b"PK":
        raise TableError("NOT_XLSX")
    try:
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise TableError("UNREADABLE_XLSX") from exc
    it = wb.worksheets[0].iter_rows(values_only=True)
    try:
        headers = [str(h).strip() if h is not None else "" for h in next(it)]
    except StopIteration:
        raise TableError("NO_HEADER")
    rows = []
    for r in it:
        if r is None or all(v is None or str(v).strip() == "" for v in r):
            continue
        rows.append(tuple(r))
        if len(rows) > MAX_ROWS:
            raise TableError("TOO_MANY_ROWS")
    wb.close()
    return headers, rows


def _read_xls(content: bytes):
    """Legacy Excel 97-2003 (.xls) through xlrd."""
    if content[:8] != b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":  # OLE2 signature
        raise TableError("NOT_XLS")
    try:
        import xlrd
    except ImportError as exc:
        raise TableError("XLS_NOT_SUPPORTED") from exc
    try:
        book = xlrd.open_workbook(file_contents=content)
    except Exception as exc:
        raise TableError("UNREADABLE_XLS") from exc
    sh = book.sheet_by_index(0)
    if sh.nrows == 0:
        raise TableError("NO_HEADER")

    def cell(c):
        if c.ctype == xlrd.XL_CELL_DATE:
            return xlrd.xldate.xldate_as_datetime(c.value, book.datemode).date()
        if c.ctype == xlrd.XL_CELL_EMPTY:
            return None
        if c.ctype == xlrd.XL_CELL_NUMBER and float(c.value).is_integer():
            return int(c.value)
        return c.value

    headers = [str(cell(c) or "").strip() for c in sh.row(0)]
    rows = [tuple(cell(c) for c in sh.row(i)) for i in range(1, sh.nrows)]
    rows = [r for r in rows if any(v not in (None, "") for v in r)]
    if len(rows) > MAX_ROWS:
        raise TableError("TOO_MANY_ROWS")
    return headers, rows


def rename(headers: list[str], mapping: dict | None) -> list[str]:
    """Column mapping chosen in the UI: {"Header in the file": "target_field"}."""
    if not mapping:
        return headers
    return [mapping.get(h) or h for h in headers]


def _read_csv(text: str):
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(text), dialect)
    try:
        headers = [h.strip() for h in next(reader)]
    except StopIteration:
        raise TableError("NO_HEADER")
    rows = []
    for r in reader:
        if not r or all(not c.strip() for c in r):
            continue
        rows.append(tuple(c.strip() if c.strip() != "" else None for c in r))
        if len(rows) > MAX_ROWS:
            raise TableError("TOO_MANY_ROWS")
    return headers, rows


_TOKEN = re.compile(r"""
    (?P<ws>\s+|--[^\n]*|/\*.*?\*/)
  | (?P<str>(?:[EeNn])?'(?:[^']|'')*')
  | (?P<num>[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)
  | (?P<qid>"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\])
  | (?P<word>[A-Za-z_][A-Za-z0-9_$.]*)
  | (?P<sym>[(),;])
  | (?P<other>[=*:+\-/<>!%~^|&@#.])
""", re.X | re.S)


def _tokens(text: str):
    pos = 0
    while pos < len(text):
        m = _TOKEN.match(text, pos)
        if not m:
            raise TableError("SQL_SYNTAX")
        pos = m.end()
        kind = m.lastgroup
        if kind == "ws":
            continue
        yield kind, m.group(kind)


def _read_sql(text: str):
    """Collects the rows of every INSERT ... VALUES statement. Columns must be named."""
    toks = list(_tokens(text))
    i, headers, rows = 0, None, []

    def word(k):
        return toks[k][0] == "word" and toks[k][1].upper()

    def ident(v: str) -> str:
        v = v.strip('"`[]').replace('""', '"')
        return v.split(".")[-1]

    while i < len(toks):
        if word(i) in ("SET", "BEGIN", "COMMIT", "START") or toks[i] == ("sym", ";"):
            while i < len(toks) and toks[i] != ("sym", ";"):  # harmless session statements of dump files
                i += 1
            i += 1
            continue
        if word(i) != "INSERT":
            raise TableError("SQL_ONLY_INSERT")
        i += 1
        if word(i) != "INTO":
            raise TableError("SQL_SYNTAX")
        i += 2  # INTO <table>
        if i >= len(toks) or toks[i] != ("sym", "("):
            raise TableError("SQL_NEED_COLUMNS")
        cols = []
        i += 1
        while toks[i] != ("sym", ")"):
            if toks[i][0] in ("word", "qid"):
                cols.append(ident(toks[i][1]))
            i += 1
        i += 1
        if headers is None:
            headers = cols
        elif [c.lower() for c in cols] != [c.lower() for c in headers]:
            raise TableError("SQL_MIXED_COLUMNS")
        if word(i) != "VALUES":
            raise TableError("SQL_ONLY_VALUES")
        i += 1
        while True:
            if toks[i] != ("sym", "("):
                raise TableError("SQL_SYNTAX")
            i += 1
            vals = []
            while toks[i] != ("sym", ")"):
                kind, v = toks[i]
                if kind == "sym" and v == ",":
                    i += 1
                    continue
                if kind == "str":
                    vals.append(v[v.index("'") + 1:-1].replace("''", "'"))
                elif kind == "num":
                    vals.append(float(v) if any(c in v for c in ".eE") else int(v))
                elif kind == "word" and v.upper() == "NULL":
                    vals.append(None)
                elif kind == "word" and v.upper() in ("TRUE", "FALSE"):
                    vals.append(v.upper() == "TRUE")
                elif kind == "word" and v.upper() in ("DATE", "TIMESTAMP") and toks[i + 1][0] == "str":
                    i += 1
                    s = toks[i][1]
                    vals.append(s[s.index("'") + 1:-1])
                else:
                    raise TableError("SQL_ONLY_LITERALS")  # no functions, sub-queries or expressions
                i += 1
            i += 1
            if len(vals) != len(headers):
                raise TableError("SQL_COLUMN_COUNT")
            rows.append(tuple(vals))
            if len(rows) > MAX_ROWS:
                raise TableError("TOO_MANY_ROWS")
            if i < len(toks) and toks[i] == ("sym", ","):
                i += 1
                continue
            break
        if i < len(toks) and toks[i] == ("sym", ";"):
            i += 1
    if headers is None:
        raise TableError("SQL_NO_INSERT")
    return headers, rows


ALLOWED_TABLES = {"products", "categories", "inventory_batches", "discount_groups", "discount_rules", "app_settings"}


def read_sql_tables(content: bytes, allowed: set[str] = ALLOWED_TABLES) -> dict[str, tuple[list[str], list[tuple]]]:
    """Several INSERT statements for several tables (full database file) -> {table: (headers, rows)}.
    Only allow-listed tables; DROP / DELETE / UPDATE / TRUNCATE / SELECT / functions are rejected."""
    if len(content) > MAX_FILE_BYTES * 4:
        raise TableError("FILE_TOO_LARGE")
    text = _decode(content)
    out: dict[str, tuple[list[str], list[tuple]]] = {}
    for stmt in _split_statements(text):
        if not stmt.strip():
            continue
        head = re.match(r"\s*INSERT\s+INTO\s+([A-Za-z_][\w.\"`]*)", stmt, re.I)
        if not head:
            first = (re.match(r"\s*(\w+)", stmt) or [None, "?"])[1].upper()
            if first in ("SET", "BEGIN", "COMMIT", "START"):
                continue
            raise TableError("SQL_ONLY_INSERT")
        table = head.group(1).strip('"`').split(".")[-1].lower()
        if table not in allowed:
            raise TableError("SQL_TABLE_NOT_ALLOWED")
        try:
            headers, rows = _read_sql(stmt)
        except IndexError:
            raise TableError("SQL_SYNTAX")
        if table in out:
            if [h.lower() for h in out[table][0]] != [h.lower() for h in headers]:
                raise TableError("SQL_MIXED_COLUMNS")
            out[table][1].extend(rows)
        else:
            out[table] = (headers, list(rows))
    if not out:
        raise TableError("SQL_NO_INSERT")
    return out


def _split_statements(text: str) -> list[str]:
    """Splits on ; outside quotes and comments."""
    parts, buf, i, n = [], [], 0, len(text)
    while i < n:
        c = text[i]
        if c == "'":
            j = i + 1
            while j < n:
                if text[j] == "'" and j + 1 < n and text[j + 1] == "'":
                    j += 2
                    continue
                if text[j] == "'":
                    break
                j += 1
            buf.append(text[i:j + 1])
            i = j + 1
            continue
        if text.startswith("--", i):
            j = text.find("\n", i)
            i = n if j < 0 else j + 1
            buf.append("\n")
            continue
        if text.startswith("/*", i):
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c == ";":
            parts.append("".join(buf))
            buf = []
            i += 1
            continue
        buf.append(c)
        i += 1
    if "".join(buf).strip():
        parts.append("".join(buf))
    return parts
