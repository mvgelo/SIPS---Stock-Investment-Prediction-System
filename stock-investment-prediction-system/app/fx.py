"""USD -> PHP conversion rate (cached). Live from a free ECB-based API, with a fixed fallback."""
import json
import threading
import time
import urllib.request

from . import config

_SOURCES = (
    ("https://api.frankfurter.dev/v1/latest?base=USD&symbols=PHP", "frankfurter.dev"),
    ("https://api.frankfurter.app/latest?from=USD&to=PHP", "frankfurter.app"),
)
_lock = threading.Lock()
_state = {"at": 0.0, "ok": False, "value": None}


def _fetch():
    for url, label in _SOURCES:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "sips-app/1.0"})
            with urllib.request.urlopen(req, timeout=3) as resp:
                data = json.loads(resp.read().decode())
            return {"rate": float(data["rates"]["PHP"]), "date": data.get("date"), "source": label}
        except Exception:
            continue
    return None


def get_rate():
    """{'rate': 61.82, 'date': '2026-10-22' | None, 'source': 'frankfurter.dev' | 'fallback'}"""
    with _lock:
        age = time.time() - _state["at"]
        ttl = config.FX_CACHE_SECONDS if _state["ok"] else 600      # retry failures sooner
        if _state["value"] is None or age > ttl:
            got = _fetch()
            _state.update(at=time.time(), ok=got is not None,
                          value=got or {"rate": config.DEFAULT_USD_PHP, "date": None, "source": "fallback"})
        return dict(_state["value"])
