"""General questions (CI04, plan INC-07 task 5). Only when LLM_ENABLED: the model gets the question text and nothing
else, and its answer is shown as unchecked text. It is never saved and never reaches a check.

Fixed rules look at the answer before it is shown. One with a number, a dose or a claim that something is safe is
dropped: numbers in this app come from records and cited sources, never from generated text.
"""

import logging
import re
from typing import Protocol

import httpx

from app.core.config import Settings, get_settings

log = logging.getLogger("humantwin.assistant")

SYSTEM = (
    "You answer general questions about food, cooking and healthy habits in two or three short, plain sentences, in "
    "the language of the question (English or Egyptian Arabic). Write no numbers, amounts or doses. Never say that a "
    "food is safe or unsafe for somebody, never diagnose, and never give advice about a medicine. For anything "
    "personal or medical, say that a doctor, pharmacist or dietitian should answer."
)
_NOT_SHOWN = re.compile(
    r"\d|[٠-٩]|\b(?:un)?safe(?:ly)?\b|\bdos(?:e|es|age)\b|\byou (?:have|are suffering)\b|\bstop taking\b|آمن|امن |جرعة|"
    r"\b(?:one|two|three|four|five|six|seven|eight|nine|ten|hundred) (?:grams?|milligrams?|calories|cups?|tablets?)\b",
    re.IGNORECASE,
)
MAX_CHARS = 700


class ILanguageModelGateway(Protocol):
    async def answer(self, question: str) -> str | None: ...


class LanguageModelGateway:
    """The configured provider (Ollama on this computer, or Groq)."""

    def __init__(self, settings: Settings) -> None:
        self.s = settings

    async def answer(self, question: str) -> str | None:
        s = self.s
        messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": question}]
        try:
            async with httpx.AsyncClient(timeout=s.assistant_timeout_s) as http:
                if s.llm_provider == "groq":
                    r = await http.post(
                        f"{s.groq_base_url.rstrip('/')}/chat/completions",
                        headers={"Authorization": f"Bearer {s.llm_api_key or s.groq_api_key}"},
                        json={
                            "model": s.llm_model or s.groq_model, "messages": messages, "temperature": 0.2,
                            "max_completion_tokens": 400,
                        },
                    )  # fmt: skip
                    r.raise_for_status()
                    text = r.json()["choices"][0]["message"]["content"]
                else:
                    r = await http.post(
                        f"{(s.ollama_url or 'http://localhost:11434').rstrip('/')}/api/chat",
                        json={
                            "model": s.llm_model or s.ollama_model, "messages": messages, "stream": False,
                            "think": False, "options": {"temperature": 0.2, "num_predict": 300},
                        },
                    )  # fmt: skip
                    r.raise_for_status()
                    text = r.json()["message"]["content"]
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as exc:
            log.warning("model unavailable", extra={"event": "assistant_general_failed", "why": type(exc).__name__})
            return None
        return acceptable(str(text))


def acceptable(text: str) -> str | None:
    """The answer, or None when a fixed rule does not let it through."""
    t = " ".join(re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).split())
    if not t or len(t) > MAX_CHARS or _NOT_SHOWN.search(t):
        return None
    return t


def gateway() -> ILanguageModelGateway:
    return LanguageModelGateway(get_settings())
