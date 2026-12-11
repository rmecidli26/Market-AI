"""Minimal PostgreSQL wire-protocol client used ONLY by the test-suite when psycopg is unavailable.

It speaks the simple-query protocol over a socket (trust/cleartext/md5 auth) and renders
``%(name)s`` parameters client-side with proper literal quoting, mimicking the subset of the
psycopg 3 API that ``app.db.Db`` uses: ``execute(sql, params)`` -> cursor with ``fetchall``,
``fetchone`` and ``rowcount``. Production always uses psycopg.
"""
from __future__ import annotations

import datetime as dt
import decimal
import hashlib
import json
import re
import socket
import struct


class DatabaseError(Exception):
    def __init__(self, fields: dict):
        self.sqlstate = fields.get("C")
        self.fields = fields
        super().__init__(f"{fields.get('S')} {self.sqlstate}: {fields.get('M')}")


def _literal(v) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        return repr(v) + "::float8"
    if isinstance(v, decimal.Decimal):
        return f"{v}::numeric"
    if isinstance(v, dt.datetime):
        return f"'{v.isoformat()}'::timestamptz"
    if isinstance(v, dt.date):
        return f"'{v.isoformat()}'::date"
    if isinstance(v, (list, tuple)):
        return "ARRAY[" + ",".join(_literal(x) for x in v) + "]"
    if isinstance(v, (dict,)):
        v = json.dumps(v)
    s = str(v).replace("'", "''")
    return f"'{s}'"


_PARAM = re.compile(r"%\((\w+)\)s|%%")


def render(sql: str, params: dict | None) -> str:
    if not params:
        return sql
    return _PARAM.sub(lambda m: "%" if m.group(0) == "%%" else _literal(params[m.group(1)]), sql)


_CONV = {
    16: lambda s: s == "t", 20: int, 21: int, 23: int, 26: int, 700: float, 701: float, 1700: decimal.Decimal,
    1082: dt.date.fromisoformat,
    1114: lambda s: dt.datetime.fromisoformat(s),
}


def _ts(s: str):
    # '2026-11-26 10:00:00.123+00' -> add minutes to offset for fromisoformat
    if re.search(r"[+-]\d\d$", s):
        s += ":00"
    return dt.datetime.fromisoformat(s)


_CONV[1184] = _ts


class Cursor:
    def __init__(self, rows, rowcount):
        self._rows, self.rowcount = rows, rowcount

    def fetchall(self):
        return self._rows

    def fetchone(self):
        return self._rows[0] if self._rows else None


class Connection:
    def __init__(self, path: str, port: int, user: str, database: str, password: str = ""):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.connect(f"{path}/.s.PGSQL.{port}")
        self.buf = b""
        self.in_tx = False
        params = b"user\0" + user.encode() + b"\0database\0" + database.encode() + b"\0client_encoding\0UTF8\0TimeZone\0UTC\0\0"
        body = struct.pack("!I", 196608) + params
        self.sock.sendall(struct.pack("!I", len(body) + 4) + body)
        while True:
            t, payload = self._read()
            if t == b"R":
                code = struct.unpack("!I", payload[:4])[0]
                if code == 3:
                    self._send(b"p", password.encode() + b"\0")
                elif code == 5:
                    salt = payload[4:8]
                    inner = hashlib.md5(password.encode() + user.encode()).hexdigest().encode()
                    self._send(b"p", b"md5" + hashlib.md5(inner + salt).hexdigest().encode() + b"\0")
            elif t == b"E":
                raise DatabaseError(self._fields(payload))
            elif t == b"Z":
                break

    def _send(self, t: bytes, body: bytes):
        self.sock.sendall(t + struct.pack("!I", len(body) + 4) + body)

    def _recv(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("closed")
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def _read(self):
        t = self._recv(1)
        ln = struct.unpack("!I", self._recv(4))[0]
        return t, self._recv(ln - 4)

    @staticmethod
    def _fields(payload: bytes) -> dict:
        out = {}
        for part in payload.split(b"\0"):
            if part:
                out[chr(part[0])] = part[1:].decode("utf-8", "replace")
        return out

    def _simple(self, sql: str):
        self._send(b"Q", sql.encode() + b"\0")
        rows, cols, rowcount, err = [], [], -1, None
        while True:
            t, p = self._read()
            if t == b"T":
                n = struct.unpack("!H", p[:2])[0]
                pos, cols = 2, []
                for _ in range(n):
                    end = p.index(b"\0", pos)
                    name = p[pos:end].decode()
                    oid = struct.unpack("!I", p[end + 7:end + 11])[0]
                    cols.append((name, oid))
                    pos = end + 19
                rows = []
            elif t == b"D":
                n = struct.unpack("!H", p[:2])[0]
                pos, row = 2, {}
                for i in range(n):
                    ln = struct.unpack("!i", p[pos:pos + 4])[0]
                    pos += 4
                    if ln == -1:
                        row[cols[i][0]] = None
                    else:
                        raw = p[pos:pos + ln].decode()
                        pos += ln
                        conv = _CONV.get(cols[i][1])
                        row[cols[i][0]] = conv(raw) if conv else raw
                rows.append(row)
            elif t == b"C":
                tag = p.rstrip(b"\0").decode().split()
                rowcount = int(tag[-1]) if tag and tag[-1].isdigit() else -1
            elif t == b"E":
                err = DatabaseError(self._fields(p))
            elif t == b"Z":
                if err:
                    raise err
                return rows, rowcount

    def execute(self, sql: str, params: dict | None = None):
        if not self.in_tx:
            self._simple("BEGIN")
            self.in_tx = True
        try:
            rows, rc = self._simple(render(sql, params))
        except DatabaseError:
            self._simple("ROLLBACK")
            self.in_tx = False
            raise
        return Cursor(rows, rc)

    def execute_autocommit(self, sql: str):
        """Run one statement outside a transaction (CREATE/DROP DATABASE)."""
        rows, n = self._simple(sql)
        return Cursor(rows, n)

    def commit(self):
        if self.in_tx:
            self._simple("COMMIT")
            self.in_tx = False

    def rollback(self):
        if self.in_tx:
            self._simple("ROLLBACK")
            self.in_tx = False

    def close(self):
        try:
            self._send(b"X", b"")
        finally:
            self.sock.close()

    def __enter__(self):
        return self

    def __exit__(self, et, ev, tb):
        if et is None:
            self.commit()
        else:
            self.rollback()
        self.close()
