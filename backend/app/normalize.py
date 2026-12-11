"""Text normaliser. Must stay identical to market_normalize() (SQL) and TextNormalizer (Java)."""
import re

_SRC = "ÜüÖöÇçŞşĞğİıƏəÉéÈèÊêËëÂâÄäÀàÁáÃãÎîÏïÍíÌìÔôÓóÒòÕõÛûÚúÙùÑñ"
_DST = "UuOoCcSsGgIiEeEeEeEeEeAaAaAaAaAaIiIiIiIiOoOoOoOoUuUuUuNn"
_TABLE = str.maketrans(_SRC, _DST)
_APOS = re.compile(r"['’`´]")
_NON_ALNUM = re.compile(r"[^a-z0-9]+")


def normalize(text: str | None) -> str:
    if not text:
        return ""
    s = str(text).translate(_TABLE).lower()
    s = _APOS.sub("", s)
    s = _NON_ALNUM.sub(" ", s)
    return s.strip()


def clean_display_name(text: str | None) -> str:
    """Tidy a human-readable name: trim and collapse whitespace, keep original letters/case."""
    if text is None:
        return ""
    return re.sub(r"\s+", " ", str(text)).strip()
