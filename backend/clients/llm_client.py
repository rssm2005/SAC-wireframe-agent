import os
import requests
from typing import Optional, List, Dict, Any
from rich.console import Console

import config
from clients.gemini_discovery import get_top_gemini_models

console = Console()


def _call_gemini(model: str, system_prompt: str, user_prompt: str, api_key: Optional[str] = None) -> str:
    """Calls Google Gemini REST API."""
    key_to_use = api_key or config.GEMINI_API_KEY
    if not key_to_use:
        raise ValueError("GEMINI_API_KEY is missing.")

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key_to_use}"

    payload = {
        "system_instruction": {
            "parts": [{"text": system_prompt}]
        },
        "contents": [{
            "parts": [{"text": user_prompt}]
        }],
        "generationConfig": {
            "responseMimeType": "application/json"
        }
    }

    timeout = int(os.getenv("GEMINI_TIMEOUT_SECONDS", "60"))
    response = requests.post(url, headers={"Content-Type": "application/json"}, json=payload, timeout=timeout)
    response.raise_for_status()

    data = response.json()
    try:
        parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])
        text = parts[0].get("text")
        if text:
            return text
        raise ValueError(f"No text parts returned in candidate: {data}")
    except (KeyError, IndexError, TypeError) as e:
        raise ValueError(f"Unexpected response format from Gemini: {data}") from e


def _call_openai_compatible(url: str, api_key: str, model: str, system_prompt: str, user_prompt: str) -> str:
    """Calls OpenAI-compatible endpoints like Groq and OpenRouter."""
    if not api_key:
        raise ValueError("API Key is missing for this provider.")

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json"
    }

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt}
        ],
        "response_format": {"type": "json_object"}
    }

    response = requests.post(url, headers=headers, json=payload, timeout=30)
    response.raise_for_status()

    data = response.json()
    try:
        return data["choices"][0]["message"]["content"]
    except (KeyError, IndexError) as e:
        raise ValueError(f"Unexpected response format: {data}") from e


def _route_provider(provider: str, model: str, system_prompt: str, user_prompt: str, api_key: Optional[str] = None) -> str:
    """Routes the request to the correct API client implementation."""
    provider_lower = provider.lower()

    if "gemini" in provider_lower:
        return _call_gemini(model, system_prompt, user_prompt, api_key=api_key)

    elif "groq" in provider_lower:
        return _call_openai_compatible(
            url="https://api.groq.com/openai/v1/chat/completions",
            api_key=api_key or config.GROQ_API_KEY,
            model=model,
            system_prompt=system_prompt,
            user_prompt=user_prompt
        )

    elif "openrouter" in provider_lower:
        return _call_openai_compatible(
            url="https://openrouter.ai/api/v1/chat/completions",
            api_key=api_key or config.OPENROUTER_API_KEY,
            model=model,
            system_prompt=system_prompt,
            user_prompt=user_prompt
        )

    else:
        raise ValueError(f"Unknown provider configured: {provider}")


def _default_key_for_provider(provider: Optional[str]) -> Optional[str]:
    p = (provider or "").lower()
    if "gemini" in p:
        return config.GEMINI_API_KEY
    if "groq" in p:
        return config.GROQ_API_KEY
    if "openrouter" in p:
        return config.OPENROUTER_API_KEY
    return None


def generate_recommendation(system_prompt: str, user_prompt: str) -> Optional[str]:
    """
    Attempts to generate a response iterating through the multi-key dynamic fallback chain.
    """
    chain: List[Dict[str, Any]] = []

    gemini_keys = []
    if config.GEMINI_API_KEY:
        gemini_keys.append({"id": "Key 1", "key": config.GEMINI_API_KEY})
    if config.GEMINI_API_KEY_2:
        gemini_keys.append({"id": "Key 2", "key": config.GEMINI_API_KEY_2})

    has_legacy_override = bool(config.PRIMARY_PROVIDER and config.PRIMARY_MODEL)

    if has_legacy_override:
        legacy_steps = [
            ("PRIMARY", config.PRIMARY_PROVIDER, config.PRIMARY_MODEL),
            ("SECONDARY", config.SECONDARY_PROVIDER, config.SECONDARY_MODEL),
            ("THIRD", config.THIRD_PROVIDER, config.THIRD_MODEL),
            ("FOURTH", config.FOURTH_PROVIDER, config.FOURTH_MODEL),
        ]
        for tier, prov, mod in legacy_steps:
            if prov and mod:
                chain.append({
                    "tier": tier,
                    "provider": prov,
                    "model": mod,
                    "api_key": _default_key_for_provider(prov),
                    "label": f"{prov.upper()} ({mod})"
                })
    else:
        if gemini_keys:
            top_models = get_top_gemini_models(gemini_keys[0]["key"], limit=4)
            tier_names = ["PRIMARY", "SECONDARY", "THIRD", "FOURTH"]

            for i, model in enumerate(top_models):
                tier_label = tier_names[i] if i < len(tier_names) else f"TIER-{i+1}"
                for k_info in gemini_keys:
                    chain.append({
                        "tier": tier_label,
                        "provider": "gemini",
                        "model": model,
                        "api_key": k_info["key"],
                        "label": f"GEMINI ({k_info['id']} - {model})"
                    })

        if config.GROQ_API_KEY:
            chain.append({
                "tier": "FALLBACK-GROQ",
                "provider": "groq",
                "model": config.GROQ_MODEL,
                "api_key": config.GROQ_API_KEY,
                "label": f"GROQ ({config.GROQ_MODEL})"
            })

        if config.OPENROUTER_API_KEY:
            chain.append({
                "tier": "FALLBACK-OPENROUTER",
                "provider": "openrouter",
                "model": config.OPENROUTER_MODEL,
                "api_key": config.OPENROUTER_API_KEY,
                "label": f"OPENROUTER ({config.OPENROUTER_MODEL})"
            })

    for step in chain:
        tier = step["tier"]
        provider = step["provider"]
        model = step["model"]
        api_key = step.get("api_key")
        label = step.get("label", f"{provider.upper()} ({model})")

        console.print(f"[bold cyan][Prescriptive Agent][/bold cyan] Attempting {tier} LLM: [bold white]{label}[/bold white]")

        try:
            result = _route_provider(provider, model, system_prompt, user_prompt, api_key=api_key)
            console.print(f"[bold green][Prescriptive Agent] Successfully generated JSON response using {label} (Model: {model})![/bold green]")
            return result
        except Exception as e:
            console.print(f"[bold yellow][Prescriptive Agent] [WARN] Failed using {label}. Reason: {e}[/bold yellow]")
            console.print("[dim]Falling back to next provider in chain...[/dim]")

    console.print("[bold red][Prescriptive Agent] [ERROR] ALL LLM PROVIDERS IN THE FALLBACK CHAIN FAILED.[/bold red]")
    return None
