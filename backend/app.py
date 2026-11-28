"""HTTP API for the chat. Run with:  uvicorn app:app --reload --port 8000"""

from __future__ import annotations

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

load_dotenv(Path(__file__).resolve().parent / ".env")

from rag import Conversation, PipelineError, RagPipeline, build_llm_from_env  # noqa: E402

log = logging.getLogger("rag")

app = FastAPI(title="Passenger rights RAG")
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)

pipeline = RagPipeline(build_llm_from_env())
conversations: dict[str, Conversation] = {}  # in memory: cleared when the server restarts


class ChatRequest(BaseModel):
    message: str
    conversationId: str | None = None


@app.get("/api/health")
def health() -> dict:
    return {
        "ok": True,
        "llm": pipeline.llm.name,
        "documents": {d.id: d.title for d in pipeline.documents.values()},
    }


@app.post("/api/chat")
def chat(request: ChatRequest) -> dict:
    conversation = conversations.get(request.conversationId or "")
    if conversation is None:
        conversation = Conversation()
        conversations[conversation.id] = conversation
    try:
        result = pipeline.handle(conversation, request.message)
    except PipelineError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:  # API errors, network problems, ...
        log.exception("Chat request failed")
        raise HTTPException(status_code=502, detail=f"{type(exc).__name__}: {exc}") from exc
    data = result.to_dict()
    if os.getenv("RAG_DEBUG", "1") != "1":
        data.pop("trace", None)
    return data
