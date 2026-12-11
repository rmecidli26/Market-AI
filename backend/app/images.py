"""Product image storage: 2 MB limit, file type from magic bytes (never the client's content type), random names."""
from __future__ import annotations

import re
import uuid
from pathlib import Path

from .config import settings as env
from .errors import ApiError

MAX_BYTES = 2 * 1024 * 1024
NAME = re.compile(r"^[a-f0-9-]{36}\.(png|jpg|webp)$")
TYPES = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"}


def sniff(h: bytes) -> str | None:
    if h[:4] == b"\x89PNG":
        return "png"
    if h[:3] == b"\xff\xd8\xff":
        return "jpg"
    if h[:4] == b"RIFF" and h[8:12] == b"WEBP":
        return "webp"
    return None


def _dir() -> Path:
    d = Path(env.uploads_dir) / "products"
    d.mkdir(parents=True, exist_ok=True)
    return d


def store(content: bytes) -> str:
    if not content or len(content) > MAX_BYTES:
        raise ApiError.bad("INVALID_IMAGE", "Image must be between 1 byte and 2 MB")
    ext = sniff(content[:12])
    if ext is None:
        raise ApiError.bad("INVALID_IMAGE", "Only PNG, JPEG and WebP images are accepted")
    name = f"{uuid.uuid4()}.{ext}"
    (_dir() / name).write_bytes(content)
    return f"/api/files/products/{name}"


def load(name: str) -> tuple[Path, str]:
    if not NAME.match(name):  # blocks path traversal
        raise ApiError.not_found("File")
    path = _dir() / name
    if not path.is_file():
        raise ApiError.not_found("File")
    return path, TYPES[name.rsplit(".", 1)[1]]
