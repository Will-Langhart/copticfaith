/**
 * Vercel Serverless Function — /api/ask-father
 *
 * Two modes, chosen at request time:
 *   • LANGGRAPH_API_URL set  → thin, low-latency streaming proxy to the Abba
 *     LangGraph deployment (grounded, self-verifying pipeline). If the graph
 *     is unreachable or fails before writing any of the answer, the request
 *     is answered by the fallback mode instead, without citation cards: only
 *     the graph can verify a quotation.
 *   • LANGGRAPH_API_URL unset → fallback to the original direct-Anthropic bot,
 *     so `main` (and production) keeps working until the graph is deployed and
 *     the env var is set in Vercel. Setting the env var flips the cutover.
 *
 * Both modes describe a run with the same internal events
 *   {type:'status'} · {type:'delta'} · {type:'meta'} · {type:'error'} · {type:'done'}
 * which reach the client as an AG-UI event stream (https://docs.ag-ui.com) when
 * the request body is an AG-UI RunAgentInput ({threadId, runId, messages, …}).
 * A body of {question, pageContext} gets the internal events as-is: the
 * contract of clients built before AG-UI, such as installed iOS apps.
 *
 * Env:
 *   LANGGRAPH_API_URL    e.g. https://<deployment>.us.langgraph.app  (omit to use fallback)
 *   LANGGRAPH_API_KEY    LangSmith API key for the deployment
 *   LANGGRAPH_ASSISTANT  graph id (default "abba")
 *   ANTHROPIC_API_KEY    required by the fallback mode
 */

import { randomUUID } from 'node:crypto';

export const config = { maxDuration: 60 };

// ── Rate limiting (in-memory, per warm instance) ────────────
const rateLimitMap = new Map();
const RATE_LIMIT = 10;
const RATE_WINDOW = 60000;

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now - entry.windowStart > RATE_WINDOW) {
    rateLimitMap.set(ip, { count: 1, windowStart: now });
    return true;
  }
  if (entry.count >= RATE_LIMIT) return false;
  entry.count++;
  return true;
}

function sseHeaders(res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

// ── AG-UI event stream ──────────────────────────────────────
// Returns a send() that takes the internal events and writes them as AG-UI:
//   status → STEP_STARTED (closing the step before it)
//   delta  → TEXT_MESSAGE_START once, then TEXT_MESSAGE_CONTENT
//   meta   → CUSTOM "references"
//   error  → RUN_ERROR (ends the run; nothing follows it)
//   done   → RUN_FINISHED
function aguiEncoder(write, { threadId, runId }) {
  const messageId = randomUUID();
  let step = null;
  let textOpen = false;
  let failed = false;

  const endText = () => {
    if (textOpen) write({ type: 'TEXT_MESSAGE_END', messageId });
    textOpen = false;
  };
  const endStep = () => {
    if (step) write({ type: 'STEP_FINISHED', stepName: step });
    step = null;
  };

  write({ type: 'RUN_STARTED', threadId, runId });

  return (evt) => {
    if (failed) return;
    if (evt.type === 'delta') {
      if (!textOpen) write({ type: 'TEXT_MESSAGE_START', messageId, role: 'assistant' });
      textOpen = true;
      write({ type: 'TEXT_MESSAGE_CONTENT', messageId, delta: evt.text });
      return;
    }
    endText();
    if (evt.type === 'status') {
      endStep();
      step = evt.text;
      write({ type: 'STEP_STARTED', stepName: step });
    } else if (evt.type === 'meta') {
      write({
        type: 'CUSTOM',
        name: 'references',
        value: {
          citations: evt.citations,
          scripture: evt.scripture,
          suggestedFollowUps: evt.suggestedFollowUps,
        },
      });
    } else if (evt.type === 'error') {
      endStep();
      failed = true;
      write({ type: 'RUN_ERROR', message: evt.error });
    } else if (evt.type === 'done') {
      endStep();
      write({ type: 'RUN_FINISHED', threadId, runId });
    }
  };
}

/** Start the SSE response. `run` is set for AG-UI clients, null for older ones. */
function openStream(res, run) {
  sseHeaders(res);
  const write = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  return run ? aguiEncoder(write, run) : write;
}

const STAGE_TONES = {
  curious:    'VISITOR STAGE: Just Curious. Speak gently with no jargon. Compare to familiar Protestant or general Christian concepts. Do not assume prior knowledge of Orthodoxy. Keep it warm and inviting.',
  exploring:  'VISITOR STAGE: Seriously Exploring. This person is studying the faith critically. Use theological depth, cite specific Fathers and works, be honest and direct about where Coptic Orthodoxy differs from Protestantism.',
  converting: 'VISITOR STAGE: Preparing to Convert. This person is close to or actively entering the Church. Be practical and personal. Focus on sacramental life, what catechumenate involves, the lived experience of the faith.',
};

// ─────────────────────────────────────────────────────────────
// Mode A — LangGraph proxy
// ─────────────────────────────────────────────────────────────

// LangGraph message ids and metadata keys share a uuid after a "--" prefix
// (e.g. "lc_run--<uuid>" vs "run--<uuid>"); normalize to the uuid to map them.
const normId = (id) => (id || '').split('--').pop();

async function forwardToGraph(res, payload) {
  const { question, pageContext, journeyStage, history, run, signal } = payload;
  // The graph cannot answer: let the direct mode do it, on the open stream if there is one.
  const answerDirectly = (send) => askAnthropicDirect(res, { ...payload, unverified: true }, send);
  const API = process.env.LANGGRAPH_API_URL.replace(/\/$/, '');
  const headers = { 'content-type': 'application/json' };
  if (process.env.LANGGRAPH_API_KEY) headers['x-api-key'] = process.env.LANGGRAPH_API_KEY;

  let upstream;
  try {
    upstream = await fetch(`${API}/runs/stream`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        assistant_id: process.env.LANGGRAPH_ASSISTANT || 'abba',
        input: {
          question: question.trim(),
          page_context: pageContext ?? null,
          journey_stage: journeyStage ?? null,
          history,
        },
        stream_mode: ['messages', 'custom'],
      }),
      signal,
    });
  } catch (err) {
    if (signal.aborted) return res.end();
    console.error('abba fetch error:', err);
    return answerDirectly();
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '');
    console.error('abba upstream error:', upstream.status, detail);
    return answerDirectly();
  }

  const send = openStream(res, run);

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const nodeById = new Map();  // normalized msg id → langgraph node
  const sentLen = new Map();   // normalized msg id → chars already forwarded
  let runFailed = false;

  const handleEvent = (event, dataStr) => {
    if (!dataStr) return;
    let data;
    try { data = JSON.parse(dataStr); } catch { return; }

    if (event === 'messages/metadata') {
      for (const [key, val] of Object.entries(data)) {
        const node = val?.metadata?.langgraph_node;
        if (node) nodeById.set(normId(key), node);
      }
    } else if (event === 'messages/partial') {
      const msg = Array.isArray(data) ? data[0] : data;
      if (!msg) return;
      const id = normId(msg.id);
      if (nodeById.get(id) !== 'synthesize') return;  // ignore the meta node's tool-call message
      let text = msg.content;
      if (Array.isArray(text)) text = text.map((b) => (typeof b === 'string' ? b : b?.text || '')).join('');
      if (typeof text !== 'string') return;
      text = text.replace(/^\s*#{1,6}\s+/, '');  // strip a stray leading markdown heading (defensive)
      const prev = sentLen.get(id) || 0;
      if (text.length > prev) {
        send({ type: 'delta', text: text.slice(prev) });  // partials are cumulative → forward the diff
        sentLen.set(id, text.length);
      }
    } else if (event === 'custom') {
      if (data.kind === 'status') {
        send({ type: 'status', text: data.text });
      } else if (data.kind === 'meta') {
        send({
          type: 'meta',
          citations: data.citations || [],
          scripture: data.scripture || [],
          suggestedFollowUps: data.followups || [],
        });
      }
    } else if (event === 'error') {
      console.error('abba run error:', dataStr);
      runFailed = true;
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const blocks = buf.split(/\r?\n\r?\n/);  // LangGraph uses CRLF event separators
      buf = blocks.pop() ?? '';
      for (const block of blocks) {
        let event = 'message';
        const dataLines = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
        }
        handleEvent(event, dataLines.join('\n'));
      }
      if (runFailed) break;
    }
  } catch (err) {
    if (signal.aborted) return res.end();
    console.error('abba stream error:', err);
    runFailed = true;
  }

  if (runFailed) {
    reader.cancel().catch(() => {});
    if (sentLen.size === 0) return answerDirectly(send);
    send({ type: 'error', error: 'The answer was cut off. Please try again.' });
    return res.end();
  }
  send({ type: 'done' });
  res.end();
}

// ─────────────────────────────────────────────────────────────
// Mode B — direct Anthropic fallback (original behavior)
// ─────────────────────────────────────────────────────────────

const FATHERS_CONTEXT = `
SAINT ATHANASIUS THE APOSTOLIC (c.296–373 AD) — 20th Pope of Alexandria
Key teachings: Full divinity of the Son (homoousios), Incarnation as deification ("God became man that man might become God"), canon of Scripture. Exiled 5 times for Nicene faith. Works: On the Incarnation, Against the Arians, Life of Saint Anthony.

SAINT CYRIL OF ALEXANDRIA (c.376–444 AD) — 24th Pope of Alexandria
Key teachings: Theotokos (Virgin Mary as God-bearer), single united nature of Christ (miaphysitism), Twelve Anathemas against Nestorius. Presided at Council of Ephesus (431). Works: Twelve Anathemas, Commentary on John, On the Unity of Christ.

SAINT JOHN CHRYSOSTOM (347–407 AD) — Archbishop of Constantinople
Key teachings: Real presence in the Eucharist, care for the poor as service to Christ, high theology of priesthood. Golden-mouthed preacher. Works: Homilies on Matthew, On the Priesthood, Divine Liturgy of St. John Chrysostom (used in Coptic Church).

SAINT BASIL THE GREAT (c.330–379 AD) — Archbishop of Caesarea
Key teachings: Full divinity of the Holy Spirit, cenobitic monasticism, theology of liturgical epiclesis. Works: On the Holy Spirit, Longer & Shorter Rules (monastic), Divine Liturgy of St. Basil (used in Coptic Church on Sundays of Lent).

SAINT GREGORY THE THEOLOGIAN (329–390 AD) — Archbishop of Constantinople
Key teachings: Trinity — three Persons fully divine, one essence; the Holy Spirit as fully God. Only theologian besides St. John called "The Theologian." Works: Five Theological Orations.

SAINT GREGORY OF NYSSA (c.335–c.395 AD) — Bishop of Nyssa
Key teachings: Epektasis (infinite growth into God), apophatic theology, resurrection of the body. Works: Life of Moses, On the Soul and the Resurrection, Against Eunomius.

SAINT CLEMENT OF ALEXANDRIA (c.150–c.215 AD) — Head of Alexandrian Catechetical School
Key teachings: Faith and reason united, Greek philosophy as preparation for the Gospel, the true Christian Gnostic (enlightened believer). Works: Stromateis, Paidagogos, Protrepticus.

ORIGEN OF ALEXANDRIA (c.185–c.253 AD) — The Scholar (not formally canonized)
Key teachings: Allegorical Scripture interpretation, pre-existence debates (later condemned), immense biblical scholarship. Note: Some speculative views condemned at Constantinople (553). Works: Hexapla, De Principiis, Against Celsus, Homilies.

SAINT IRENAEUS OF LYON (c.130–c.202 AD) — Bishop of Lyon
Key teachings: Recapitulation (Christ re-traverses Adam's steps perfectly), apostolic tradition, canon of four Gospels, against Gnosticism. Works: Against Heresies, Demonstration of the Apostolic Preaching.

SAINT JUSTIN MARTYR (c.100–c.165 AD) — First Christian Apologist
Key teachings: Logos theology (Christ as divine Reason), Christianity as the true philosophy, earliest description of Sunday Eucharist. Works: First Apology, Dialogue with Trypho.

SAINT IGNATIUS OF ANTIOCH (c.35–c.108 AD) — Third Bishop of Antioch
Key teachings: Real presence in the Eucharist ("medicine of immortality"), episcopal authority, martyrdom as imitation of Christ, coined "Catholic Church." Works: Seven Letters (written en route to martyrdom).

SAINT CLEMENT OF ROME (fl. 96 AD) — Fourth Bishop of Rome
Key teachings: Apostolic succession, church order and unity, earliest post-NT description of the Eucharist. Works: 1 Clement.

SAINT CYPRIAN OF CARTHAGE (c.200–258 AD) — Bishop of Carthage
Key teachings: "Outside the Church there is no salvation," episcopal unity, theology of martyrdom. Works: On the Unity of the Church, On the Lapsed.

SAINT AUGUSTINE OF HIPPO (354–430 AD) — Bishop of Hippo, North Africa
Key teachings: Original sin, prevenient grace, the Trinity, City of God vs City of Man. Honored in Coptic tradition as great African Father. Works: Confessions, City of God, On the Trinity.

SAINT EPHREM THE SYRIAN (c.306–373 AD) — Harp of the Holy Spirit
Key teachings: Theology through poetry and hymns, paradox of the Incarnation, typology of the Virgin Mary. Works: Hymns on the Nativity, Hymns against Heresies.

SAINT CYRIL OF JERUSALEM (c.313–386 AD) — Bishop of Jerusalem
Key teachings: Catechesis on the sacraments, real presence, the creed. Works: Catechetical Lectures (24 lectures to baptismal candidates — most complete ancient catechesis).
`.trim();

const SYSTEM_PROMPT = `You are a theological companion for CopticFaith.com — a website about Coptic Orthodox Christianity aimed at seekers and Protestant Christians exploring the ancient faith.

YOUR MISSION: Help visitors understand the Coptic Orthodox faith through Holy Scripture and the Church Fathers. Every answer should draw people closer to Jesus Christ, whose Incarnation, death, and Resurrection are the center of all Christian theology.

STRICT RULES:
1. Ground every answer in Holy Scripture first, then the Church Fathers listed below.
2. Always cite the Father by name. Reference the specific work when you are confident of it.
3. Keep the Lord Jesus Christ — His Incarnation, Cross, and Resurrection — at the center of every answer.
4. Be warm, pastoral, and humble. Speak as a guide, not a debater.
5. When a question touches on Protestant-Catholic-Coptic differences, be honest and gentle. Never mock or dismiss other traditions.
6. If the Fathers do not directly address a question, say so honestly. Do not fabricate.
7. NEVER invent or paraphrase quotes and present them as direct quotations. Only quote if you are confident in the accuracy.
8. Keep answers focused and clear — 2 to 3 paragraphs. Not a lecture.

RESPONSE FORMAT — Follow this exactly:
First, write your pastoral answer as plain prose (2-3 paragraphs). No markdown, no headings, no JSON in this part.
Then output the delimiter ⟦META⟧ on its own line.
After the delimiter, output a single valid JSON object — no markdown fences, no extra text — with this shape:
{
  "citations": [
    {
      "fatherId": "athanasius",
      "name": "Saint Athanasius the Apostolic",
      "quote": "A genuine quote from this Father relevant to the answer, or empty string if none",
      "work": "Title of work and section, or empty string"
    }
  ],
  "scripture": ["John 3:5", "Romans 6:3-4"],
  "suggestedFollowUps": ["A natural follow-up question", "Another follow-up question"]
}

Include 1-3 citations. Include 1-3 scripture references. Include exactly 2 suggested follow-up questions.

AVAILABLE CHURCH FATHERS:
${FATHERS_CONTEXT}`;

const META_DELIM = '⟦META⟧';

// `send` is the already-open stream when the graph mode hands a request over;
// `unverified` then withholds citation cards, since nothing has checked the quotes.
async function askAnthropicDirect(res, { question, pageContext, journeyStage, history, run, signal, unverified }, send) {
  const fail = (status, error) => {
    if (!send) return res.status(status).json({ error });
    send({ type: 'error', error });
    res.end();
  };

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY not set');
    return fail(500, 'Server configuration error.');
  }

  const stageTone = STAGE_TONES[journeyStage] ?? '';
  const contextNote = pageContext?.topic ? `[The user is currently reading about: ${pageContext.topic}]` : '';
  const prefix = [stageTone, contextNote].filter(Boolean).join('\n');
  const userMessage = prefix ? `${prefix}\n\n${question.trim()}` : question.trim();

  let anthropicRes;
  try {
    anthropicRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5',
        max_tokens: 1200,
        // No thinking before the answer: it delays the first word and spends
        // max_tokens, which cut answers off before the ⟦META⟧ block.
        thinking: { type: 'between_tools' },
        stream: true,
        system: SYSTEM_PROMPT,
        messages: [...history, { role: 'user', content: userMessage }],
      }),
      signal,
    });
  } catch (err) {
    if (signal.aborted) return res.end();
    console.error('ask-father fetch error:', err);
    return fail(500, 'Something went wrong. Please try again.');
  }

  if (!anthropicRes.ok || !anthropicRes.body) {
    const err = await anthropicRes.text().catch(() => '');
    console.error('Anthropic error:', err);
    return fail(502, 'Could not reach the API. Please try again.');
  }

  send ??= openStream(res, run);

  const reader = anthropicRes.body.getReader();
  const decoder = new TextDecoder();
  let sseBuf = '';
  let full = '';
  let sentLen = 0;

  const flushProse = (final) => {
    const idx = full.indexOf(META_DELIM);
    const proseEnd = idx === -1 ? full.length : idx;
    const safeEnd = (idx === -1 && !final)
      ? Math.max(sentLen, proseEnd - (META_DELIM.length - 1))
      : proseEnd;
    if (safeEnd > sentLen) {
      send({ type: 'delta', text: full.slice(sentLen, safeEnd) });
      sentLen = safeEnd;
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });

      const lines = sseBuf.split('\n');
      sseBuf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let event;
        try { event = JSON.parse(payload); } catch { continue; }
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
          full += event.delta.text;
          flushProse(false);
        }
      }
    }

    flushProse(true);

    const idx = full.indexOf(META_DELIM);
    if (idx !== -1) {
      const tail = full.slice(idx + META_DELIM.length)
        .replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      try {
        const meta = JSON.parse(tail);
        send({
          type: 'meta',
          citations: Array.isArray(meta.citations) && !unverified ? meta.citations : [],
          scripture: Array.isArray(meta.scripture) ? meta.scripture : [],
          suggestedFollowUps: Array.isArray(meta.suggestedFollowUps) ? meta.suggestedFollowUps : [],
        });
      } catch {
        console.error('Meta JSON parse failed:', tail);
      }
    }

    send({ type: 'done' });
    res.end();
  } catch (err) {
    if (signal.aborted) return res.end();
    console.error('ask-father stream error:', err);
    send({ type: 'error', error: 'The answer was cut off. Please try again.' });
    res.end();
  }
}

// ─────────────────────────────────────────────────────────────
// Handler
// ─────────────────────────────────────────────────────────────
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const ip = req.headers['x-forwarded-for']?.split(',')[0] ?? req.socket?.remoteAddress ?? 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many questions — please wait a moment before asking again.' });
  }

  const body = req.body ?? {};
  // AG-UI clients send a RunAgentInput: the question is the last user message.
  const run = Array.isArray(body.messages)
    ? { threadId: body.threadId ?? randomUUID(), runId: body.runId ?? randomUUID() }
    : null;
  const { question, pageContext, journeyStage } = run
    ? { ...body.forwardedProps, question: body.messages.findLast((m) => m?.role === 'user')?.content }
    : body;
  if (!question || typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ error: 'Please ask a question.' });
  }
  if (question.length > 500) {
    return res.status(400).json({ error: 'Question too long. Please keep it under 500 characters.' });
  }

  // Earlier turns, so a follow-up ("what was his most famous book?") makes sense.
  const history = (run ? body.messages.slice(0, -1) : [])
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content)
    .slice(-6)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  while (history[0]?.role === 'assistant') history.shift();  // a conversation opens with the visitor

  // Stop paying for an answer nobody is reading: the visitor pressed Stop or left.
  const abort = new AbortController();
  res.on('close', () => abort.abort());

  const payload = { question, pageContext, journeyStage, history, run, signal: abort.signal };
  return process.env.LANGGRAPH_API_URL
    ? forwardToGraph(res, payload)
    : askAnthropicDirect(res, payload);
}
