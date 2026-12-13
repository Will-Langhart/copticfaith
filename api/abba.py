"""Vercel Function — /api/abba: the Abba graph service.

Runs the LangGraph pipeline in abba/graph.py in-process and streams the run as
Server-Sent Events, in the event shape api/ask-father.js uses internally:

    {type:"status", text} · {type:"delta", text}
    {type:"meta", citations, scripture, suggestedFollowUps}
    {type:"done"} | {type:"error"}

It is an internal service: api/ask-father.js is the public endpoint (rate limit,
AG-UI, recovery) and the only caller. Every request must carry
`Authorization: Bearer $ABBA_INTERNAL_KEY`.

Env: ABBA_INTERNAL_KEY, ANTHROPIC_API_KEY, PINECONE_API_KEY (+ the optional
settings in abba/settings.py).

Local:  abba/.venv/bin/uvicorn api.abba:app --port 2024   (from the repo root)
"""
import hmac
import json
import logging
import os
import re
import sys
from pathlib import Path

from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, StreamingResponse
from starlette.routing import Route

# The graph package is written to run from inside abba/ (flat imports).
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "abba"))
from graph import graph  # noqa: E402

log = logging.getLogger("abba")


def _authorized(request: Request) -> bool:
    key = os.environ.get("ABBA_INTERNAL_KEY", "")
    if not key:
        # No key configured: fine on a developer's machine, never on Vercel.
        return not os.environ.get("VERCEL")
    return hmac.compare_digest(request.headers.get("authorization", ""), f"Bearer {key}")


def _text(message) -> str:
    """The text of a streamed model chunk; content is a string or a list of blocks."""
    content = message.content
    if isinstance(content, str):
        return content
    return "".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")


async def _events(run_input: dict):
    answer_started = False
    try:
        async for mode, chunk in graph.astream(run_input, stream_mode=["messages", "custom"]):
            if mode == "custom":
                if chunk.get("kind") == "status":
                    yield {"type": "status", "text": chunk["text"]}
                elif chunk.get("kind") == "meta":
                    yield {
                        "type": "meta",
                        "citations": chunk.get("citations", []),
                        "sources": chunk.get("sources", []),
                        "scripture": chunk.get("scripture", []),
                        "suggestedFollowUps": chunk.get("followups", []),
                    }
                continue

            # "messages": tokens from every model call in the graph. Only the
            # synthesize node writes the answer; the others are internal.
            message, metadata = chunk
            if metadata.get("langgraph_node") != "synthesize":
                continue
            text = _text(message)
            if not answer_started:
                text = re.sub(r"^\s*#{1,6}\s+", "", text)  # a stray leading markdown heading
            if text:
                answer_started = True
                yield {"type": "delta", "text": text}
        yield {"type": "done"}
    except Exception:
        # The caller recovers or reports; the cause belongs in our logs, not its stream.
        log.exception("abba run failed")
        yield {"type": "error"}


async def run(request: Request):
    if not _authorized(request):
        return JSONResponse({"error": "Unauthorized"}, status_code=401)
    try:
        body = await request.json()
        question = body["question"].strip()
    except Exception:
        question = ""
    if not question:
        return JSONResponse({"error": "question is required"}, status_code=400)

    run_input = {
        "question": question,
        "page_context": body.get("page_context"),
        "journey_stage": body.get("journey_stage"),
        "history": body.get("history") or [],
    }

    async def sse():
        async for event in _events(run_input):
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        sse(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


# One route for any path: Vercel serves this file at /api/abba.
app = Starlette(routes=[Route("/{path:path}", run, methods=["POST"])])
