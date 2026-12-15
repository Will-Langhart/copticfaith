"""Holy Scripture for the graph: the passages a question calls for, in the
World English Bible, as sources the answer can tag like any other.

A small model names the passages (book, chapter, verses) as structured output;
their text then comes from bible.helloao.org, the source /api/bible serves the
site from. The answer is written from that text, so a passage the model
misremembers is never quoted as saying what it does not.
"""
from __future__ import annotations

import asyncio
import logging
from functools import lru_cache
from typing import List, Literal

import httpx
from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel, Field

import settings

log = logging.getLogger("abba.scripture")

SOURCE = "https://bible.helloao.org/api/eng_web"
TRANSLATION = "World English Bible"
MAX_VERSES = 8

# USFM codes of the books the World English Bible carries, deuterocanon included
Book = Literal[
    "GEN", "EXO", "LEV", "NUM", "DEU", "JOS", "JDG", "RUT", "1SA", "2SA", "1KI", "2KI",
    "1CH", "2CH", "EZR", "NEH", "EST", "JOB", "PSA", "PRO", "ECC", "SNG", "ISA", "JER",
    "LAM", "EZK", "DAN", "HOS", "JOL", "AMO", "OBA", "JON", "MIC", "NAM", "HAB", "ZEP",
    "HAG", "ZEC", "MAL", "MAT", "MRK", "LUK", "JHN", "ACT", "ROM", "1CO", "2CO", "GAL",
    "EPH", "PHP", "COL", "1TH", "2TH", "1TI", "2TI", "TIT", "PHM", "HEB", "JAS", "1PE",
    "2PE", "1JN", "2JN", "3JN", "JUD", "REV",
    "TOB", "JDT", "WIS", "SIR", "BAR", "1MA", "2MA",
]


class Passage(BaseModel):
    book: Book = Field(description="USFM book code, e.g. JHN for John, ROM for Romans, PSA for Psalms")
    chapter: int = Field(ge=1)
    first_verse: int = Field(ge=1)
    last_verse: int = Field(ge=1, description=f"Same chapter; at most {MAX_VERSES} verses after first_verse")


class Pick(BaseModel):
    passages: List[Passage] = Field(default_factory=list, max_length=3)


PICK_SYSTEM = (
    "You choose the passages of Holy Scripture that bear most directly on a visitor's question about "
    "the Coptic Orthodox faith: the verses the Church and her Fathers read on that subject. "
    f"Choose 1 to {settings.SCRIPTURE_K} short passages (a few verses each, all in one chapter), most "
    "important first. Use the verse numbering of English Bibles (Psalms as in the KJV). "
    "If Scripture has little to say on the question (a date, a person after the apostles, a church "
    "practice's history), return no passages rather than a loose fit."
)


@lru_cache(maxsize=1)
def _pick_model():
    return ChatAnthropic(model=settings.META_MODEL, max_tokens=300).with_structured_output(Pick)


async def pick(question: str) -> List[Passage]:
    out: Pick = await _pick_model().ainvoke([SystemMessage(PICK_SYSTEM), HumanMessage(question)])
    return out.passages[: settings.SCRIPTURE_K]


# ── Text ──────────────────────────────────────────────────────
def verse_text(content: list) -> str:
    """A verse's content: strings, or {text} runs between footnote marks ({noteId});
    in poetry each line is a run of its own. A mark stands where a space was."""
    parts = []
    for item in content:
        if isinstance(item, str):
            parts.append(item)
        elif isinstance(item, dict) and item.get("text") is not None:
            parts.append(" " + item["text"])
        else:
            parts.append(" ")
    text = " ".join("".join(parts).split())
    for p in ",.;:!?’”)":
        text = text.replace(" " + p, p)
    return text


def select(chapter: dict, passage: Passage) -> List[tuple]:
    """(verse, text) for the passage's verses in a chapter as the source serves it."""
    last = min(max(passage.last_verse, passage.first_verse), passage.first_verse + MAX_VERSES - 1)
    return [
        (item["number"], verse_text(item.get("content", [])))
        for item in chapter["chapter"]["content"]
        if item.get("type") == "verse" and passage.first_verse <= item["number"] <= last
    ]


def label(book_name: str, passage: Passage, verses: List[tuple]) -> str:
    name = "Psalm" if passage.book == "PSA" else book_name
    first, last = verses[0][0], verses[-1][0]
    return f"{name} {passage.chapter}:{first}" + (f"-{last}" if last != first else "")


# ── Fetching ──────────────────────────────────────────────────
_chapters: dict = {}  # (book, chapter) → the source's JSON; a warm instance keeps them


async def _chapter(client: httpx.AsyncClient, book: str, chapter: int) -> dict:
    key = (book, chapter)
    if key not in _chapters:
        res = await client.get(f"{SOURCE}/{book}/{chapter}.json")
        res.raise_for_status()
        if len(_chapters) >= 300:
            _chapters.clear()
        _chapters[key] = res.json()
    return _chapters[key]


async def fetch(passages: List[Passage]) -> List[dict]:
    """The passages as retrieved sources, in the shape retrieval.py gives its hits.
    One that cannot be fetched, or names no verses, is left out."""
    async with httpx.AsyncClient(timeout=settings.SCRIPTURE_TIMEOUT) as client:
        chapters = await asyncio.gather(
            *(_chapter(client, p.book, p.chapter) for p in passages), return_exceptions=True
        )
    out, seen = [], set()
    for p, ch in zip(passages, chapters):
        if isinstance(ch, Exception):
            log.warning("scripture fetch failed for %s %s: %s", p.book, p.chapter, ch)
            continue
        verses = select(ch, p)
        if not verses:
            continue
        ref = label(ch["book"]["commonName"], p, verses)
        if ref in seen:
            continue
        seen.add(ref)
        out.append({
            "chunk_id": f"bible:{p.book}.{p.chapter}.{verses[0][0]}-{verses[-1][0]}",
            "type": "bible",
            "title": ref,
            "source": TRANSLATION,
            "verified": False,
            "subject_id": "",
            "subject_name": ref,
            "text": " ".join(text for _, text in verses),
            "score": 0.0,
        })
    return out
