# SBB delay compensation assistant (backend)

A passenger describes a delay in their own words. The assistant checks it against SBB's rules and answers: am I entitled to compensation, how much, and until when can I claim. It works in English, French, German and Italian.

It is a small **routing RAG** written from scratch (no RAG framework):

1. the model reads the message and chooses which documents it needs,
2. the code loads those documents in full,
3. the model reads them and extracts the facts of the journey (delay, price, date, route),
4. **the code decides and calculates** (verdict, amount, deadline) and checks that the model's text agrees.

The model reads and explains. It never does the maths.

## Run it

You need Python 3.9 or newer and a Mistral API key (a Claude key also works, see Configuration).

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate    # first time only
pip install -r requirements.txt                         # first time only
cp .env.example .env                                    # first time only, then put MISTRAL_API_KEY in .env
uvicorn api:app --port 8000 --reload
```

Check that it runs: open http://localhost:8000/api/health. You should see `"ok": true`, the model name and the documents loaded (`1, 2, 9, 10`). If `restart_needed` is `true`, a Python file changed since the server started: restart it.

Try it without any other program:

```bash
curl -s http://localhost:8000/api/chat -H "Content-Type: application/json" \
  -d '{"message": "My IC from Lausanne to Bern was 75 minutes late today. I paid CHF 37 for a single ticket."}'
```

Expected: `"status": "eligible"` and `"compensationAmount": 9.25`.

Or from the terminal, one question at a time (the model's questions can be answered there):

```bash
python run.py "Mon train de Lausanne à Fribourg a eu 85 minutes de retard. J'ai payé 28 francs."
python run.py "..." --chat      # keep talking after the answer
python run.py "..." --dry       # only show the first prompt, no model call
```

### Configuration (`backend/.env`)

| Variable | Meaning |
|---|---|
| `LLM_PROVIDER` | `mistral` (default) or `claude` |
| `MISTRAL_API_KEY` | required for Mistral |
| `MISTRAL_MODEL` | default `mistral-small-latest`; a larger model answers better |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | only for `LLM_PROVIDER=claude` |
| `CORS_ORIGINS` | extra allowed web origins, comma separated (local origins are always allowed) |

`.env` is ignored by git. With `--reload`, edits to Python files restart the server. Prompts and documents are read at the start of each new conversation, so editing them does not need a restart.

## What the assistant can do

| Situation | What comes back |
|---|---|
| **Entitled, single ticket** (60 minutes or more, price known) | status `eligible`, the amount, the percentage and the claim deadline |
| **Entitled, travelcard (GA...)** | status `eligible`, no amount: the rules give a pro rata daily value that the system cannot compute |
| **Not entitled, delay under 60 minutes** | status `not_eligible`, reason `delay_too_short` |
| **Not entitled, amount under CHF 5** | status `not_eligible`, reason `below_minimum` (exactly CHF 5.00 is paid) |
| **Not entitled, claim deadline passed** | status `not_eligible`, reason `deadline_passed` |
| **Not entitled for other reasons** (boat or cable railway, journey not made, ticket bought after the delay was announced) | status `not_eligible`, judged by the model from the documents |
| **Special case** (hotel, taxi, meals, ticket refund, second ticket... or a point the rules do not settle) | status `special`: the answer says what is settled and sends the passenger to SBB's online form |
| **Missing information** (delay, ticket price, departure and arrival stations) | status `question`: one short question; the passenger answers in the same conversation |

Also handled:

- **Languages:** English, French, German, Italian. The answer follows the language of the passenger's latest message. Very short replies ("80 minutes, 40 francs") keep the language of the conversation.
- **International journeys** (for example Zurich to Munich): 90 days to claim instead of 30.
- **Relative dates** ("yesterday", "two months ago", "il y a trois semaines"): the code turns them into real dates.
- **Sources:** every verdict comes with the documents and sections it relies on.
- **Not shown to the passenger:** the assistant never talks about "the documents" or how it works in its text.

Not handled (known limits of this prototype): real-time information (will tomorrow's train be late?) and anything that is not a delay or cancellation that already happened.

## Who decides what

| The model | The code |
|---|---|
| chooses the documents to read | loads them in full |
| extracts the facts from the message | computes the amount: 25% from 60 minutes, 50% from 120 minutes, rounded to cents |
| judges what rules cannot compute (boat, journey not made...) | applies the CHF 5 minimum and the 30 or 90 day deadline |
| writes the explanation in plain language | turns relative dates into real dates |
| asks for what is missing | forces a question when the delay, price or stations are missing |
| cites the documents | checks that the text agrees with the verdict, asks for a rewrite, and writes the sentence itself if needed |
| | removes mentions of "documents", promises on unsettled points, links and leftover labels |
| | detects the language and routes hotel, taxi and meal questions to the special case |

## HTTP API

`POST /api/chat`

```json
{ "message": "...", "conversationId": "optional, keep it to continue a conversation" }
```

Main fields of the answer:

| Field | Meaning |
|---|---|
| `conversationId` | send it back to continue the same conversation |
| `status` | `eligible`, `not_eligible`, `special` or `question` |
| `summary` | the text for the passenger |
| `language` | language of the answer |
| `compensationAmount`, `percent`, `deadline` | the figures computed by the code (`null` when there is none) |
| `reason` | why it is `not_eligible` |
| `formUrl` | SBB's online form, when the passenger must use it |
| `extractedTrip` | route, date, delay, ticket and price as the assistant understood them |
| `sources` | documents and sections behind the answer, with an excerpt |

Errors: `400` for an empty message, `502` when the model cannot be reached (the detail says why). Conversations are kept in memory, so they are lost when the server restarts.

`GET /api/health` shows the model, the documents and whether a restart is needed.

## Project layout

| Path | Role |
|---|---|
| `api.py` | HTTP routes, builds the answer, cleans the text, builds the sources |
| `pipeline.py` | the conversation: the steps, retries, rewrites, language, missing facts |
| `rules.py` | the rules computed by the code (percentages, minimum, deadline, dates) |
| `llm.py` | one function to call the model (Mistral or Claude) |
| `docs.py` | loads the documents |
| `prompts/` | prompt 1 (choose the documents) and prompt 2 (answer and data block) |
| `knowledge/` | the four documents in use: 1 SBB compensation, 2 FOT passenger rights, 9 team rules sheet, 10 SwissPass passenger rights |
| `knowledge_archive/` | documents set aside (not loaded) |
| `eval/` | test questions and notes, see below |
| `run.py` | ask one question from the terminal |

## Test cases

`eval/cases_dev.json` has 20 development cases and `eval/cases_test.json` has 30 test cases (English, French, German and Italian). `eval/CASES.md` lists them with the expected result and the part of the documents that justifies it.

- There is no automatic grading. Type each message in a **new conversation** (an old conversation can leak facts into the next case) and compare the result with `CASES.md`.
- Use the development cases while changing prompts or rules. Run the test cases once, at the end: tuning on them would hide how the system behaves on new questions.
- The expected answers were written from the documents. Check them against the source before relying on them.
