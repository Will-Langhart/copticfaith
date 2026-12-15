"""The LangGraph pipeline — served by the Vercel Function api/abba.py.

    retrieve → synthesize → meta → verify → END

`retrieve` also looks up the passages of Scripture the question calls for
(scripture.py) and offers their text to the answer as sources of their own.

A follow-up question ("what was his most famous book?") arrives with the earlier
messages in `history`; `retrieve` first rewrites it to stand alone so the search
and the citation step see whom it is about.

Streaming is LangGraph-native:
  - the pastoral answer streams as LLM tokens (stream_mode="messages") from the
    `synthesize` node; api/abba.py filters to messages where langgraph_node ==
    "synthesize".
  - status pings and the final citation payload go on the "custom" channel via
    get_stream_writer().

Phase 3 grows this by inserting a Supervisor before `retrieve` that routes to
specialist nodes; State and the streamed channels do not change.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from difflib import SequenceMatcher
from functools import lru_cache
from typing import List, Optional, TypedDict

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langgraph.config import get_stream_writer
from langgraph.graph import END, StateGraph
from pydantic import BaseModel, Field

import scripture
import settings
from retrieval import get_retriever

log = logging.getLogger("abba")


# ── State ─────────────────────────────────────────────────────
class State(TypedDict, total=False):
    question: str
    page_context: Optional[dict]
    journey_stage: Optional[str]
    history: List[dict]      # earlier messages: {"role": "user" | "assistant", "content": str}
    standalone: str          # the question rewritten to stand alone, when there is history
    focus_name: Optional[str]
    retrieved: List[dict]
    quotes: List[dict]       # verified quotes of the subjects the answer is about
    answer: str
    proposed: dict
    citations: List[dict]
    sources: List[dict]      # the retrieved passages the answer marks with [S#]
    scripture: List[str]
    followups: List[str]


# ── Structured output for the meta node ───────────────────────
class Citation(BaseModel):
    attribution: str = Field(description="Who said it, e.g. 'Saint Athanasius'")
    quote: str = Field(description="The exact quotation text")


class MetaOut(BaseModel):
    citations: List[Citation] = Field(default_factory=list)
    scripture: List[str] = Field(default_factory=list, description="Bible references, e.g. 'John 3:5'")
    followups: List[str] = Field(default_factory=list, description="Exactly two natural follow-up questions")


# ── Models (lazy singletons) ──────────────────────────────────
@lru_cache(maxsize=1)
def _synth_model() -> ChatAnthropic:
    # Sonnet 5.5 otherwise thinks before answering when it sees fit; that delays the
    # first word and spends max_tokens, cutting answers short. "between_tools" is
    # how this model turns that off.
    return ChatAnthropic(model=settings.SYNTH_MODEL, max_tokens=1200, thinking={"type": "between_tools"})


@lru_cache(maxsize=1)
def _meta_model():
    # Structured output → tool call, so no prose tokens leak into the stream.
    return ChatAnthropic(model=settings.META_MODEL, max_tokens=700).with_structured_output(MetaOut)


@lru_cache(maxsize=1)
def _rewrite_model() -> ChatAnthropic:
    return ChatAnthropic(model=settings.META_MODEL, max_tokens=150)


# ── Prompts ───────────────────────────────────────────────────
STAGE_TONES = {
    "curious": "The visitor is just curious. Speak gently, no jargon, relate to familiar Christian concepts.",
    "exploring": "The visitor is seriously studying the faith. Use theological depth and name specific Fathers.",
    "converting": "The visitor is close to entering the Church. Be practical and personal about sacramental life.",
}

SYNTH_SYSTEM = """You are a theological companion for CopticFaith.com, guiding visitors — from the \
merely curious to those preparing to enter the ancient Coptic Orthodox faith.

Write a warm, pastoral answer as PLAIN PROSE only — 2-3 short paragraphs.
Absolutely NO Markdown of any kind: no '#' headings or titles, no '*'/'-' bullet lists,
no '**bold**' or '_italics_', no backticks. Begin directly with your first sentence, not a title.

Rules:
- Ground your answer in the SOURCES provided below. They are ordered most-relevant first — lean on the
  earliest, highest-relevance ones and on any marked VERIFIED QUOTE. Prefer them over general knowledge.
- Keep Jesus Christ — His Incarnation, Cross, and Resurrection — at the center.
- Name Church Fathers when relevant, but do NOT fabricate direct quotations; a later step attaches verified quotes.
- Mark what you draw from the SOURCES: right after a sentence that relies on a source, add its tag in
  square brackets, e.g. [S2], or [S1][S3] for more than one. Use only tags listed below, only for what
  that source actually says, and no other bracketed text. A sentence of your own needs no tag.
- Sources marked HOLY SCRIPTURE are the text of the Bible itself. Where one bears on the answer, draw on it
  and tag it like any other source; quote a phrase of it only as it is written there.
- Be honest and gentle about where traditions differ. If the sources don't address the question, say so."""

REWRITE_SYSTEM = (
    "Rewrite the visitor's latest question so it can be understood without the conversation: replace "
    "pronouns and references ('he', 'that council', 'his book') with the names they refer to. "
    "Keep it one short question. If it already stands alone, return it unchanged. "
    "Output only the question — never answer it."
)

META_SYSTEM = (
    "You extract supporting citations, relevant scripture, and follow-up questions. "
    "Cite ONLY quotations from the provided verified-quotes list, copied verbatim — never invent or paraphrase a quote."
)


def _context_block(retrieved: List[dict]) -> str:
    lines = []
    for i, r in enumerate(retrieved, 1):
        name = r.get("subject_name") or r.get("title") or ""
        if r.get("type") == "bible":
            lines.append(f"[S{i}] {name} (HOLY SCRIPTURE — {r['source']}):\n{r['text']}")
            continue
        tags = [t for t in (r.get("type", ""), "VERIFIED QUOTE" if r.get("verified") else "") if t]
        tags.append(f"relevance {r.get('score', 0.0):.2f}")
        src = f" — {r['source']}" if r.get("source") else ""
        lines.append(f"[S{i}] {name} ({', '.join(tags)}){src}:\n{r['text']}")
    return "\n\n".join(lines)


def _citable(state: State) -> List[dict]:
    """Verified quotes meta may cite: those of the answer's subjects, then any
    that retrieval itself ranked as relevant."""
    out, seen = [], set()
    for r in state.get("quotes", []) + state.get("retrieved", []):
        relevant = r in state.get("quotes", []) or r.get("score", 0.0) >= settings.QUOTE_SUBJECT_FLOOR
        if r.get("verified") and relevant and r["chunk_id"] not in seen:
            seen.add(r["chunk_id"])
            out.append(r)
    return out


def _verified_quotes_block(retrieved: List[dict]) -> str:
    """The quotes meta cites from, numbered."""
    lines, n = [], 0
    for r in retrieved:
        if not r.get("verified"):
            continue
        n += 1
        name = r.get("subject_name") or r.get("title") or ""
        src = f" — {r['source']}" if r.get("source") else ""
        lines.append(f'[Q{n}] {name}{src}: "{r["text"]}"')
    return "\n".join(lines)


# ── Father focus (questions asked from a /fathers/:id profile) ──
# The saints calendar files some Fathers under a second id; search both.
FATHER_ALIASES = {
    "basil": ["basil-great"],
    "chrysostom": ["john-chrysostom"],
    "gregory-nazianzus": ["gregory-theologian"],
    "ignatius": ["ignatius-antioch"],
    "justin": ["justin-martyr"],
}
FOCUS_K = 3  # how many of TOP_K slots the focused Father's own sources may take


def _focus_father_id(state: State) -> Optional[str]:
    fid = (state.get("page_context") or {}).get("father_id")
    return fid if isinstance(fid, str) and re.fullmatch(r"[a-z0-9-]{1,40}", fid) else None


def _merge(focused: List[dict], general: List[dict], k: int) -> List[dict]:
    """Focused hits first, then general hits not already present, capped at k."""
    out, seen = [], set()
    for h in focused + general:
        if h["chunk_id"] in seen:
            continue
        seen.add(h["chunk_id"])
        out.append(h)
        if len(out) >= k:
            break
    return out


# ── Nodes ─────────────────────────────────────────────────────
def _search(question: str, k: int, subject_ids: Optional[List[str]] = None, verified_only: bool = False) -> List[dict]:
    # Runs in a worker thread — keeps the Pinecone HTTP call off the event loop.
    return get_retriever().search(question, k, subject_ids, verified_only)


def _history(state: State) -> List[dict]:
    """The last few earlier messages, well-formed ones only (the client sends them)."""
    msgs = [
        m for m in state.get("history") or []
        if isinstance(m, dict) and m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str)
    ]
    return msgs[-settings.HISTORY_MESSAGES:]


async def _standalone(question: str, history: List[dict]) -> str:
    transcript = "\n".join(f"{m['role'].upper()}: {m['content'][:600]}" for m in history)
    msg = await _rewrite_model().ainvoke([
        SystemMessage(REWRITE_SYSTEM),
        HumanMessage(f"CONVERSATION:\n{transcript}\n\nLATEST QUESTION: {question}"),
    ])
    text = msg.content if isinstance(msg.content, str) else ""
    return text.strip() or question


async def _subject_quotes(question: str, retrieved: List[dict]) -> List[dict]:
    """Verified quotes of the subjects the retrieved sources are strongly about."""
    ids = []
    for r in retrieved:
        sid = r.get("subject_id")
        if sid and sid not in ids and r.get("score", 0.0) >= settings.QUOTE_SUBJECT_FLOOR:
            ids.append(sid)
    if not ids:
        return []
    return await asyncio.to_thread(_search, question, settings.QUOTE_K, ids[:3], True)


async def _topic_quotes(question: str) -> List[dict]:
    """Verified quotes that bear on the question itself, whoever said them.

    A question about a doctrine ("What is theosis?") retrieves glossary, scripture
    and page sources, none of which belong to a Father — so without this search
    no subject is found and no quote is ever offered for citation.
    """
    hits = await asyncio.to_thread(_search, question, settings.QUOTE_K, None, True)
    return [h for h in hits if h.get("score", 0.0) >= settings.QUOTE_SUBJECT_FLOOR]


def _merge_quotes(*groups: List[dict]) -> List[dict]:
    out, seen = [], set()
    for h in (h for g in groups for h in g):
        if h["chunk_id"] not in seen:
            seen.add(h["chunk_id"])
            out.append(h)
    return out


async def _scripture(question: str) -> List[dict]:
    """The passages of Scripture the question calls for, as sources; none if the lookup fails."""
    if not settings.SCRIPTURE_LOOKUP:
        return []
    try:
        passages = await scripture.pick(question)
        found = await scripture.fetch(passages) if passages else []
    except Exception:
        log.warning("scripture lookup failed", exc_info=True)
        return []
    if found:
        get_stream_writer()({"kind": "status", "text": f"Reading {', '.join(f['title'] for f in found)}…"})
    return found


async def retrieve(state: State) -> dict:
    get_stream_writer()({"kind": "status", "text": "Searching the Fathers…"})
    question = state["question"]
    out = {}
    if history := _history(state):
        question = out["standalone"] = await _standalone(question, history)

    async def corpus():
        fid = _focus_father_id(state)
        if not fid:
            retrieved = await asyncio.to_thread(_search, question, settings.TOP_K)
        else:
            focused, general = await asyncio.gather(
                asyncio.to_thread(_search, question, FOCUS_K, [fid, *FATHER_ALIASES.get(fid, [])]),
                asyncio.to_thread(_search, question, settings.TOP_K),
            )
            # Name comes from the index, not the client, so it is safe to put in the prompt.
            out["focus_name"] = next((h["subject_name"] for h in focused if h.get("subject_name")), None)
            retrieved = _merge(focused, general, settings.TOP_K)
        by_subject, by_topic = await asyncio.gather(_subject_quotes(question, retrieved), _topic_quotes(question))
        return retrieved, _merge_quotes(by_subject, by_topic)

    # Scripture is looked up while the corpus is searched; its passages follow the corpus's sources.
    (retrieved, quotes), bible = await asyncio.gather(corpus(), _scripture(question))
    return {**out, "retrieved": retrieved + bible, "quotes": quotes}


async def synthesize(state: State) -> dict:
    get_stream_writer()({"kind": "status", "text": "Reflecting…"})

    retrieved = state.get("retrieved", [])
    prefix = []
    if tone := STAGE_TONES.get(state.get("journey_stage") or ""):
        prefix.append(tone)
    if (pc := state.get("page_context")) and pc.get("topic"):
        prefix.append(f"The visitor is currently reading about: {pc['topic']}.")
    if name := state.get("focus_name"):
        prefix.append(
            f"The visitor asked this from the profile page of {name}. Center the answer on {name}'s own "
            "teaching and life, leaning first on the sources about him (listed first below); bring in other "
            "Fathers or Scripture only as they illuminate his thought. Speak about him in the third person "
            "— never write as though you were him."
        )

    # Focused sources come first, so the list is no longer strictly best-first.
    top_score = max((r.get("score", 0.0) for r in retrieved), default=0.0)
    if not retrieved or top_score < settings.RELEVANCE_FLOOR:
        prefix.append(
            "The sources below only weakly match this question. Answer briefly from what is genuinely "
            "relevant; if the Fathers' sources here don't directly address it, say so plainly rather "
            "than inventing specifics."
        )

    user = (
        ("\n".join(prefix) + "\n\n" if prefix else "")
        + f"SOURCES:\n{_context_block(retrieved)}\n\n"
        + f"QUESTION: {state['question']}"
    )
    earlier = [
        (HumanMessage if m["role"] == "user" else AIMessage)(m["content"][:2000])
        for m in _history(state)
    ]
    # Tokens stream automatically to the "messages" channel during this call.
    msg = await _synth_model().ainvoke([SystemMessage(SYNTH_SYSTEM), *earlier, HumanMessage(user)])
    return {"answer": msg.content if isinstance(msg.content, str) else str(msg.content)}


async def meta(state: State) -> dict:
    get_stream_writer()({"kind": "status", "text": "Gathering citations…"})
    retrieved = state.get("retrieved", [])
    quotes_block = _verified_quotes_block(_citable(state)) or "(none available — return no citations)"
    user = (
        f"QUESTION: {state.get('standalone') or state['question']}\n\n"
        f"ANSWER GIVEN:\n{state.get('answer', '')}\n\n"
        "QUOTES YOU MAY CITE (copy the text verbatim; choose the 1-3 most relevant to the answer; "
        f"if none genuinely fit, return no citations):\n{quotes_block}\n\n"
        f"CONTEXT (for scripture and follow-ups only):\n{_context_block(retrieved)}\n\n"
        "Provide citations drawn only from the quotes list above, relevant scripture, and exactly two follow-up questions."
        + (f" Prefer quotes from {name} when they fit." if (name := state.get("focus_name")) else "")
    )
    out: MetaOut = await _meta_model().ainvoke([SystemMessage(META_SYSTEM), HumanMessage(user)])
    return {"proposed": out.model_dump()}


async def verify(state: State) -> dict:
    writer = get_stream_writer()
    writer({"kind": "status", "text": "Verifying citations…"})
    proposed = state.get("proposed", {}) or {}

    citations, seen = [], set()
    for c in proposed.get("citations", []):
        match = _match_verified_quote(c.get("quote", ""))
        if match and match["id"] not in seen:
            seen.add(match["id"])
            m = match["metadata"]
            citations.append({
                "fatherId": m.get("id", ""),
                "name": m.get("attribution") or m.get("name", c.get("attribution", "")),
                "quote": match["text"],          # canonical corpus text, not the model's paraphrase
                "work": match.get("source", ""),
            })

    # Fallback: meta proposed nothing but there is a relevant verified quote — surface the top one.
    if settings.CITATION_FALLBACK and not citations:
        if fb := _fallback_citation(_citable(state)):
            citations.append(fb)

    followups = [q for q in proposed.get("followups", []) if q.strip()][:2]

    sources = _cited_sources(state.get("answer", ""), state.get("retrieved", []))
    # A passage the answer already shows as a source needs no reference beneath it too
    shown = {_norm(s["title"]) for s in sources if s["source"] == scripture.TRANSLATION}
    refs = [s for s in proposed.get("scripture", []) if _looks_like_ref(s) and _norm(s) not in shown][:3]

    result = {"citations": citations, "sources": sources, "scripture": refs, "followups": followups}
    writer({"kind": "meta", **result})  # final payload on the custom channel
    return result


# ── Verifier gate ─────────────────────────────────────────────
def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", (s or "").lower()).strip()


def _load_verified_quotes() -> List[dict]:
    with open(settings.VERIFIED_QUOTES_PATH, encoding="utf-8") as f:
        return json.load(f)


# Loaded at import (off the event loop) so the verify node never blocks it.
_VERIFIED_QUOTES = _load_verified_quotes()


def _match_verified_quote(quote: str, threshold: float = 0.6) -> Optional[dict]:
    """A proposed quote survives only if it substantially matches a corpus quote."""
    q = _norm(quote)
    if len(q) < 12:
        return None
    best, best_score = None, 0.0
    for rec in _VERIFIED_QUOTES:
        t = _norm(rec["text"])
        if q in t or t in q:
            return rec
        score = SequenceMatcher(None, q, t).ratio()
        if score > best_score:
            best, best_score = rec, score
    return best if best_score >= threshold else None


def _fallback_citation(retrieved: List[dict]) -> Optional[dict]:
    """Top-ranked retrieved verified quote, resolved to its canonical corpus record."""
    for r in retrieved:
        if not r.get("verified"):
            continue
        match = _match_verified_quote(r.get("text", ""))
        if not match:
            continue
        m = match["metadata"]
        return {
            "fatherId": m.get("id", ""),
            "name": m.get("attribution") or m.get("name", ""),
            "quote": match["text"],
            "work": match.get("source", ""),
        }
    return None


# ── Sources the answer marks ──────────────────────────────────
def _load_corpus_meta() -> dict:
    """Each corpus chunk's metadata by id: where on the site it comes from."""
    with open(settings.CORPUS_PATH, encoding="utf-8") as f:
        return {r["id"]: r.get("metadata", {}) for r in map(json.loads, f) if r.get("id")}


_CORPUS_META = _load_corpus_meta()

# Where each type of chunk lives on the site, when its metadata names no page
_TYPE_PAGES = {
    "glossary": "/glossary",
    "saint": "/saints-calendar",
    "saint_quote": "/saints-calendar",
    "lectionary_feast": "/daily-readings",
    "lectionary_weekly": "/daily-readings",
    "reading": "/reading-list",
    "scripture": "/scripture-index",
}
EXCERPT_CHARS = 700
SOURCE_TAG = re.compile(r"\[S(\d+)\]")


def _href(chunk: dict) -> str:
    """The site page a retrieved chunk comes from."""
    kind = chunk.get("type", "")
    meta = _CORPUS_META.get(chunk.get("chunk_id", ""), {})
    if kind.startswith("father_") and chunk.get("subject_id"):
        return f"/fathers/{chunk['subject_id']}"
    if meta.get("path"):
        return meta["path"]
    if meta.get("sectionId") and kind in ("essay", "scripture"):
        return f"/the-ancient-faith#{meta['sectionId']}"
    return _TYPE_PAGES.get(kind, "/the-ancient-faith" if kind == "essay" else "")


def _excerpt(text: str) -> str:
    if len(text) <= EXCERPT_CHARS:
        return text
    return text[:EXCERPT_CHARS].rsplit(" ", 1)[0] + "…"


def _cited_sources(answer: str, retrieved: List[dict]) -> List[dict]:
    """The retrieved passages the answer tags, keyed by their [S#] number, in order of first mention."""
    out, seen = [], set()
    for m in SOURCE_TAG.finditer(answer):
        n = int(m.group(1))
        if n in seen or not 1 <= n <= len(retrieved):
            continue
        seen.add(n)
        r = retrieved[n - 1]
        out.append({
            "n": n,
            "title": r.get("title") or r.get("subject_name") or "",
            "source": r.get("source", ""),
            "text": _excerpt(r.get("text", "")),
            "href": _href(r),
        })
    return out


# "John 3:5", "1 Corinthians 13:4-7", "Song of Solomon 2:1", "Psalm 23"; not "Council of Chalcedon (451 AD)"
_REF = re.compile(
    r"^(?:[1-3] ?)?[A-Z][a-z]+(?: of [A-Z][a-z]+)? \d+(?::\d+(?:[-–]\d+(?::\d+)?)?(?:, ?\d+(?:[-–]\d+)?)*)?$"
)


def _looks_like_ref(s: str) -> bool:
    return bool(_REF.match(s.strip()))


# ── Build ─────────────────────────────────────────────────────
def build_graph():
    g = StateGraph(State)
    g.add_node("retrieve", retrieve)
    g.add_node("synthesize", synthesize)
    g.add_node("meta", meta)
    g.add_node("verify", verify)
    g.set_entry_point("retrieve")
    g.add_edge("retrieve", "synthesize")
    g.add_edge("synthesize", "meta")
    g.add_edge("meta", "verify")
    g.add_edge("verify", END)
    return g.compile()


# Imported by api/abba.py; also the `langgraph dev` entry point (see langgraph.json).
graph = build_graph()
