# Abba — LangGraph service

Grounded, self-verifying backend for the **Ask a Church Father** widget. A
retrieval-augmented LangGraph pipeline that gates every quotation against a
vetted corpus. It runs as a Vercel Function in this project
([`api/abba.py`](../api/abba.py)), deployed with the site on every push.

```
browser ──AG-UI──▶ api/ask-father.js ──▶ api/abba.py ──▶ graph.py
                   public: rate limit,    internal:       the pipeline
                   AG-UI, recovery        shared secret
```

If the graph service is unreachable or fails before writing any of the answer,
`api/ask-father.js` answers directly with Claude instead, without citation cards,
and marks the answer unverified so the widget can say the quotes were not checked.

```
retrieve → synthesize → meta → verify → END
```

- **retrieve** — semantic search over the corpus (Pinecone, integrated inference).
- **synthesize** — streams the pastoral answer (Claude Sonnet), grounded in retrieved sources.
- **meta** — Claude Haiku proposes citations / scripture / follow-ups (structured output).
- **verify** — the anti-hallucination gate: a proposed quote survives only if it
  matches a record in `corpus/verified_quotes.json`; the canonical text + real
  source are attached, unverifiable quotes are dropped.

Embeddings happen server-side in Pinecone, so the service ships no local model —
cold starts stay light on serverless.

## Local development

```bash
cd abba
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # add ANTHROPIC_API_KEY, PINECONE_API_KEY

python ingest.py              # creates the Pinecone index + upserts the corpus

cd .. && uvicorn api.abba:app --port 2024    # the graph service, as deployed
```

Point the proxy at it with `ABBA_URL=http://localhost:2024/api/abba` (for
example under `vercel dev`). With no `ABBA_INTERNAL_KEY` set, the local service
accepts unauthenticated requests; on Vercel it refuses them.

To watch each node run (and the verifier's decisions), `langgraph dev` from
`abba/` opens LangGraph Studio against the same graph. It is a development tool
only; nothing in production depends on LangSmith.

## Streaming contract

`graph.py` streams on two LangGraph channels; `api/abba.py` turns them into the
events `api/ask-father.js` relays (and re-encodes as AG-UI for the widget):

| LangGraph stream | Service emits |
|---|---|
| `messages` where `langgraph_node == "synthesize"` | `{type:"delta", text}` |
| `custom` `{kind:"status"}` | `{type:"status", text}` |
| `custom` `{kind:"meta", ...}` | `{type:"meta", citations, scripture, suggestedFollowUps}` |
| run end | `{type:"done"}`, or `{type:"error"}` if the run raised |

Request body: `{ question, page_context?, journey_stage?, history? }`, with
`Authorization: Bearer $ABBA_INTERNAL_KEY`.

## Deploying

Nothing separate: the service ships with the site. Vercel builds `api/abba.py`
with the root `requirements.txt`; `vercel.json` sets its duration and keeps the
frontend out of its bundle. Environment variables, in the Vercel project:

| Variable | Used by | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | both functions | the models |
| `PINECONE_API_KEY` | `api/abba.py` | retrieval (same key `ingest.py` used) |
| `ABBA_INTERNAL_KEY` | both functions | shared secret between proxy and service |
| `ABBA_URL` | `api/ask-father.js` | optional: a graph service somewhere else |

## Regenerating the corpus

Produced from the React app's `src/data/*.js` (writes into `abba/corpus/`):

```bash
cd .. && node scripts/export-corpus.mjs && cd abba && python ingest.py
```

## Growing to multi-agent (Phase 3)

Insert a **supervisor** node before `retrieve` that classifies intent and routes
to specialist nodes (doctrine / saints / scripture / comparative), each filtering
retrieval by chunk `type`. The `State` and streamed channels do not change.
