"""Two-step "LLM routing" RAG pipeline.

Step 1: the LLM reads the user's question and short descriptions of the documents
        (prompts/prompt1.txt) and replies with JSON naming the documents it needs.
Step 2: we send the full text of those documents (prompts/prompt2.txt). The LLM replies
        with SUFFICIENT (+ answer), NEED_DOCUMENTS: [...] or NEED_USER_INFO: [...].

NEED_DOCUMENTS is handled automatically (we send the extra documents and ask again).
NEED_USER_INFO is returned to the chat as a question; the user's reply continues the
same conversation.
"""

from __future__ import annotations

import json
import re
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

BASE_DIR = Path(__file__).resolve().parent
KNOWLEDGE_DIR = BASE_DIR / "knowledge"
PROMPTS_DIR = BASE_DIR / "prompts"

USER_PROMPT_PLACEHOLDER = "[USER_PROMPT]"
DOCUMENTS_PLACEHOLDER = "[FULL_TEXT_OF_SELECTED_DOCUMENTS]"

# Appended whenever we continue the conversation after step 2.
REPLY_RULES = (
    "Check again whether you have enough information to answer. Reply with exactly one of:\n"
    'A) "SUFFICIENT" – then continue directly with the answer, in the same answer format as before.\n'
    'B) "NEED_DOCUMENTS: [numbers]" – one line on what is missing.\n'
    'C) "NEED_USER_INFO: [questions]" – questions for the user.'
)


# --------------------------------------------------------------------------- documents


@dataclass
class Document:
    id: str  # "1", "2", ..., "6a", "6b"
    filename: str
    title: str
    issuer: str
    url: str
    text: str


def _header_value(text: str, key: str) -> str:
    match = re.search(rf"^{key}:\s*(.+)$", text, flags=re.MULTILINE)
    return match.group(1).strip() if match else ""


def _first_url(text: str) -> str:
    header = text.split("=========================", 1)[0]
    match = re.search(r"(https?://\S+|www\.\S+)", header)
    return match.group(1) if match else ""


def load_documents(directory: Path = KNOWLEDGE_DIR) -> dict[str, Document]:
    """Load every 'N - name.txt' file. The ID is the part before ' - '."""
    docs: dict[str, Document] = {}
    for path in sorted(directory.glob("*.txt")):
        match = re.match(r"^(\d+[a-z]?)\s*-\s*", path.name)
        if not match:
            continue  # e.g. "Meta Data.txt"
        doc_id = match.group(1).lower()
        text = path.read_text(encoding="utf-8").replace("\r\n", "\n")
        title = _header_value(text, "Title") or path.stem
        title = re.sub(r"^\d+[a-z]?\s*-\s*", "", title)  # "1 - Compensation…" -> "Compensation…"
        docs[doc_id] = Document(
            id=doc_id,
            filename=path.name,
            title=title,
            issuer=_header_value(text, "Issuer"),
            url=_first_url(text),
            text=text,
        )
    if not docs:
        raise RuntimeError(f"No documents found in {directory}")
    return docs


def load_prompt(name: str) -> str:
    return (PROMPTS_DIR / name).read_text(encoding="utf-8").replace("\r\n", "\n")


# --------------------------------------------------------------------------- LLM clients


class LLM(Protocol):
    name: str

    def complete(self, messages: list[dict]) -> str: ...


class AnthropicLLM:
    def __init__(self, model: str, max_tokens: int = 2000, temperature: float | None = None):
        import anthropic  # imported here so fake mode works without the package

        self.client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY from the environment
        self.model = model
        self.max_tokens = max_tokens
        self.temperature = temperature
        self.name = f"anthropic:{model}"

    def complete(self, messages: list[dict]) -> str:
        kwargs = {"model": self.model, "max_tokens": self.max_tokens, "messages": messages}
        if self.temperature is not None:
            kwargs["temperature"] = self.temperature
        response = self.client.messages.create(**kwargs)
        return "".join(block.text for block in response.content if block.type == "text")


class FakeLLM:
    """Canned replies, for testing the plumbing without an API key or cost."""

    name = "fake"

    def complete(self, messages: list[dict]) -> str:
        last = messages[-1]["content"]
        if "STEP 1 – YOUR TASK NOW" in last:
            return json.dumps(
                {
                    "journey_facts": {
                        "domestic_or_international": "domestic",
                        "operators_involved": ["SBB"],
                        "ticket_type": "single ticket",
                        "delay_or_cancellation": "delay",
                        "delay_minutes": "75",
                        "missing_facts": [],
                    },
                    "requested_documents": [
                        {"number": "1", "reason": "SBB compensation amounts"},
                        {"number": "2", "reason": "legal passenger rights"},
                    ],
                },
                indent=2,
            )
        return (
            "SUFFICIENT\n"
            "1) You are entitled to compensation [1, §1.1].\n"
            "2) 25% of CHF 37 = CHF 9.25 [1, §1.1] [2, §3].\n"
            "3) Claim online via SwissPass within 30 days [1, §1.2].\n"
            "4) Consequential damages are not covered [1, §1.5].\n"
            "Extra clarification: none\n\n"
            "Sources:\n1 – Compensation for delays\n2 – Passenger rights\n"
            "(This is a FAKE answer – LLM_MODE=fake)"
        )


# --------------------------------------------------------------------------- parsing


def parse_step1(reply: str) -> dict:
    """Extract the JSON object from the step-1 reply (tolerates ```json fences or extra text)."""
    start, end = reply.find("{"), reply.rfind("}")
    if start == -1 or end <= start:
        raise ValueError("Step 1 reply contains no JSON object")
    return json.loads(reply[start : end + 1])


_STATUS_RE = re.compile(
    r"^[\s>*#\"'`]*(?:[ABC]\)\s*)?[\"'*`]*\s*"
    r"(SUFFICIENT|NEED_DOCUMENTS|NEED_USER_INFO)"
    r"[\"'*`]*\s*[:–—-]?\s*(.*)$",
    flags=re.DOTALL,
)


def parse_step2(reply: str) -> tuple[str, str]:
    """Return (status, body). status is SUFFICIENT, NEED_DOCUMENTS, NEED_USER_INFO or UNKNOWN."""
    match = _STATUS_RE.match(reply)
    if not match:
        return "UNKNOWN", reply.strip()
    return match.group(1), match.group(2).strip()


def normalize_doc_ids(raw_ids: list[str], known: dict[str, Document]) -> list[str]:
    """Map raw IDs like '3', '6', '6A', 'document 6b' to known IDs. '6' means 6a and 6b."""
    result: list[str] = []
    for raw in raw_ids:
        token = re.sub(r"[^0-9a-z]", "", str(raw).lower().replace("document", "").replace("doc", ""))
        candidates = [token] if token in known else [k for k in known if re.fullmatch(rf"{token}[a-z]", k)]
        for doc_id in candidates:
            if doc_id not in result:
                result.append(doc_id)
    return result


_CITATION_RE = re.compile(r"\[([^\[\]]{1,80})\]")
_CITATION_DOC_RE = re.compile(r"^\s*(?:doc(?:ument)?\.?\s*)?(\d+[a-zA-Z]?)\b\s*[,;:]?\s*(.*)$", flags=re.IGNORECASE)


def extract_citations(answer: str, known: dict[str, Document]) -> dict[str, list[str]]:
    """Find citations like [1, §1.1] or [document 3, section 8.1]. Returns {doc_id: [sections]}."""
    cited: dict[str, list[str]] = {}
    for inner in _CITATION_RE.findall(answer):
        # One bracket may hold several citations: [1, §1.1; 2, §3]
        for part in re.split(r";|\s+and\s+", inner):
            match = _CITATION_DOC_RE.match(part)
            if not match:
                continue
            doc_ids = normalize_doc_ids([match.group(1)], known)
            section = re.sub(r"^(section|sec\.|art\.?|article)\s*", "", match.group(2).strip(), flags=re.I)
            for doc_id in doc_ids:
                sections = cited.setdefault(doc_id, [])
                if section and section not in sections:
                    sections.append(section)
    return cited


# --------------------------------------------------------------------------- pipeline


@dataclass
class Conversation:
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    messages: list[dict] = field(default_factory=list)  # Anthropic-style message list
    status: str = "new"  # new | awaiting_user | answered
    journey_facts: dict = field(default_factory=dict)
    requested_documents: list[dict] = field(default_factory=list)
    provided_documents: list[str] = field(default_factory=list)


@dataclass
class Result:
    type: str  # "answer" | "question"
    text: str
    conversation_id: str
    status: str  # raw status from the LLM: SUFFICIENT, NEED_USER_INFO, UNKNOWN
    sources: list[dict]
    journey_facts: dict
    requested_documents: list[dict]
    provided_documents: list[str]
    trace: list[dict]

    def to_dict(self) -> dict:
        return {
            "type": self.type,
            "text": self.text,
            "conversationId": self.conversation_id,
            "status": self.status,
            "sources": self.sources,
            "journeyFacts": self.journey_facts,
            "requestedDocuments": self.requested_documents,
            "providedDocuments": self.provided_documents,
            "trace": self.trace,
        }


class PipelineError(RuntimeError):
    pass


class RagPipeline:
    def __init__(
        self,
        llm: LLM,
        documents: dict[str, Document] | None = None,
        prompt1: str | None = None,
        prompt2: str | None = None,
        max_document_rounds: int = 2,
    ):
        self.llm = llm
        self.documents = documents or load_documents()
        self.prompt1 = prompt1 or load_prompt("prompt1.txt")
        self.prompt2 = prompt2 or load_prompt("prompt2.txt")
        self.max_document_rounds = max_document_rounds
        for placeholder, prompt in ((USER_PROMPT_PLACEHOLDER, self.prompt1), (DOCUMENTS_PLACEHOLDER, self.prompt2)):
            if placeholder not in prompt:
                raise RuntimeError(f"Prompt is missing the placeholder {placeholder}")

    # -- public

    def handle(self, conversation: Conversation, user_message: str) -> Result:
        """Process one user message in a conversation and return the reply for the chat."""
        user_message = user_message.strip()
        if not user_message:
            raise PipelineError("Empty message")
        trace: list[dict] = []

        if conversation.status == "new":
            self._run_step1(conversation, user_message, trace)
            docs_text = self._format_documents(conversation.provided_documents) or "(No documents were selected.)"
            conversation.messages.append(
                {"role": "user", "content": self.prompt2.replace(DOCUMENTS_PLACEHOLDER, docs_text)}
            )
        else:
            intro = (
                "The passenger answered your questions:"
                if conversation.status == "awaiting_user"
                else "The passenger has a follow-up message:"
            )
            conversation.messages.append(
                {"role": "user", "content": f'{intro}\n"""\n{user_message}\n"""\n\n{REPLY_RULES}'}
            )

        return self._run_step2_loop(conversation, trace)

    # -- steps

    def _call(self, conversation: Conversation, trace: list[dict], step: str) -> str:
        reply = self.llm.complete(conversation.messages)
        conversation.messages.append({"role": "assistant", "content": reply})
        trace.append({"step": step, "reply": reply})
        return reply

    def _run_step1(self, conversation: Conversation, question: str, trace: list[dict]) -> None:
        conversation.messages.append(
            {"role": "user", "content": self.prompt1.replace(USER_PROMPT_PLACEHOLDER, question)}
        )
        reply = self._call(conversation, trace, "step1_select_documents")
        try:
            data = parse_step1(reply)
        except (ValueError, json.JSONDecodeError):
            # One retry, asking for the JSON only.
            conversation.messages.append(
                {"role": "user", "content": "Your reply could not be read. Reply ONLY with the JSON object, nothing else."}
            )
            reply = self._call(conversation, trace, "step1_retry")
            try:
                data = parse_step1(reply)
            except (ValueError, json.JSONDecodeError) as exc:
                raise PipelineError(f"Step 1 did not return valid JSON: {reply[:300]}") from exc

        conversation.journey_facts = data.get("journey_facts") or {}
        requested = data.get("requested_documents") or []
        conversation.requested_documents = [r if isinstance(r, dict) else {"number": str(r)} for r in requested]
        doc_ids = normalize_doc_ids([r.get("number", "") for r in conversation.requested_documents], self.documents)
        conversation.provided_documents = doc_ids
        trace.append({"step": "step1_parsed", "selected": doc_ids})

    def _run_step2_loop(self, conversation: Conversation, trace: list[dict]) -> Result:
        rounds = 0
        while True:
            reply = self._call(conversation, trace, "step2_answer")
            status, body = parse_step2(reply)

            if status == "NEED_DOCUMENTS":
                wanted = normalize_doc_ids(re.findall(r"\b(\d+[a-zA-Z]?)\b", body.split("\n")[0]), self.documents)
                new = [d for d in wanted if d not in conversation.provided_documents]
                rounds += 1
                trace.append({"step": "need_documents", "requested": wanted, "new": new, "round": rounds})
                if new and rounds <= self.max_document_rounds:
                    conversation.provided_documents.extend(new)
                    content = (
                        "Here are the additional documents you requested:\n"
                        f"{self._format_documents(new)}\n\n{REPLY_RULES}"
                    )
                else:
                    content = (
                        "No further documents are available in the database. Answer with the documents you "
                        "already have, and state clearly what information is missing.\n\n" + REPLY_RULES
                    )
                conversation.messages.append({"role": "user", "content": content})
                if rounds > self.max_document_rounds + 1:
                    raise PipelineError("The model kept asking for documents.")
                continue

            if status == "NEED_USER_INFO":
                conversation.status = "awaiting_user"
                return self._result(conversation, "question", status, body, trace)

            # SUFFICIENT, or a reply without a status word: treat it as the answer.
            conversation.status = "answered"
            return self._result(conversation, "answer", status, body, trace)

    # -- helpers

    def _format_documents(self, doc_ids: list[str]) -> str:
        return "\n\n".join(f"=== DOCUMENT {d} ===\n{self.documents[d].text}" for d in doc_ids)

    def _result(self, conversation: Conversation, kind: str, status: str, text: str, trace: list[dict]) -> Result:
        sources = []
        if kind == "answer":
            for doc_id, sections in extract_citations(text, self.documents).items():
                doc = self.documents[doc_id]
                sources.append(
                    {"id": doc_id, "title": doc.title, "issuer": doc.issuer, "url": doc.url, "sections": sections}
                )
        return Result(
            type=kind,
            text=text,
            conversation_id=conversation.id,
            status=status,
            sources=sources,
            journey_facts=conversation.journey_facts,
            requested_documents=conversation.requested_documents,
            provided_documents=list(conversation.provided_documents),
            trace=trace,
        )


def build_llm_from_env() -> LLM:
    """LLM_MODE=fake uses canned answers; otherwise Anthropic (needs ANTHROPIC_API_KEY)."""
    import os

    if os.getenv("LLM_MODE", "anthropic").lower() == "fake":
        return FakeLLM()
    if not os.getenv("ANTHROPIC_API_KEY"):
        raise RuntimeError(
            "ANTHROPIC_API_KEY is not set. Put it in backend/.env (see .env.example), "
            "or set LLM_MODE=fake to test without a key."
        )
    temperature = os.getenv("ANTHROPIC_TEMPERATURE")
    return AnthropicLLM(
        model=os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5"),
        max_tokens=int(os.getenv("ANTHROPIC_MAX_TOKENS", "2000")),
        temperature=float(temperature) if temperature else None,
    )
