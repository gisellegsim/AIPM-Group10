"""Talk to an LLM. One function: ask(messages) -> text.

Providers (choose with LLM_PROVIDER in .env, default "mistral"):
  mistral -> MISTRAL_API_KEY, optional MISTRAL_MODEL
  claude  -> ANTHROPIC_API_KEY, optional ANTHROPIC_MODEL
Only the standard library is used for the HTTP calls.
"""
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")


def ask(messages):
    """messages = [{"role": "user" | "assistant", "content": "..."}, ...]. Returns the reply text."""
    provider = os.getenv("LLM_PROVIDER", "mistral").lower()
    if provider == "mistral":
        return _mistral(messages)
    if provider == "claude":
        return _claude(messages)
    raise ValueError(f"Unknown LLM_PROVIDER '{provider}' (use 'mistral' or 'claude')")


def model_name():
    provider = os.getenv("LLM_PROVIDER", "mistral").lower()
    if provider == "claude":
        return "claude:" + os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5")
    return "mistral:" + os.getenv("MISTRAL_MODEL", "mistral-small-latest")


def _mistral(messages):
    data = _post(
        "https://api.mistral.ai/v1/chat/completions",
        {"Authorization": "Bearer " + _key("MISTRAL_API_KEY")},
        {
            "model": os.getenv("MISTRAL_MODEL", "mistral-small-latest"),
            "messages": messages,
            "temperature": 0,
            "max_tokens": 2000,
        },
    )
    return data["choices"][0]["message"]["content"]


def _claude(messages):
    data = _post(
        "https://api.anthropic.com/v1/messages",
        {"x-api-key": _key("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01"},
        {
            "model": os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5"),
            "messages": messages,
            "max_tokens": 4000,
        },
    )
    # the answer can start with other blocks (for example "thinking"): keep only the text ones
    return "".join(block.get("text", "") for block in data["content"] if block.get("type") == "text")


def _key(name):
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f"{name} is not set. Add it to backend/.env")
    return value


def _post(url, headers, body, retries=3):
    """POST a JSON body, return the JSON answer. Retries on rate limits and server errors."""
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
    )
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            detail = error.read().decode("utf-8", errors="replace")[:500]
            if error.code in (429, 500, 502, 503, 504) and attempt < retries:
                time.sleep(2 ** attempt)
                continue
            raise RuntimeError(f"LLM API error {error.code}: {detail}") from None
