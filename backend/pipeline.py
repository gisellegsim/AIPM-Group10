"""The RAG pipeline.

Step 1: the model chooses which documents it needs (prompt 1).
Step 2: we send those documents in full and the model answers (prompt 2).
Step 3: the code computes tier, amount, minimum and deadline from the model's facts (rules.py).
Step 3b: if the model's text disagrees with the code's verdict, we ask the model once to rewrite its text.
Step 4: the conversation goes on: the passenger answers a question, the model asks for more
        documents, or we ask the model once to fix its format.

Use it through a Conversation: one chat with one passenger.
"""
import json
import re
from datetime import date
from pathlib import Path

from docs import load_documents
from llm import ask
from rules import assess, parse_date, relative_date

PROMPTS_DIR = Path(__file__).parent / "prompts"
NUMBER_FIELDS = ("ticket_price_chf", "delay_minutes")
MAX_DOC_ROUNDS = 2  # how many times the model may ask for more documents
MAX_CALLS = 6       # safety net against endless loops

REPLY_RULES = (
    'Reply with exactly one of: "SUFFICIENT" followed by your answer in the same answer format as '
    'before, including the ---DATA--- block; "NEED_DOCUMENTS: [numbers]"; or "NEED_USER_INFO: [questions]".'
)
LANGUAGE_RULE = (
    "LANGUAGE: write everything the passenger will read (the answer or the question) in {language}, "
    "even though the documents are in English. The word SUFFICIENT and the ---DATA--- block stay as specified."
)
LANGUAGES = {"french": "French", "français": "French", "francais": "French", "fr": "French",
             "english": "English", "en": "English", "german": "German", "deutsch": "German", "de": "German",
             "italian": "Italian", "italiano": "Italian", "it": "Italian"}
STOPWORDS = {
    "French": "le la les un une des du de et est mon ma mes j je ai suis pour avec que qui dans sur pas il elle nous vous retard billet minutes aujourd hui train",
    "German": "der die das und ist mein meine ich habe hatte nicht mit für von zu ein eine zug verspätung fahrkarte minuten heute",
    "Italian": "il lo la gli le di del della e è mio mia ho sono non per con che un una treno ritardo biglietto minuti oggi",
    "English": "the a an is was my and for with of to i have had not that this in on it train late delay ticket minutes today",
}
QUESTION_PARTS = {  # what we ask when the model does not, in the passenger's language
    "English": {"delay": "how long the delay was", "price": "the price you paid for the ticket",
                "route": "your departure and arrival stations"},
    "French": {"delay": "combien de temps votre train a eu de retard", "price": "quel prix vous avez payé pour le billet",
               "route": "quelles sont vos gares de départ et d'arrivée"},
    "German": {"delay": "wie lange die Verspätung war", "price": "wie viel Sie für das Billett bezahlt haben",
               "route": "von wo nach wo Sie gefahren sind"},
    "Italian": {"delay": "quanto è durato il ritardo", "price": "quanto hai pagato il biglietto",
                "route": "da quale stazione a quale stazione hai viaggiato"},
}
QUESTION_FRAME = {  # (start, end, "and")
    "English": ("Could you tell me ", "?", "and"),
    "French": ("Pouvez-vous me dire ", " ?", "et"),
    "German": ("Können Sie mir sagen, ", "?", "und"),
    "Italian": ("Puoi dirmi ", "?", "e"),
}


def _join(items, word):
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + f" {word} " + items[-1]


def ask_question(missing, language):
    """The question for the missing facts ("delay", "price", "route"), in the passenger's language."""
    language = language if language in QUESTION_PARTS else "English"
    start, end, word = QUESTION_FRAME[language]
    return start + _join([QUESTION_PARTS[language][k] for k in missing], word) + end


ASK_MISSING = (
    "The passenger has not said {missing}, and you need it. Do not answer yet: reply NEED_USER_INFO and "
    "ask for all of it in one short question, in the passenger's language. Do not give an example or a guess."
)
REFORMAT = (
    "Your reply does not follow the format. Rewrite it starting with SUFFICIENT, NEED_DOCUMENTS or "
    "NEED_USER_INFO. If you are giving an answer, end it with the ---DATA--- block."
)
REWRITE = (
    "The system checked your answer against the rules and found a difference. {note} "
    "Rewrite your whole answer in the same language and the same format (SUFFICIENT, answer, "
    "Sources, ---DATA--- block), with the verdict in the first sentence."
)


def load_prompt(name):
    return (PROMPTS_DIR / name).read_text(encoding="utf-8")


# ---------- step 1: choose the documents ----------

def build_prompt1(question):
    return load_prompt("prompt1.txt").replace("[USER_PROMPT]", question)


def parse_json(reply):
    """The model sometimes wraps its JSON in ```json fences: keep what is between { and }."""
    return json.loads(reply[reply.index("{"): reply.rindex("}") + 1])


def resolve_ids(requested, documents):
    """Turn the model's numbers into known document ids. "6" means 6a and 6b."""
    ids = []
    for number in requested:
        number = str(number).strip().lower()
        matches = [number] if number in documents else [d for d in documents if d.rstrip("abcdefgh") == number]
        for doc_id in matches:
            if doc_id not in ids:
                ids.append(doc_id)
    return ids


def step1(question, documents):
    """Returns (messages, journey_facts, document_ids)."""
    messages = [{"role": "user", "content": build_prompt1(question)}]
    reply = ask(messages)
    messages.append({"role": "assistant", "content": reply})
    data = parse_json(reply)
    requested = [item["number"] for item in data.get("requested_documents", [])]
    return messages, data.get("journey_facts", {}), resolve_ids(requested, documents)


# ---------- step 2: answer from the documents ----------

def format_documents(doc_ids, documents):
    return "\n\n".join(f"=== DOCUMENT {d} ===\n{documents[d]}" for d in doc_ids)


def build_prompt2(doc_ids, documents):
    prompt = load_prompt("prompt2.txt").replace("[FULL_TEXT_OF_SELECTED_DOCUMENTS]", format_documents(doc_ids, documents))
    return prompt.replace("[TODAY]", date.today().isoformat())


def parse_reply(reply):
    """Split the model's reply into (status, text, data), without interpreting it.

    status: SUFFICIENT, NEED_DOCUMENTS, NEED_USER_INFO or UNKNOWN (no status word)
    text:   what we may show to the passenger (no status word, no data block, no "none" line)
    data:   the facts of the ---DATA--- block, e.g. {"delay_minutes": 130.0, "origin": None, ...}
    """
    status, text = "UNKNOWN", reply.strip()
    # The model may write A) "SUFFICIENT", B) "NEED_DOCUMENTS: ..." or just SUFFICIENT.
    match = re.match(r'\W*(?:[ABC]\)\s*)?\W*(SUFFICIENT|NEED_DOCUMENTS|NEED_USER_INFO)\b[\s:\-–"]*(.*)', text, re.DOTALL)
    if match:
        status, text = match.group(1), match.group(2).strip()
    text, data = split_data_block(text)
    text = remove_none_line(text)
    if status == "NEED_USER_INFO":  # the model copies the [questions] brackets of the prompt
        text = text.strip().strip('"').strip()
        if text.startswith("[") and text.endswith("]"):
            text = text[1:-1].strip()
    return status, text, data


def split_data_block(text):
    """Returns (text without the block, data dict)."""
    match = re.search(r"---DATA---(.*?)---END---", text, re.DOTALL)
    if not match:
        return text.strip(), {}
    data = {}
    for line in match.group(1).splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        key, value = key.strip(), value.strip()
        if value.lower() in ("", "unknown", "none", "null"):
            data[key] = None
        elif key in NUMBER_FIELDS:
            number = re.search(r"\d+(?:[.,]\d+)?", value)
            data[key] = float(number.group(0).replace(",", ".")) if number else None
        else:
            data[key] = value
    return (text[: match.start()] + text[match.end():]).strip(), data


def remove_none_line(text):
    """Prompt 2 asks for the line "none" when there is no extra clarification: hide it."""
    return re.sub(r"(?im)^[ \t]*none[ \t]*\n+", "", text).strip()


SOURCES_HEADING = r"""(?:\n\s*-{3,}[ \t]*)?\n\s*[*_#>\s]*(?:sources?|quellen|quellenangaben|fonti|fuentes|références|references)(?=[*_]*\s*:|[*_]*[ \t]*(?:\n|$))[*_]*:?[*_]*"""  # "Sources:" even when the model translates it


def remove_sources(text):
    """Cut the "Sources:" list (and what follows) off a message."""
    return re.split(SOURCES_HEADING, text, maxsplit=1, flags=re.I)[0].strip()


def missing_facts(data):
    """What an answer still lacks to be a real answer: "delay", "price", "route" (a list, maybe empty)."""
    if not data or data.get("topic") in ("other_right", "both"):
        return []
    outcome = data.get("outcome")
    if outcome not in ("eligible", "unclear"):
        return []
    delay = data.get("delay_minutes")
    missing = []
    if delay is None:  # "unclear" because the delay itself is unknown is not an answer: it is a missing fact
        missing.append("delay")
    if outcome != "eligible":
        return missing
    claimable = delay is None or delay >= 60
    if claimable and data.get("ticket_kind") != "travelcard" and data.get("ticket_price_chf") is None:
        missing.append("price")
    if claimable and (not data.get("origin") or not data.get("destination")):
        missing.append("route")
    return missing


def missing_fact(data):
    """The missing facts in English words, for the model, or None."""
    words = {"delay": "how long the delay was", "price": "the price paid for the ticket",
             "route": "the departure and arrival stations"}
    missing = missing_facts(data)
    return _join([words[k] for k in missing], "and") if missing else None


def normalize_language(value):
    return LANGUAGES.get(str(value or "").strip().lower())


def detect_language(text):
    """A guess from common words, for when the model did not name the language."""
    words = re.findall(r"[a-zàâäçéèêëîïôöùûüß]+", text.lower())
    scores = {lang: sum(w in set(list_.split()) for w in words) for lang, list_ in STOPWORDS.items()}
    best = max(scores, key=lambda lang: (scores[lang], lang == "English"))
    return best if scores[best] else None


def switch_language(text, current):
    """The language of a follow-up message when it clearly differs from the current one, else None.
    Short answers ("80 minutes, 40 francs") are too short to tell: the conversation keeps its language."""
    words = re.findall(r"[a-zàâäçéèêëîïôöùûüß]+", text.lower())
    scores = {lang: sum(w in set(list_.split()) for w in words) for lang, list_ in STOPWORDS.items()}
    best = max(scores, key=lambda lang: (scores[lang], lang == "English"))
    if scores[best] >= 2 and scores[best] > scores.get(current, 0):
        return best
    return None


def is_final_answer(data):
    """A real answer has a data block, and an "eligible" answer knows the delay and the price."""
    return bool(data) and missing_fact(data) is None


def why_not_paid(assessment):
    """Plain-words reason for a not_eligible verdict computed by the code."""
    reason = assessment["reason"]
    if reason == "below_minimum":
        return f"{assessment['percent']}% of the ticket price is under the minimum payout of CHF 5.00, so nothing is paid"
    if reason == "delay_too_short":
        return "the delay is under 60 minutes, so no compensation is due"
    if reason == "deadline_passed":
        return f"the journey was on {assessment['travel_date']} and the claim deadline ended on {assessment['deadline']}"
    return "the rules do not give a right to compensation"


def mentions_amount(text, amount):
    numbers = [float(n.replace(",", ".")) for n in re.findall(r"\d+(?:[.,]\d+)?", text)]
    return any(abs(n - amount) < 0.005 for n in numbers)


# ---------- text that contradicts a "not paid" verdict ----------

_ENTITLED = re.compile(
    r"(?:\b\w+\s+)?\b(?:you(?:'re| are| have| can| may)|vous (?:avez|pouvez|êtes)|sie (?:haben|können|sind)|"
    r"hai|puoi|può|ha|avete)\b[^.\n]*\b(?:entitled|compensation|claim|droit|indemnis|anspruch|"
    r"entschädigung|diritto|indennizz|rimborso|richiedere)",
    re.I,
)
_NEGATION = re.compile(r"\b(?:not|no|never|cannot|ne|pas|nicht|kein|keinen|keine|non|nessun\w*)\b|n't", re.I)


def _affirms(pattern, sentence):
    """True when the pattern matches and no negation sits inside the matched span ("you are not entitled" is no promise,
    but "because you did not travel, you can request a refund" is one)."""
    return any(not _NEGATION.search(m.group(0)) for m in pattern.finditer(sentence))


def says_entitled(assessment, text):
    """True when the text tells the passenger they are entitled / gives an amount, but the code says nothing is paid."""
    if assessment["status"] != "not_eligible":
        return False
    for sentence in re.split(r"[.!?\n]+", text):
        if _affirms(_ENTITLED, sentence):
            return True
    if assessment.get("reason") in ("deadline_passed", "delay_too_short"):
        return bool(re.search(r"\d\s*%", text))  # a percentage or amount makes no sense when nothing is due
    return False


NOT_PAID_TEXT = {  # what we write ourselves when the model keeps contradicting the verdict
    "deadline_passed": {
        "English": "You are not entitled to compensation: your journey was on {travel_date} and the claim deadline ended on {deadline}.",
        "French": "Vous n'avez pas droit à une indemnisation : votre trajet a eu lieu le {travel_date} et le délai pour déposer la demande s'est terminé le {deadline}.",
        "German": "Sie haben keinen Anspruch auf eine Entschädigung: Ihre Fahrt war am {travel_date}, und die Frist für die Anmeldung endete am {deadline}.",
        "Italian": "Non hai diritto a un indennizzo: il viaggio è avvenuto il {travel_date} e il termine per presentare la richiesta è scaduto il {deadline}.",
    },
    "delay_too_short": {
        "English": "You are not entitled to compensation: the delay was under 60 minutes.",
        "French": "Vous n'avez pas droit à une indemnisation : le retard était de moins de 60 minutes.",
        "German": "Sie haben keinen Anspruch auf eine Entschädigung: die Verspätung betrug weniger als 60 Minuten.",
        "Italian": "Non hai diritto a un indennizzo: il ritardo è stato inferiore a 60 minuti.",
    },
    "below_minimum": {
        "English": "Nothing is paid: {percent}% of the ticket price is under the minimum payout of CHF 5.00.",
        "French": "Rien n'est versé : {percent}% du prix du billet est inférieur au minimum de CHF 5.00.",
        "German": "Es wird nichts ausbezahlt: {percent}% des Billettpreises liegen unter dem Mindestbetrag von CHF 5.00.",
        "Italian": "Non viene pagato nulla: il {percent}% del prezzo del biglietto è inferiore all'importo minimo di CHF 5.00.",
    },
}


def _dotted(iso):
    y, m, d = (iso or "").split("-") if iso else ("", "", "")
    return f"{d}.{m}.{y}" if y else ""


def fixed_not_paid_text(assessment, language):
    """The code's own sentence for a "not paid" verdict, or None when there is no template for this reason."""
    templates = NOT_PAID_TEXT.get(assessment.get("reason") or "")
    if not templates:
        return None
    return templates.get(language, templates["English"]).format(
        travel_date=_dotted(assessment.get("travel_date")),
        deadline=_dotted(assessment.get("deadline")),
        percent=assessment.get("percent"),
    )



# ---------- the passenger must never read about "the documents" ----------

_LEAK = re.compile(
    r"\b(?:documents?|docs?|sources?|rules? sheet|knowledge base|database|dokument\w*|quelle[n]?|"
    r"documento|documenti|fonte|fonti)\b",
    re.I,
)

LEAK_NOTE = (
    "Your text mentions the documents or the sources. The passenger must never learn how you work: "
    "do not use the words document, source, rules sheet, knowledge or system, and do not say that something is "
    "stated, written or specified somewhere. Say the rule as a fact of SBB."
)


def _split_sources(text):
    """(the answer, the "Sources:" list and what follows): the list may name documents, the answer may not."""
    found = re.search(SOURCES_HEADING, text, flags=re.I)
    return (text[:found.start()], text[found.start():]) if found else (text, "")


def _leaks(sentence):
    return bool(_LEAK.search(re.sub(r"\[[^\]]*\]", "", sentence)))  # [document, section] citations are removed later


def mentions_sources(text):
    return _leaks(_split_sources(text)[0])


def drop_source_sentences(text):
    """Last safety net: remove the sentences that talk about documents. Keeps the text when nothing else is left."""
    body, tail = _split_sources(text)
    paragraphs = []
    for paragraph in body.split("\n"):
        sentences = re.split(r"(?<=[.!?])\s+", paragraph)
        paragraphs.append(" ".join(s for s in sentences if not _leaks(s)))
    cleaned = re.sub(r"\n{3,}", "\n\n", "\n".join(paragraphs)).strip()
    if len(cleaned.split()) < 4:
        return text
    return cleaned + ("\n\n" + tail.lstrip("\n") if tail else "")


# ---------- an "unclear" answer must not promise anything ----------

_YES = re.compile(
    r"(?:\b\w+\s+)?\b(?:you(?:'re| are| have| can| may| could| still can)|vous (?:avez|pouvez|êtes)|sie (?:haben|können|sind)|"
    r"hai|puoi|può|ha|avete)\b[^.\n]*\b(?:entitled|compensation|claim|request|refund|reimburs|get back|droit|indemnis|"
    r"rembours|anspruch|entschädigung|erstatt|rückerstattung|diritto|indennizz|rimborso|richiedere|chiedere)",
    re.I,
)
_FORM = re.compile(r"\b(?:online form|form|formulaire|formular|modulo)\b", re.I)

UNCLEAR_NOTE = (
    "This point is not settled, so you must not say or suggest that the passenger can request, claim, get or be "
    "refunded it (no \"you can\", no \"you are entitled\", no \"you can still\"). Say only what is settled, then in one "
    "sentence that this point needs a closer look and that the passenger can use the online form."
)


_RIGHT = re.compile(r"\b(?:separate|another|other|additional) rights?\b|\bright to\b|\brecht auf\b|\bdiritto a\b|\bdroit (?:à|au|aux)\b", re.I)


CLOSER_LOOK = {
    "English": "The rest of your question needs a closer look: please use the online form.",
    "French": "Le reste de votre question demande un examen plus précis : veuillez utiliser le formulaire en ligne.",
    "German": "Der Rest Ihrer Frage muss genauer angeschaut werden: bitte nutzen Sie das Online-Formular.",
    "Italian": "Il resto della tua domanda richiede un esame più attento: usa il modulo online.",
}


def _promises(sentence):
    if _FORM.search(sentence):
        return False
    if _affirms(_YES, sentence):
        return True
    return bool(_RIGHT.search(sentence) and not re.search(r"\bnot\b|n't|\bpas\b|\bnicht\b|\bnon\b", sentence, re.I))


def promises_something(assessment, data, text):
    """True when the verdict is "unclear" but the text tells the passenger they can get something."""
    if assessment["status"] != "unclear" or data.get("topic") == "other_right":
        return False
    return any(_promises(sentence) for sentence in re.split(r"[.!?\n]+", _split_sources(text)[0]))


def drop_promises(text):
    """Remove the sentences that promise something. Keeps the text when nothing else is left."""
    body, tail = _split_sources(text)
    paragraphs = []
    for paragraph in body.split("\n"):
        sentences = re.split(r"(?<=[.!?])\s+", paragraph)
        paragraphs.append(" ".join(s for s in sentences if not _promises(s)))
    cleaned = re.sub(r"\n{3,}", "\n\n", "\n".join(paragraphs)).strip()
    if len(cleaned.split()) < 4:
        return text
    return cleaned + ("\n\n" + tail.lstrip("\n") if tail else "")


# reasons that are a plain "no", whatever else the passenger asks
DEFINITE_NO = ("below_minimum", "delay_too_short", "deadline_passed", "transport_mode")
_REFUND = re.compile(
    r"\b(?:refund\w*|money back|get (?:it|my money|the money|this) back|reimburs\w*|rembours\w*|"
    r"erstatt\w*|rückerstatt\w*|geld zurück|rimbors\w*|soldi indietro)\b",
    re.I,
)


def asks_for_refund(text):
    return bool(_REFUND.search(text))


# ---------- hotel, taxi, meals: always the special case, whatever the model thinks ----------

_OTHER_RIGHT = re.compile(
    r"\b(?:hotels?|hôtels?|hostel|accommodation|hébergement|hebergement|unterkunft|übernachtung|uebernachtung|übernachten|"
    r"alloggio|albergo|taxis?|meals?|dinner|lunch|breakfast|food|repas|dîner|diner|déjeuner|dejeuner|petit-déjeuner|"
    r"mahlzeit(?:en)?|abendessen|mittagessen|frühstück|fruhstuck|verpflegung|pasto|pasti|cena|pranzo|colazione)\b",
    re.I,
)
_DELAY_CLAIM = re.compile(
    r"\d+\s*(?:min|mins|minutes?|minuten|minuti)\b|\b(?:compensation|indemnisation|indemnité|dédommagement|"
    r"entschädigung|indennizzo)\b",
    re.I,
)


def asks_other_right(text):
    """A hotel, taxi or meal question that is not also about the compensation for the delay."""
    return bool(_OTHER_RIGHT.search(text)) and not _DELAY_CLAIM.search(text)


def verdict_note(assessment, data, text):
    """If the code's verdict differs from what the model wrote, return what to tell the model. Else None."""
    if promises_something(assessment, data, text):
        return UNCLEAR_NOTE
    if assessment["status"] == "not_eligible" and (
            data.get("outcome") == "eligible" or says_entitled(assessment, text)):
        return (
            f"The passenger is NOT entitled to a payment: {why_not_paid(assessment)}. "
            "Say this clearly: do not say the passenger is entitled, do not give an amount or a percentage, "
            "and do not tell the passenger to start a claim."
        )
    if assessment["status"] == "eligible" and data.get("outcome") == "not_eligible" \
            and assessment["amount"] is not None:
        return (
            f"The passenger IS entitled to a payment of CHF {assessment['amount']:.2f} "
            f"({assessment['percent']}% of the ticket price): this amount reaches the minimum payout of CHF 5.00. "
            "Say this clearly and tell the passenger they can start the claim."
        )
    if assessment["status"] == "eligible" and assessment["amount"] is not None \
            and not mentions_amount(text, assessment["amount"]):
        return (
            f"The amount to pay is CHF {assessment['amount']:.2f} "
            f"({assessment['percent']}% of the ticket price). State exactly this amount."
        )
    return None


def settle(status, text, data, language=None):
    """Last safety net, after the model had its chance to fix its format."""
    if status == "UNKNOWN" and data:
        status = "SUFFICIENT"  # no status word, but it gave the facts: it is an answer
    if status == "SUFFICIENT" and not is_final_answer(data):
        # It asked for information but labelled it as an answer: treat it as a question.
        status, text = "NEED_USER_INFO", remove_sources(text)
        missing = missing_facts(data)
        if missing and "?" not in text:  # it is not even a question: ask it ourselves
            text = ask_question(missing, language)
    return status, text


# ---------- the conversation ----------

class Conversation:
    """One chat with one passenger. Call say(message) for each message of the passenger."""

    def __init__(self):
        self.documents = load_documents()
        self.messages = []   # everything exchanged with the model
        self.facts = {}      # journey facts found in step 1
        self.doc_ids = []    # documents already sent to the model
        self.language = None # the language of the passenger's first message
        self.said = []       # what the passenger wrote

    def say(self, user_message):
        """Returns {"status", "text", "data", "assessment", "doc_ids", "facts"}.

        status: SUFFICIENT (an answer), NEED_USER_INFO (a question for the passenger) or UNKNOWN.
        """
        self.said.append(user_message)
        if not self.messages:  # first message: steps 1 and 2
            self.messages, self.facts, self.doc_ids = step1(user_message, self.documents)
            self.language = detect_language(user_message) or normalize_language(self.facts.get("language"))
            prompt = build_prompt2(self.doc_ids, self.documents)
        else:                  # the passenger answers a question, or writes again
            self.language = switch_language(user_message, self.language) or self.language
            prompt = f'The passenger wrote:\n"""\n{user_message}\n"""\n\n{REPLY_RULES}'
        return self._reply(prompt)

    def _reply(self, prompt):
        self._add_user(prompt)
        doc_rounds, reformatted, locked = 0, False, None
        for _ in range(MAX_CALLS):
            reply = ask(self.messages)
            self.messages.append({"role": "assistant", "content": reply})
            status, text, data = parse_reply(reply)

            if locked:  # this is the rewrite: keep the code's verdict, take the new text
                new_text = text if status in ("SUFFICIENT", "UNKNOWN") and text else locked["text"]
                return self._finish("SUFFICIENT", self._safe_text(new_text, locked["assessment"]),
                                    locked["data"], locked["assessment"])

            if status == "NEED_DOCUMENTS":
                self._add_user(self._more_documents(text, doc_rounds))
                doc_rounds += 1
                continue

            problem = None
            if status in ("UNKNOWN", "SUFFICIENT") and not data:
                problem = REFORMAT       # no data block: format not followed
            elif status == "SUFFICIENT" and not is_final_answer(data):
                problem = ASK_MISSING.format(missing=missing_fact(data))  # it should ask for the missing fact
            elif status == "NEED_USER_INFO" and mentions_sources(remove_sources(text)):
                problem = LEAK_NOTE + " Ask your question again, in the same format."
            if problem and not reformatted:  # ask the model once to fix it
                reformatted = True
                self._add_user(problem)
                continue

            status, text = settle(status, text, data, self.language)
            if status == "SUFFICIENT":
                assessment = self._assess(data)
                note = verdict_note(assessment, data, text)
                if mentions_sources(text):
                    note = ((note + " ") if note else "") + LEAK_NOTE
                if note:  # the text and the code disagree: ask the model once to rewrite its text
                    locked = {"text": text, "data": data, "assessment": assessment}
                    self._add_user(REWRITE.format(note=note))
                    continue
                return self._finish(status, drop_source_sentences(text), data, assessment)
            return self._finish(status, drop_source_sentences(remove_sources(text)) if status == "NEED_USER_INFO" else text,
                                data)
        if locked:
            return self._finish("SUFFICIENT", self._safe_text(locked["text"], locked["assessment"]),
                                locked["data"], locked["assessment"])
        raise RuntimeError("The model did not settle on an answer")

    def _safe_text(self, text, assessment):
        """After the rewrite: a text that still contradicts a "not paid" verdict is replaced by the code's own."""
        if says_entitled(assessment, text):
            return fixed_not_paid_text(assessment, self.language) or drop_source_sentences(text)
        if assessment["status"] == "unclear":
            cleaned = drop_promises(text)
            if cleaned != text and not _FORM.search(_split_sources(cleaned)[0]):  # the form sentence went too: add ours
                body, tail = _split_sources(cleaned)
                extra = CLOSER_LOOK.get(self.language, CLOSER_LOOK["English"])
                cleaned = body.rstrip() + "\n\n" + extra + (("\n\n" + tail.lstrip("\n")) if tail else "")
            text = cleaned
        return drop_source_sentences(text)

    def _add_user(self, content):
        """Every message to the model repeats the language of the passenger."""
        if self.language:
            content += "\n\n" + LANGUAGE_RULE.format(language=self.language)
        self.messages.append({"role": "user", "content": content})

    def _more_documents(self, text, doc_rounds):
        """The message to send when the model asks for other documents."""
        first_line = text.split("\n")[0]
        listed = re.search(r"\[([^\]]*)\]", first_line)  # NEED_DOCUMENTS: [3, 4]
        wanted = resolve_ids(re.findall(r"\d+[a-z]?", listed.group(1) if listed else first_line), self.documents)
        new = [d for d in wanted if d not in self.doc_ids]
        if new and doc_rounds < MAX_DOC_ROUNDS:
            self.doc_ids += new
            return f"Here are the additional documents you requested:\n{format_documents(new, self.documents)}\n\n{REPLY_RULES}"
        return (
            "No further documents are available. Answer with the documents you already have, "
            f"and say clearly what is missing.\n\n{REPLY_RULES}"
        )

    def _assess(self, data):
        """Step 3: the code computes the figures."""
        flag = str(data.get("international") or "").strip().lower()  # step 2 read the journey and the documents
        if flag in ("yes", "true", "international"):
            international = True
        elif flag in ("no", "false", "national", "domestic"):
            international = False
        else:  # no clear flag: what step 1 noted
            international = "international" in str(self.facts.get("domestic_or_international", "")).lower() \
                and "domestic" not in str(self.facts.get("domestic_or_international", "")).lower()
        today = date.today()
        # "two months ago": the code works out the date. The model's date is kept only when it is a
        # real date in the past (the model often leaves it empty, which would mean "today").
        meant = relative_date(" ".join(self.said), today)
        known = parse_date(data.get("travel_date"))
        if meant and (known is None or known >= today):
            data = {**data, "travel_date": meant.isoformat()}
        result = assess(data, today, international)
        # "not paid because of the journey" + a question about the refund: the compensation is no, but the
        # refund is not settled by the rules, so the screen shows "to be confirmed" with the online form.
        if (result["status"] == "not_eligible" and result["reason"] not in DEFINITE_NO
                and asks_for_refund(" ".join(self.said))):
            result = {**result, "status": "unclear"}
        return result

    def _finish(self, status, text, data, assessment=None):
        if self.said and asks_other_right(self.said[-1]):  # the code decides, not the model: the screen shows the special case
            data = {**(data or {}), "outcome": "unclear", "topic": "other_right"}
            status, assessment = "SUFFICIENT", None
        if status == "SUFFICIENT" and assessment is None:
            assessment = self._assess(data)
        return {
            "status": status,
            "text": text,
            "data": data,
            "assessment": assessment,
            "doc_ids": list(self.doc_ids),
            "facts": self.facts,
            "language": self.language,
        }
