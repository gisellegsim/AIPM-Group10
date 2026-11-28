# Backend – passenger rights RAG

Python backend that runs the two-step "LLM routing" RAG automatically:

1. **Step 1** (`prompts/prompt1.txt`): Claude reads the question and the document list, and picks documents.
2. **Step 2** (`prompts/prompt2.txt`): we send the full text of those documents. Claude replies with
   - `SUFFICIENT` → the answer is returned to the chat,
   - `NEED_DOCUMENTS` → the extra documents are sent automatically (max. 2 rounds),
   - `NEED_USER_INFO` → the questions are returned to the chat; the user's reply continues the conversation.

| File / folder | Purpose |
|---|---|
| `knowledge/` | The curated documents (`N - name.txt`). The number before ` - ` is the document ID. |
| `prompts/` | `prompt1.txt` = prompt 1, `prompt2.txt` = prompt 2 v2. Edit these to change the behaviour. |
| `rag.py` | The pipeline (prompt filling, parsing, the step-2 loop, citation parsing). |
| `app.py` | HTTP API for the frontend: `POST /api/chat`, `GET /api/health`. |
| `ask.py` | Ask a question from the terminal. |
| `eval/requests/` | Test questions. |
| `.env.example` | Template for your settings and API key. |

## Setup (Windows, once)

1. Install **Python 3.11 or newer** from python.org. In the installer, tick **"Add python.exe to PATH"**.
   Check in a new terminal: `python --version`
2. In VS Code: **Terminal → New Terminal**, then:
   ```
   cd backend
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   copy .env.example .env
   ```
   After activating, the terminal prompt starts with `(.venv)`.
3. Open `backend/.env` and replace `sk-ant-...` with your Anthropic API key
   (from console.anthropic.com → API Keys).

## Every time

Open a terminal, then:
```
cd backend
.venv\Scripts\Activate.ps1
```

**Test one question in the terminal:**
```
python ask.py --file eval/requests/req2.txt
python ask.py --file eval/requests/req2.txt --trace     (also shows every raw reply from Claude)
python ask.py "My train from Fribourg to Lausanne was 90 minutes late. I have a GA."
```

**Start the API for the frontend:**
```
uvicorn app:app --reload --port 8000
```
Check it at http://localhost:8000/api/health

**Test without an API key** (canned answers, no cost): set `LLM_MODE=fake` in `.env`.

## Troubleshooting

- **"running scripts is disabled on this system"** when activating:
  run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, then try again.
- **"ANTHROPIC_API_KEY is not set"**: the `.env` file is missing or still has the placeholder.
- **"python is not recognized"**: reinstall Python with "Add to PATH" ticked, or use `py` instead of `python`.
- **Model not found**: set `ANTHROPIC_MODEL` in `.env` to a model your account can use.
