"""Every translation key used by the frontend exists in BOTH locales (az, en), and both locales have the same keys."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parents[2] / "frontend" / "src"
pytestmark = pytest.mark.skipif(not SRC.exists(), reason="frontend sources not present")


def _flat(d: dict, p: str = "") -> dict:
    out = {}
    for k, v in d.items():
        if isinstance(v, dict):
            out.update(_flat(v, f"{p}{k}."))
        else:
            out[f"{p}{k}"] = v
    return out


def _locale(lang: str) -> dict:
    merged: dict = {}
    for f in sorted((SRC / "locales" / lang).glob("*.json")):
        part = _flat(json.loads(f.read_text(encoding="utf-8")))
        assert not set(part) & set(merged), f"{f.name}: key defined twice"
        merged.update(part)
    return merged


def _has(m: dict, k: str) -> bool:
    return k in m or f"{k}_one" in m or f"{k}_other" in m


def test_locales_have_the_same_keys():
    az, en = _locale("az"), _locale("en")
    assert set(az) == set(en), {"only_az": sorted(set(az) - set(en))[:20], "only_en": sorted(set(en) - set(az))[:20]}
    assert all(str(v).strip() for v in az.values()) and all(str(v).strip() for v in en.values())


def test_every_used_key_is_translated():
    used = set()
    for f in SRC.rglob("*.tsx"):
        used |= set(re.findall(r"""\bt\(\s*['"]([a-zA-Z0-9_.]+)['"]""", f.read_text(encoding="utf-8")))
    for lang in ("az", "en"):
        m = _locale(lang)
        missing = sorted(k for k in used if not _has(m, k))
        assert not missing, f"{lang}: {missing[:30]}"


def test_azerbaijani_is_the_default_language():
    text = (SRC / "i18n" / "index.ts").read_text(encoding="utf-8")
    assert "lng: saved === 'en' ? 'en' : 'az'" in text and "fallbackLng: 'az'" in text
