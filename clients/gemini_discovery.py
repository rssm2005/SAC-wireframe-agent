"""
Standalone Dynamic Gemini Model Discovery & Priority Ranking.
Caches discovered models to '.gemini_models_cache.json' in the project root with a 24-hour TTL.
"""

import time
import json
import requests
from pathlib import Path
from typing import List, Dict, Any
from rich.console import Console

console = Console()

PREFERRED_MODELS_PRIORITY = [
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-2.0-flash-001",
    "gemini-1.5-flash",
    "gemini-1.5-flash-001",
    "gemini-1.5-flash-002",
    "gemini-flash-latest",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash-lite",
    "gemini-2.0-flash-lite-preview-02-05",
    "gemini-flash-lite-latest",
    "gemini-1.5-flash-8b",
    "gemini-2.5-pro",
    "gemini-2.0-flash-thinking-exp",
    "gemini-2.0-flash-thinking-exp-1219",
    "gemini-pro-latest",
    "gemini-1.5-pro",
    "gemini-1.5-pro-001",
    "gemini-1.5-pro-002",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite",
    "gemini-3.1-pro-preview",
]

EXCLUDED_KEYWORDS = [
    "tts",
    "image",
    "vision",
    "embedding",
    "tuning",
    "customtools",
    "audio",
]

DEFAULT_FALLBACK_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-1.5-flash",
    "gemini-2.5-flash-lite",
]

_MODEL_CACHE: Dict[str, Dict[str, Any]] = {}
CACHE_TTL_SECONDS = 86400
CACHE_FILE = Path(__file__).resolve().parent.parent / ".gemini_models_cache.json"


def _load_disk_cache() -> Dict[str, Any]:
    if CACHE_FILE.exists():
        try:
            return json.loads(CACHE_FILE.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def _save_disk_cache(data: Dict[str, Any]) -> None:
    try:
        CACHE_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")
    except Exception:
        pass


def _get_key_hash(api_key: str) -> str:
    if not api_key:
        return ""
    if len(api_key) <= 8:
        return api_key[:2] + "****"
    return api_key[:4] + "..." + api_key[-4:]


def discover_available_gemini_models(api_key: str, timeout: int = 10) -> List[Dict[str, Any]]:
    """Fetches raw model metadata from Google's v1beta/models endpoint."""
    if not api_key:
        return []

    url = f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}"
    try:
        response = requests.get(url, timeout=timeout)
        if response.status_code == 200:
            return response.json().get("models", [])
        console.print(
            f"[yellow][Gemini Discovery] Warning: Discovery returned HTTP {response.status_code} "
            f"for key {_get_key_hash(api_key)}: {response.text[:120]}[/yellow]"
        )
        return []
    except Exception as exc:
        console.print(
            f"[yellow][Gemini Discovery] Warning: Failed to fetch models for key {_get_key_hash(api_key)}: {exc}[/yellow]"
        )
        return []


def get_top_gemini_models(api_key: str, limit: int = 4, force_refresh: bool = False) -> List[str]:
    """
    Returns the top N verified working Gemini models for the given API key.
    Checks RAM cache, then disk cache, then live API discovery.
    """
    if not api_key:
        return []

    key_hash = _get_key_hash(api_key)
    now = time.time()

    if not force_refresh and key_hash in _MODEL_CACHE:
        entry = _MODEL_CACHE[key_hash]
        if now - entry["timestamp"] < CACHE_TTL_SECONDS:
            return entry["models"]

    if not force_refresh:
        disk_data = _load_disk_cache()
        if key_hash in disk_data:
            entry = disk_data[key_hash]
            if now - entry.get("timestamp", 0) < CACHE_TTL_SECONDS:
                _MODEL_CACHE[key_hash] = entry
                return entry["models"]

    raw_models = discover_available_gemini_models(api_key)
    if not raw_models:
        _MODEL_CACHE[key_hash] = {"models": DEFAULT_FALLBACK_MODELS[:limit], "timestamp": now}
        return DEFAULT_FALLBACK_MODELS[:limit]

    valid_names = []
    for m in raw_models:
        name = m.get("name", "").replace("models/", "").strip()
        methods = m.get("supportedGenerationMethods", [])
        if not name or "generateContent" not in methods:
            continue
        if any(excl in name.lower() for excl in EXCLUDED_KEYWORDS):
            continue
        valid_names.append(name)

    valid_set = set(valid_names)
    ranked = [m for m in PREFERRED_MODELS_PRIORITY if m in valid_set]
    for m in valid_names:
        if m not in ranked:
            ranked.append(m)

    top_models = ranked[:limit] if ranked else DEFAULT_FALLBACK_MODELS[:limit]
    entry = {"models": top_models, "timestamp": now}
    _MODEL_CACHE[key_hash] = entry
    disk_data = _load_disk_cache()
    disk_data[key_hash] = entry
    _save_disk_cache(disk_data)
    return top_models
