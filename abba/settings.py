"""Central config. Reads .env; paths resolve relative to this file's dir."""
import os
from pathlib import Path
from dotenv import load_dotenv

BASE = Path(__file__).resolve().parent
load_dotenv(BASE / ".env")


def _path(env: str, default: str) -> Path:
    p = Path(os.getenv(env, default))
    return p if p.is_absolute() else (BASE / p).resolve()


ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")

SYNTH_MODEL = os.getenv("SYNTH_MODEL", "claude-sonnet-5-5")
META_MODEL = os.getenv("META_MODEL", "claude-haiku-4-5-20251001")

# Pinecone (integrated inference — embeddings happen server-side)
PINECONE_API_KEY = os.getenv("PINECONE_API_KEY", "")
PINECONE_INDEX = os.getenv("PINECONE_INDEX", "coptic-corpus")
PINECONE_NAMESPACE = os.getenv("PINECONE_NAMESPACE", "copticfaith")
PINECONE_EMBED_MODEL = os.getenv("PINECONE_EMBED_MODEL", "multilingual-e5-large")

# Corpus lives inside abba/ so it ships with the deployment build.
CORPUS_PATH = _path("CORPUS_PATH", "corpus/corpus.jsonl")
VERIFIED_QUOTES_PATH = _path("VERIFIED_QUOTES_PATH", "corpus/verified_quotes.json")

TOP_K = int(os.getenv("TOP_K", "6"))

# Reranking — fetch more candidates, then rerank to TOP_K for better precision.
RERANK_MODEL = os.getenv("RERANK_MODEL", "pinecone-rerank-v0")
RERANK_CANDIDATES = int(os.getenv("RERANK_CANDIDATES", "24"))

# Answer honesty: if the top rerank score falls below this floor (or nothing is
# retrieved), synth is told the sources are thin and to avoid inventing specifics.
# Conservative default — rarely fires. TODO: tune to real pinecone-rerank-v0 scores.
RELEVANCE_FLOOR = float(os.getenv("RELEVANCE_FLOOR", "0.15"))

# Citations: a subject whose retrieved chunk scores at least this is one the
# answer is "about", so that subject's verified quotes are offered to meta.
QUOTE_SUBJECT_FLOOR = float(os.getenv("QUOTE_SUBJECT_FLOOR", "0.3"))
QUOTE_K = int(os.getenv("QUOTE_K", "4"))

# Follow-up questions: how many earlier messages the graph reads.
HISTORY_MESSAGES = int(os.getenv("HISTORY_MESSAGES", "6"))

# Safety net: if meta proposes no citations but a verified quote was retrieved,
# surface the top one so the "Fathers Speak" card still populates.
CITATION_FALLBACK = os.getenv("CITATION_FALLBACK", "true").strip().lower() != "false"

# Holy Scripture: retrieve looks up the passages a question calls for (scripture.py)
# and offers their text as sources. "false" turns the lookup off.
SCRIPTURE_LOOKUP = os.getenv("SCRIPTURE_LOOKUP", "true").strip().lower() != "false"
SCRIPTURE_K = int(os.getenv("SCRIPTURE_K", "3"))
SCRIPTURE_TIMEOUT = float(os.getenv("SCRIPTURE_TIMEOUT", "4"))
