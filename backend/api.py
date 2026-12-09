"""HTTP API for the front end.

  uvicorn api:app --port 8000          (from the backend/ folder)

One route does the work: POST /api/chat  {"message": "...", "conversationId": "..."}
The conversation is kept in memory under its id, so the passenger can answer a question of the model.
The reply has the shape of ChatAnswer in src/lib/rag.ts.
"""
import os
import re
import threading
import time
import uuid
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from docs import load_documents
from llm import model_name
from pipeline import Conversation

FORM_URL = (
    "https://www.sbb.ch/fr/aide-et-contact/remboursement-indemnisation/"
    "remboursements-indemnisations/indemnisation-cas-retard/formulaire-retard.html"
)
MAX_CONVERSATIONS = 200

app = FastAPI(title="SBB delay compensation assistant")
app.add_middleware(
    CORSMiddleware,
    # the Vite dev server of the front end, on any local port (the Figma Make template uses 8443)
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_origins=[o for o in os.getenv("CORS_ORIGINS", "").split(",") if o],
    allow_methods=["*"],
    allow_headers=["*"],
)

DOCUMENTS = load_documents()


class ChatRequest(BaseModel):
    message: str
    customerId: Optional[str] = None
    conversationId: Optional[str] = None


# ---------- conversations kept in memory ----------

_conversations = {}  # id -> {"conversation", "lock", "last_used"}
_store_lock = threading.Lock()


def new_conversation():
    return Conversation()


def get_conversation(conversation_id):
    with _store_lock:
        entry = _conversations.get(conversation_id)
        if entry is None:
            if len(_conversations) >= MAX_CONVERSATIONS:  # forget the least recently used one
                oldest = min(_conversations, key=lambda k: _conversations[k]["last_used"])
                del _conversations[oldest]
            entry = _conversations[conversation_id] = {
                "conversation": new_conversation(),
                "lock": threading.Lock(),
            }
        entry["last_used"] = time.time()
        return entry


# ---------- the document behind a source ----------

def document_info(doc_id):
    """(title, url) of a document, read from its metadata block."""
    text = DOCUMENTS.get(doc_id, "")
    title = re.search(r"^Title:\s*(.+)$", text, re.MULTILINE)
    url = re.search(r"https?://\S+", text)
    title = re.sub(r"^\d+[a-z]?\s*-\s*", "", title.group(1).strip()) if title else f"Document {doc_id}"
    issuer = re.search(r"^Issuer:\s*(.+)$", text, re.MULTILINE)
    if issuer and issuer.group(1).lower().startswith("team note"):
        return f"{title} (team note)", ""  # our own rules sheet: no web page of its own to open
    return title, url.group(0) if url else ""


def page_url(doc_id, section, default):
    """Document 2 is made of several FOT pages [A]..[E]: link the page of the section's chapter."""
    if doc_id != "2" or not section:
        return default
    text = DOCUMENTS["2"]
    pages = dict(re.findall(r"^\s*\[([A-E])\]\s+(https?://\S+)", text, re.MULTILINE))
    chapter = section.split(".")[0]
    for line in text.splitlines():
        match = re.match(rf"##\s+{chapter}\.\s.*\[([A-E][^\]]*)\]\s*$", line)
        if match:
            return pages.get(re.findall(r"[A-E]", match.group(1))[0], default)
    return default


def find_section(doc_id, section, focus=None):
    """(heading, excerpt) of a section such as '1.1' of a document, or ('', '')."""
    text = DOCUMENTS.get(doc_id, "")
    lines = text.splitlines()
    for i, line in enumerate(lines):
        match = re.match(rf"#{{2,4}}\s+{re.escape(section)}\.?\s+(.+)$", line.strip())
        if not match:
            continue
        body = []
        for following in lines[i + 1:]:
            if re.match(r"#{2,4}\s", following.strip()):
                break
            body.append(following)
        body = " ".join(re.sub(r"^\s*[-*]\s*", "", b).strip() for b in body if b.strip())
        body = body.replace('"', "").replace("  ", " ")
        if focus and focus.lower() in body.lower():  # start at the sentence that holds the words
            at = body.lower().find(focus.lower())
            body = body[body.rfind(". ", 0, at) + 2:] if body.rfind(". ", 0, at) >= 0 else body
        if len(body) > 320:  # cut at the end of a sentence if possible
            cut = body[:320]
            body = (cut[: cut.rfind(". ") + 1] if ". " in cut[100:] else cut.rstrip() + "...")
        heading = re.sub(r"\s*\[[A-E, ]+\]\s*$", "", match.group(1).strip())  # "[B, C]" = FOT page letters
        return heading.rstrip("."), body
    return "", ""


# ---------- cleaning the model's text for the screen ----------

CITATION_PART = re.compile(r"^\s*(?:documents?\s*)?(\d+[a-z]?)\s*(?:[,\-–]\s*(?:sections?\s*|§\s*)?(\d+(?:\.\d+)*))?\s*$", re.I)


def take_citations(text):
    """Remove [document, section] citations from the text. Returns (text, [(doc, section), ...])."""
    found = []

    def replace(match):
        parts = [CITATION_PART.match(p) for p in match.group(1).split(";")]
        if not all(parts):
            return match.group(0)  # not a citation
        found.extend((p.group(1).lower(), p.group(2) or "") for p in parts)
        return ""

    text = re.sub(r"\s*\[([^\[\]]{1,60})\]", replace, text)
    return text, list(dict.fromkeys(found))


SOURCES_HEADING = r"""(?:\n\s*-{3,}[ \t]*)?\n\s*[*_#>\s]*(?:sources?|quellen|quellenangaben|fonti|fuentes|références|references)(?=[*_]*\s*:|[*_]*[ \t]*(?:\n|$))[*_]*:?[*_]*"""  # "Sources:" even when the model translates it


def take_source_list(text):
    """Cut the 'Sources:' list off the text. Returns (text, [doc ids])."""
    parts = re.split(SOURCES_HEADING, text, maxsplit=1, flags=re.I)
    ids = re.findall(r"^\W*(?:(?:document|dokument|documento|doc)\w*\.?\s*)?(\d+[a-z]?)(?:\s*[-–—:,)]|\.(?!\d))", parts[1], re.MULTILINE | re.I) if len(parts) > 1 else []
    return parts[0], list(dict.fromkeys(i.lower() for i in ids))


def drop_links(text):
    """The screen has its own buttons: no web address stays in the text."""
    lines = []
    for line in text.splitlines():
        if "http" in line:
            line = re.sub(r"\[([^\]]*)\]\(\s*https?://[^)]*\)", "", line)
            line = re.sub(r"https?://\S+", "", line)
            line = re.sub(r"\s*[:\-–]\s*\.?\s*$", ".", line).replace(" .", ".")
            line = re.sub(r"\s{2,}", " ", line).strip()
            if len(re.findall(r"\w+", line)) < 3:  # nothing left of the sentence
                if lines and re.search(r"\s*:\s*$", lines[-1]):  # "...the form:" or "...en ligne :" announced the link
                    lines[-1] = re.sub(r"\s*:\s*$", ".", lines[-1])
                continue
        lines.append(line)
    return "\n".join(lines)


def drop_leaked_labels(text):
    """Lines the model leaves behind: '*None*', 'Extra clarification: none'."""
    keep = []
    for line in text.splitlines():
        if re.match(r"^\W*(extra clarification\W*)?none\W*$", line.strip(), re.I):
            continue  # "*None*", "Extra clarification: none"
        if re.match(r"^\W*outcome\W*:", line.strip(), re.I):
            continue  # "Outcome: eligible"
        keep.append(re.sub(r"^(\W*)extra clarification\s*:\s*", r"\1", line, flags=re.I))  # keep the sentence
    return re.sub(r"\n{3,}", "\n\n", "\n".join(keep)).strip()


def clean_text(text):
    """Returns (text for the screen, [(doc, section)], [doc ids of the Sources list])."""
    text, listed = take_source_list(text)
    text, cited = take_citations(text)
    text = drop_leaked_labels(drop_links(text))
    text = re.sub(r"(?:\n\s*-{3,}\s*)+$", "", text).strip()  # a "---" the model left before the end
    return text, cited, listed


# The rule behind each verdict, for when the model cites nothing: (document, section).
RULE_SOURCES = {
    "eligible": [("1", "1.1"), ("1", "1.2")],
    "below_minimum": [("1", "1.1")],
    "delay_too_short": [("1", "1.1"), ("9", "1.1")],
    "deadline": [("1", "1.2"), ("9", "1.2")],
    "deadline_passed": [("1", "1.2"), ("9", "1.2")],
    "transport_mode": [("9", "1.3"), ("2", "3.8")],
    "journey_not_made": [("9", "1.4")],
    "ticket_after_delay": [("9", "1.4"), ("2", "3.7")],
}


# A travelcard (GA...) gets the pro rata daily value, not a percentage: show where the rules say so.
TRAVELCARD_SOURCES = [("10", "1.2"), ("1", "1.1", "pro rata")]


def source_entry(doc_id, section="", focus=None):
    if doc_id not in DOCUMENTS:
        return None
    title, url = document_info(doc_id)
    heading, excerpt = find_section(doc_id, section, focus) if section else ("", "")
    return {
        "id": f"doc-{doc_id}-{section or 'all'}",
        "title": heading or title,
        "document": title,
        "url": page_url(doc_id, section, url) if url else "",
        "section": f"{section} {heading}".strip() if section else "",
        "excerpt": excerpt,
    }


def build_sources(cited, listed, rule_pairs=(), doc_ids=()):
    """What the model cited; else the rule the code applied; else the documents listed or consulted."""
    for pairs in (cited, rule_pairs):
        sources = [e for e in (source_entry(*pair) for pair in pairs) if e]
        sources = list({e["id"]: e for e in sources}.values())  # one entry per document section
        if sources:
            return sources
    for ids in (listed, doc_ids):
        sources = [e for e in (source_entry(d) for d in ids) if e]
        if sources:
            return sources
    return []


# ---------- from the pipeline's result to the front end's answer ----------

TICKET_NAMES = {"single_ticket": "Single ticket", "travelcard": "Travelcard"}

# Hotel, taxi, meals, refunds...: always the same message, whatever the model wrote.
SPECIAL_CASE_TEXT = {
    "English": "This is a special case (for example a hotel, taxi, meal or ticket refund) that needs a more precise explanation of your situation. Please contact SBB directly through the online form.",
    "French": "Il s'agit d'un cas particulier (par exemple un hôtel, un taxi, un repas ou un remboursement de billet) qui nécessite une explication plus précise de votre situation. Merci de contacter directement les CFF via le formulaire en ligne.",
    "German": "Dies ist ein Sonderfall (zum Beispiel Hotel, Taxi, Mahlzeit oder Rückerstattung eines Billetts), der eine genauere Erklärung Ihrer Situation erfordert. Bitte wenden Sie sich direkt über das Online-Formular an die SBB.",
    "Italian": "Si tratta di un caso particolare (ad esempio hotel, taxi, pasto o rimborso del biglietto) che richiede una spiegazione più precisa della vostra situazione. Vi preghiamo di contattare direttamente le FFS tramite il modulo online.",
}


def screen_status(result):
    """eligible | not_eligible | special | question: what the screen has to show."""
    if result["status"] == "NEED_USER_INFO":
        return "question"
    if (result.get("data") or {}).get("topic") == "other_right":
        return "special"  # hotel, taxi, meals...: sent to the online form
    assessment = result.get("assessment") or {}
    status = assessment.get("status", "unclear")
    if status == "need_info":
        return "question"
    if status in ("eligible", "not_eligible"):
        return status
    return "special"  # not settled by the rules (unclear) or hotel/taxi/meals: one label, the online form


def to_answer(conversation_id, result, seconds=0.0):
    data = result.get("data") or {}
    assessment = result.get("assessment") or {}
    status = screen_status(result)
    text, cited, listed = clean_text(result["text"])
    rule_pairs = []
    if status == "eligible":
        rule_pairs = RULE_SOURCES["eligible"]
        if assessment.get("reason") == "travelcard":
            cited = TRAVELCARD_SOURCES + list(cited)
    elif status == "not_eligible":
        rule_pairs = RULE_SOURCES.get(assessment.get("reason") or "", [])
    doc_ids = result.get("doc_ids", [])
    other_right = data.get("topic") == "other_right"
    if status == "special" and other_right:  # hotel, taxi, meals: fixed text in the passenger's language
        text = SPECIAL_CASE_TEXT.get(result.get("language"), SPECIAL_CASE_TEXT["English"])
    if status == "question" or (status == "special" and other_right):
        cited, listed, rule_pairs, doc_ids = [], [], [], []
    return {
        "messageId": str(uuid.uuid4()),
        "conversationId": conversation_id,
        "status": status,
        "language": result.get("language"),
        "eligible": status == "eligible",
        "compensationAmount": assessment.get("amount"),
        "currency": "CHF",
        "summary": text,
        "reason": assessment.get("reason"),
        "percent": assessment.get("percent"),
        "deadline": assessment.get("deadline"),
        "formUrl": FORM_URL if status == "special" or data.get("topic") == "both" else None,
        "extractedTrip": {
            "origin": data.get("origin"),
            "destination": data.get("destination"),
            "travelDate": assessment.get("travel_date") if assessment else data.get("travel_date"),
            "scheduledDeparture": data.get("scheduled_departure"),
            "delayMinutes": data.get("delay_minutes"),
            "ticketType": TICKET_NAMES.get(data.get("ticket_kind")),
            "ticketPrice": data.get("ticket_price_chf"),
        },
        "sources": build_sources(cited, listed, rule_pairs, doc_ids),
        "documents": result.get("doc_ids", []),
        "elapsedSeconds": round(seconds, 1),
    }


# ---------- routes ----------

STARTED = time.time()


@app.get("/api/health")
def health():
    # python files edited after the server started: the running code is older than the files
    code_files = Path(__file__).parent.glob("*.py")
    outdated = any(f.stat().st_mtime > STARTED for f in code_files)
    return {"ok": True, "model": model_name(), "documents": sorted(DOCUMENTS), "restart_needed": outdated}


@app.post("/api/chat")
def chat(request: ChatRequest):
    message = request.message.strip()
    if not message:
        raise HTTPException(status_code=400, detail="Empty message")
    conversation_id = request.conversationId or str(uuid.uuid4())
    entry = get_conversation(conversation_id)
    started = time.time()
    try:
        with entry["lock"]:  # one message at a time per conversation
            result = entry["conversation"].say(message)
    except Exception as error:  # model unreachable, missing key, no answer...
        print(f"[chat] {type(error).__name__}: {error}")
        raise HTTPException(status_code=502, detail=f"{type(error).__name__}: {error}")
    return to_answer(conversation_id, result, time.time() - started)
