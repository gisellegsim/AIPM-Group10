# Compass8: SBB delay compensation assistant

Compass8 is a chat assistant that helps rail passengers in Switzerland understand whether they are entitled to compensation for a delayed train, bus or tram, how much they can get, and until when they can claim.

The passenger describes what happened in their own words (in English, French, German or Italian). The assistant checks the situation against SBB's passenger-rights rules, answers in plain language with the sources it relied on, and then guides the passenger to the claim. When a situation is not covered by the rules (for example a hotel, a taxi or a meal), it does not guess and points to SBB's online form instead.

This is a prototype built for the AI Product Management course (Group 10). It is not an official SBB product.

## How it is built

The project has two parts that run side by side:

- **Front end** (`src/`, at the root of the repository): the chat interface the passenger sees, in the browser.
- **Back end** (`backend/`): a Python server that reads the rules, calls the AI model and computes the answer.

The front end sends the passenger's message to the back end and displays what comes back. For how the back end works, how to configure it and what cases it handles, see [`backend/README.md`](backend/README.md).

## Run the whole project

You need two terminals open at the same time.

### Prerequisites

- **Python 3.9 or newer** for the back end.
- **Node.js** (LTS version, from https://nodejs.org) for the front end.
- **Git LFS**: the project's images are stored with it. Install it once, before cloning or pulling:
  ```bash
  brew install git-lfs     # macOS
  git lfs install
  ```
  On Windows, Git LFS comes with Git for Windows (https://git-scm.com); just run `git lfs install`. On Linux, use your package manager (for example `sudo apt install git-lfs`).

  If the images look broken after cloning, run `git lfs pull`.
- **An API key** for the AI model (Mistral or Anthropic). It goes in `backend/.env`, which is not committed to git. See `backend/README.md`.

### Terminal 1: back end

Follow the steps in [`backend/README.md`](backend/README.md) (virtual environment, installing the requirements, creating `backend/.env`). Once it is set up, the server starts with:

```bash
# macOS / Linux
cd backend
source .venv/bin/activate
uvicorn api:app --port 8000 --reload
```

```powershell
# Windows (PowerShell)
cd backend
.venv\Scripts\Activate.ps1
uvicorn api:app --port 8000 --reload
```

On Windows, if PowerShell refuses to run the activation script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use the Command Prompt with `.venv\Scripts\activate.bat`.

To check that it runs, open http://localhost:8000/api/health.

### Terminal 2: front end

From the root of the repository:

```bash
npm install -g pnpm      # only if you do not have pnpm yet
pnpm install             # first time only
pnpm dev
```

Without pnpm, `npm install` then `npm run dev` also work (do not commit the `package-lock.json` that npm creates).

Then open the address shown in the terminal, normally http://localhost:8443.

The front end talks to the back end at `http://localhost:8000` by default. If the page loads but answers fail, the back end is probably not running.

### Front end without the back end

To look at the interface without an API key, start it in demo mode. It then shows fixed example answers and does not call the back end:

```bash
# macOS / Linux
VITE_RAG_MODE=mock pnpm dev
```

```powershell
# Windows (PowerShell)
$env:VITE_RAG_MODE="mock"; pnpm dev
```

## Repository layout

| Path | Contents |
|---|---|
| `src/` | the front end |
| `public/` | static files and images (stored with Git LFS) |
| `backend/` | the Python back end, with its own README |
| `.figma/` | Figma Make settings. `.figma/make/site.json` is read by the front end build, so keep it |
