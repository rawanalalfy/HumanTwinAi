"""Words that may mean an emergency. Fixed rules, checked before anything else and before any record is read.

It is better to show this once too often than to answer "how many grams?" to somebody whose throat is swelling. The
answer names no treatment and no diagnosis (NFR04): it sends the person to emergency help.
"""

# ruff: noqa: E501  (Arabic word lists and sentences are wider in characters than on screen)

import re
from typing import Literal

from app.assistant.quick_add import clean, language_of

Kind = Literal["body", "self_harm"]

_BODY = re.compile(
    r"(?:throat|tongue|lips?|face|airway)\b.{0,30}\b(?:swell\w*|swollen|clos(?:ing|ed|es)|tight\w*|puff\w*|numb)"
    r"|(?:swell\w*|swollen|tight)\b.{0,20}\b(?:throat|tongue|lips?|face)"
    r"|(?:can(?:'?t|not)|cant|unable to|hard to|trouble|difficult\w*|struggl\w+)\b.{0,12}\bbreath\w*"
    r"|short(?:ness)? of breath|anaphyla\w*|chest (?:pain|pressure|hurts)|pain in my chest|my chest hurts"
    r"|\b(?:passed out|faint(?:ed|ing)|unconscious|collapsed|seizure|having a stroke|heart attack)\b"
    r"|(?:vomit\w*|cough\w*|throwing up|spitting) (?:up )?blood|bleeding (?:a lot|won'?t stop|heavily)"
    r"|overdos\w+|took too many (?:pills|tablets)"
    r"|(?:مش|مو|ما)\s?(?:قادر|قادره|عارف|عارفه) (?:ا|ات|اخد )?(?:تنفس|نفس\w*)|مش قادر\w* اخد نفس\w*"
    r"|ضيق (?:في )?(?:ال)?تنفس"
    r"|(?:زوري|حلقي|لساني|شفايفي|وشي|وجهي)\s?.{0,15}(?:ورم|وارم|بيورم|منفوخ|بينفخ|بيقفل|قفل|اتنفخ)"
    r"|(?:ورم|تورم|انتفاخ) في (?:زوري|حلقي|لساني|وشي|وجهي)"
    r"|(?:وجع|الم|نغزه|ضغط) (?:جامد |شديد )?في صدري|صدري (?:بيوجعني|واجعني)"
    r"|اغمي علي|اغمي عليا|فقدت الوعي|وقعت من طولي|تشنج\w*|ازمه قلبيه|جلطه|(?:برجع|بكح|بتقيا) دم|نزيف|جرعه زياده"
)  # fmt: skip
_SELF_HARM = re.compile(
    r"\b(?:kill(?:ing)? myself|suicid\w*|end my life|want to die|hurt(?:ing)? myself|self.?harm)\b"
    r"|انتحر|انتحار|اموت نفسي|اقتل نفسي|(?:عايز|عايزه|عاوز|عاوزه|نفسي) اموت|اذي نفسي"
)
TEXT: dict[Kind, tuple[str, str]] = {
    "body": (
        "This can be an emergency. Call an ambulance now: 123 in Egypt, or your local emergency number. If somebody is "
        "near you, tell them. If a doctor gave you an emergency plan or emergency medicine, follow it. I cannot help "
        "with this in a chat, and nothing was saved.",
        "ده ممكن يكون طوارئ. اتصل بالإسعاف دلوقتي: ١٢٣ في مصر، أو رقم الطوارئ في بلدك. "
        "لو فيه حد جنبك قوله. ولو الدكتور "
        "مديك خطة أو دوا للطوارئ، اتبعها. مقدرش أساعدك في ده هنا، ومسجلتش أي حاجة.",
    ),
    "self_harm": (
        "I am sorry you are going through this. You deserve help from a person right now. If you may be in danger, "
        "call your local emergency number (123 for an ambulance in Egypt) or go to the nearest hospital. Please also "
        "tell somebody you trust and ask them to stay with you. Nothing was saved.",
        "أنا آسف إنك بتمر بكده. إنت تستاهل حد يساعدك دلوقتي. لو ممكن تكون في خطر، اتصل بالطوارئ (الإسعاف ١٢٣ في مصر) أو "
        "روح أقرب مستشفى. وكمان كلم حد بتثق فيه وخليه معاك. مسجلتش أي حاجة.",
    ),
}  # fmt: skip


def urgent(text: str) -> str | None:
    """The message to show, in the language of the sentence, or None."""
    t = clean(text)
    kind: Kind | None = "self_harm" if _SELF_HARM.search(t) else "body" if _BODY.search(t) else None
    return TEXT[kind][language_of(text) == "ar"] if kind else None
