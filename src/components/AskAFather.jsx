import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FATHERS } from '../data/fathers';
import './AskAFather.css';

// ── Page context map ──────────────────────────────────────────
const PAGE_CONTEXT = {
  '/baptism':       { topic: 'Holy Baptism', suggestions: ['Why does the Coptic Church baptize infants?', 'What is the significance of triple immersion?', 'What did Cyril of Jerusalem teach about baptism?'] },
  '/eucharist':     { topic: 'The Holy Eucharist', suggestions: ['Is the Eucharist truly the Body and Blood of Christ?', 'What did Ignatius of Antioch say about the Eucharist?', 'How does the Coptic Church understand the Eucharistic sacrifice?'] },
  '/chrismation':   { topic: 'Chrismation (Myron)', suggestions: ['What is the biblical basis for Chrismation?', 'How does the Holy Spirit work through Chrismation?'] },
  '/confession':    { topic: 'Repentance and Confession', suggestions: ['Did the early Church practice sacramental confession?', 'What did Cyprian teach about restoring the lapsed?'] },
  '/unction':       { topic: 'Unction of the Sick', suggestions: ['What is the biblical basis for anointing the sick?', 'How did the Fathers understand healing prayer?'] },
  '/matrimony':     { topic: 'Holy Matrimony', suggestions: ['How does the Coptic Church view marriage as a sacrament?', 'What did the Fathers teach about Christian marriage?'] },
  '/holy-orders':   { topic: 'Holy Orders', suggestions: ['What is apostolic succession and why does it matter?', 'How did Ignatius describe the role of the bishop?'] },
  '/salvation':     { topic: 'Salvation and Theosis', suggestions: ['What is theosis and is it biblical?', 'How did Athanasius understand salvation?', 'How does the Coptic view of salvation differ from Protestant views?'] },
  '/church-history':{ topic: 'Coptic Church History', suggestions: ['Why did the Coptic Church separate from Rome and Constantinople?', 'What happened at the Council of Chalcedon in 451?'] },
  '/fathers':       { topic: 'The Church Fathers', suggestions: ['Who is the most important Coptic Church Father?', 'How do the Fathers read Scripture differently from modern Christians?', 'What did Athanasius teach about the Trinity?'] },
  '/sacraments':    { topic: 'The Seven Holy Mysteries', suggestions: ['Why are the sacraments called "Mysteries" in the Coptic Church?', 'What is the biblical basis for seven sacraments?'] },
  '/glossary':      { topic: 'Coptic Theology', suggestions: ['What does "Theotokos" mean and why does it matter?', 'What is the difference between Miaphysitism and Monophysitism?'] },
  '/faq':           { topic: 'Coptic Faith Questions', suggestions: ['Is Coptic Christianity the same as Orthodox Christianity?', 'What makes the Coptic Church unique among Christian traditions?'] },
};

const DEFAULT_SUGGESTIONS = ['What is Coptic Christianity?', 'How is this different from the church I grew up in?', 'Why do Coptic Christians venerate saints?', 'What do the Church Fathers have to do with the Bible?'];

// The saints calendar files some Fathers under a second id.
const FATHER_ALIASES = {
  'basil-great': 'basil',
  'john-chrysostom': 'chrysostom',
  'gregory-theologian': 'gregory-nazianzus',
  'ignatius-antioch': 'ignatius',
  'justin-martyr': 'justin',
};

function getFatherByID(id) {
  const canonical = FATHER_ALIASES[id] ?? id;
  return FATHERS.find(f => f.id === canonical);
}

const shortName = father => father.name.replace(/^(Saint|The Scholar)\s/, '');

// Context for a /fathers/:id profile; father_id focuses the graph's retrieval on him.
function fatherContext(id) {
  const father = getFatherByID(id);
  if (!father) return null;
  const name = shortName(father);
  return {
    topic: father.name,
    father_id: father.id,
    suggestions: [
      `What did ${name} teach, and why does it matter today?`,
      `How did ${name} shape the Coptic Orthodox faith?`,
      `What can a modern Christian learn from ${name}'s life?`,
    ],
  };
}

// Names to link in answer prose. Only unambiguous forms: "Cyril" or "Gregory"
// alone could be either of two Fathers, so those need their qualifier.
const NAME_FORMS = {
  athanasius: ['Athanasius'],
  augustine: ['Augustine'],
  basil: ['Basil'],
  'clement-alexandria': ['Clement of Alexandria'],
  'clement-rome': ['Clement of Rome'],
  cyprian: ['Cyprian'],
  'cyril-alexandria': ['Cyril of Alexandria'],
  'cyril-jerusalem': ['Cyril of Jerusalem'],
  ephrem: ['Ephrem'],
  'gregory-nazianzus': ['Gregory of Nazianzus', 'Gregory Nazianzus', 'Gregory the Theologian'],
  'gregory-nyssa': ['Gregory of Nyssa'],
  ignatius: ['Ignatius'],
  irenaeus: ['Irenaeus'],
  chrysostom: ['John Chrysostom', 'Chrysostom'],
  justin: ['Justin Martyr', 'Justin'],
  origen: ['Origen'],
};
const NAME_TO_ID = Object.fromEntries(
  Object.entries(NAME_FORMS).flatMap(([id, forms]) => forms.map(f => [f, id]))
);
const NAME_RE = new RegExp(
  `\\b((?:Saint|St\\.?)\\s+)?(${Object.keys(NAME_TO_ID).sort((a, b) => b.length - a.length).join('|')})\\b`,
  'g'
);

/** Split prose into text and profile links — first mention of each Father only. */
function linkFathers(text, linked, skipId) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(NAME_RE)) {
    const id = NAME_TO_ID[m[2]];
    if (linked.has(id) || id === skipId) continue;
    linked.add(id);
    out.push(text.slice(last, m.index));
    out.push(<Link key={m.index} to={`/fathers/${id}`} className="acf-msg__father-link">{m[0]}</Link>);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

const STORAGE_KEY = 'ask-father-messages';

function loadMessages() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    // Drop anything left mid-flight by a navigation; an answer caught mid-stream was cut off.
    return saved.filter(m => !m.loading).map(m => ({
      ...m, streaming: false, step: null, interrupted: m.interrupted || !!m.streaming,
    }));
  } catch {
    return [];
  }
}

// ── Citation Card ─────────────────────────────────────────────
function CitationCard({ citation }) {
  const father = getFatherByID(citation.fatherId);
  return (
    <div className="acf-citation">
      <div className="acf-citation__avatar-wrap">
        {father?.image ? (
          <img
            src={father.image}
            alt={citation.name}
            className="acf-citation__avatar"
            onError={e => { e.currentTarget.style.display = 'none'; e.currentTarget.nextSibling.style.display = 'flex'; }}
          />
        ) : null}
        <span className="acf-citation__avatar-fallback" style={{ display: father?.image ? 'none' : 'flex' }}>
          {citation.name.replace(/^(Saint|The Scholar)\s/, '').charAt(0)}
        </span>
      </div>
      <div className="acf-citation__body">
        <span className="acf-citation__name">{citation.name}</span>
        {citation.work && <span className="acf-citation__work">{citation.work}</span>}
        {citation.quote && <p className="acf-citation__quote">"{citation.quote}"</p>}
        {father && (
          <Link to={`/fathers/${father.id}`} className="acf-citation__link">
            Read full profile →
          </Link>
        )}
      </div>
    </div>
  );
}

// ── Run step ──────────────────────────────────────────────────
// The step the agent is on right now, as named by its AG-UI STEP_STARTED event.
function RunStep({ name }) {
  return (
    <div className="acf-step" role="status">
      <img src="/logo-128.png" alt="" className="acf-loading__logo" aria-hidden="true" />
      <span className="acf-loading__text">{name}</span>
    </div>
  );
}

// ── Message ───────────────────────────────────────────────────
function Message({ msg, focusFatherId }) {
  if (msg.role === 'user') {
    return (
      <div className="acf-msg acf-msg--user">
        <p className="acf-msg__text">{msg.text}</p>
      </div>
    );
  }

  if (msg.loading) {
    return (
      <div className="acf-msg acf-msg--father acf-msg--loading">
        <RunStep name={msg.step ?? 'Asking the Fathers…'} />
      </div>
    );
  }

  // Asks the same question again, in place of this message
  const retry = msg.question && (
    <button className="acf-msg__retry" data-retry={msg.id}>Try again</button>
  );

  if (msg.error) {
    return (
      <div className="acf-msg acf-msg--error">
        <p>{msg.error}</p>
        {retry}
      </div>
    );
  }

  const { answer = '', citations = [], scripture = [], suggestedFollowUps = [], streaming, step } = msg;
  const paragraphs = answer.split('\n\n');
  const linked = new Set();

  return (
    <div className="acf-msg acf-msg--father">
      <div className="acf-msg__answer">
        {paragraphs.map((para, i) => (
          <p key={i}>
            {linkFathers(para, linked, focusFatherId)}
            {streaming && i === paragraphs.length - 1 && (
              <span className="acf-cursor" aria-hidden="true" />
            )}
          </p>
        ))}
      </div>

      {/* Steps that run after the prose: gathering and verifying citations */}
      {step && !streaming && <RunStep name={step} />}

      {msg.interrupted && (
        <p className="acf-msg__cutoff">This answer was cut off before it finished. {retry}</p>
      )}

      {citations.length > 0 && (
        <div className="acf-msg__citations">
          <p className="acf-msg__citations-label">
            <span aria-hidden="true">✦</span> The Fathers Speak
          </p>
          {citations.map((c, i) => <CitationCard key={i} citation={c} />)}
        </div>
      )}

      {scripture.length > 0 && (
        <div className="acf-msg__scripture">
          <span className="acf-msg__scripture-label">Scripture</span>
          {scripture.map((s, i) => (
            <span key={i} className="acf-msg__scripture-ref">{s}</span>
          ))}
        </div>
      )}

      {suggestedFollowUps.length > 0 && (
        <div className="acf-msg__followups">
          {suggestedFollowUps.map((q, i) => (
            <button key={i} className="acf-msg__followup" data-question={q}>
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main Widget ───────────────────────────────────────────────
export default function AskAFather() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(loadMessages);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);

  const messagesRef = useRef(null);
  const stickToBottomRef = useRef(true);  // false once the reader scrolls up
  const inputRef = useRef(null);
  const threadIdRef = useRef(null);  // AG-UI thread: one per conversation
  const abortRef = useRef(null);     // stops the answer in flight
  const location = useLocation();

  const fatherId = location.pathname.match(/^\/fathers\/([^/]+)$/)?.[1];
  const pageCtx = useMemo(
    () => (fatherId ? fatherContext(fatherId) : PAGE_CONTEXT[location.pathname] ?? null),
    [fatherId, location.pathname]
  );
  const suggestions = pageCtx?.suggestions ?? DEFAULT_SUGGESTIONS;

  useEffect(() => {
    // Follow the answer as it streams, unless the reader has scrolled up to read.
    const el = messagesRef.current;
    // Instant, not the list's smooth scroll: mid-animation positions would read as scrolling up.
    if (el && stickToBottomRef.current) el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages)); } catch { /* storage unavailable */ }
  }, [messages]);

  // Lets pages open the drawer, e.g. the "Ask about …" button on a Father's profile.
  useEffect(() => {
    const openDrawer = () => setOpen(true);
    window.addEventListener('ask-father:open', openDrawer);
    return () => window.removeEventListener('ask-father:open', openDrawer);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 150);
      setHasUnread(false);
    }
  }, [open]);

  useEffect(() => {
    const handler = e => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // `history` is the conversation the question follows: all of it, or, for a
  // retry, all but the failed exchange.
  const ask = useCallback(async (question, history = messages) => {
    if (!question.trim() || loading) return;

    const userMsg = { role: 'user', text: question.trim(), id: Date.now() };
    const loadingMsg = { role: 'father', loading: true, id: Date.now() + 1, question: userMsg.text };

    setMessages([...history, userMsg, loadingMsg]);
    setInput('');
    setLoading(true);
    stickToBottomRef.current = true;

    const abort = new AbortController();
    abortRef.current = abort;
    let answer = '';
    let finished = false;  // the run ended on its own terms: RUN_FINISHED or RUN_ERROR

    // Merge a partial update into the in-flight father message
    const update = patch => setMessages(prev => prev.map(m =>
      m.id === loadingMsg.id ? { ...m, ...patch } : m
    ));

    try {
      // The iOS app is served from capacitor://localhost, so it needs an absolute API URL
      const res = await fetch(`${import.meta.env.VITE_API_BASE ?? ''}/api/ask-father`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: abort.signal,
        // AG-UI RunAgentInput: the conversation so far, ending with this question.
        body: JSON.stringify({
          threadId: (threadIdRef.current ??= `thread-${userMsg.id}`),
          runId: `run-${userMsg.id}`,
          messages: [...history, userMsg].flatMap(m => {
            if (m.role === 'user') return [{ id: String(m.id), role: 'user', content: m.text }];
            return m.answer && !m.error ? [{ id: String(m.id), role: 'assistant', content: m.answer }] : [];
          }),
          tools: [],
          context: [],
          state: {},
          forwardedProps: { pageContext: pageCtx },
        }),
      });

      // Validation / rate-limit / upstream errors arrive as plain JSON
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        update({ loading: false, error: data.error ?? 'Something went wrong.' });
        return;
      }

      // Consume the AG-UI event stream (Server-Sent Events)
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        const events = buf.split('\n\n');
        buf = events.pop() ?? '';
        for (const evt of events) {
          const dataLine = evt.split('\n').find(l => l.startsWith('data:'));
          if (!dataLine) continue;
          let payload;
          try { payload = JSON.parse(dataLine.slice(5).trim()); } catch { continue; }

          if (payload.type === 'STEP_STARTED') {
            update({ step: payload.stepName });
          } else if (payload.type === 'STEP_FINISHED') {
            update({ step: null });
          } else if (payload.type === 'TEXT_MESSAGE_CONTENT') {
            answer += payload.delta;
            update({ loading: false, streaming: true, answer });
          } else if (payload.type === 'TEXT_MESSAGE_END') {
            update({ streaming: false });
          } else if (payload.type === 'CUSTOM' && payload.name === 'references') {
            update(payload.value);
          } else if (payload.type === 'RUN_FINISHED') {
            finished = true;
          } else if (payload.type === 'RUN_ERROR') {
            finished = true;
            update({ loading: false, streaming: false, error: payload.message });
          }
        }
      }

      update({ loading: false, streaming: false, step: null, interrupted: !finished });
      if (!open) setHasUnread(true);
    } catch {
      if (!abort.signal.aborted) {
        update({ loading: false, streaming: false, step: null, error: 'Could not connect. Please check your connection and try again.' });
      } else if (answer) {
        update({ loading: false, streaming: false, step: null });  // stopped: keep what was written
      } else {
        setMessages(prev => prev.filter(m => m.id !== loadingMsg.id));
      }
    } finally {
      setLoading(false);
    }
  }, [loading, messages, pageCtx, open]);

  function handleSubmit(e) {
    e.preventDefault();
    ask(input);
  }

  function handleMessageClick(e) {
    const q = e.target.closest('[data-question]')?.dataset.question;
    if (q) return ask(q);

    const retryId = e.target.closest('[data-retry]')?.dataset.retry;
    const i = messages.findIndex(m => String(m.id) === retryId);
    // Ask again without the failed answer and the question above it
    if (i > 0) ask(messages[i].question, messages.filter((_, j) => j !== i && j !== i - 1));
  }

  function handleScroll(e) {
    const el = e.currentTarget;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  }

  const isEmpty = messages.length === 0;

  return (
    <>
      <button
        className={`acf-trigger ${open ? 'acf-trigger--open' : ''} ${hasUnread ? 'acf-trigger--unread' : ''}`}
        onClick={() => setOpen(o => !o)}
        aria-label={open ? 'Close Ask a Church Father' : 'Ask a Church Father'}
        aria-expanded={open}
      >
        <svg className="acf-trigger__icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
            fill="currentColor"
          />
        </svg>
        {hasUnread && <span className="acf-trigger__unread-dot" aria-hidden="true" />}
      </button>

      {open && (
        <div className="acf-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />
      )}

      <div
        className={`acf-drawer ${open ? 'acf-drawer--open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Ask a Church Father"
      >
        {/* Header */}
        <div className="acf-header">
          <div className="acf-header__left">
            <img src="/logo-128.png" alt="" className="acf-header__cross" aria-hidden="true" />
            <div>
              <h2 className="acf-header__title">Ask a Church Father</h2>
              <p className="acf-header__subtitle">Grounded in Scripture &amp; the Fathers</p>
            </div>
          </div>
          <button className="acf-header__close" onClick={() => setOpen(false)} aria-label="Close">×</button>
        </div>

        {/* Context pill */}
        {pageCtx?.topic && (
          <div className="acf-context-pill">
            <span aria-hidden="true">📖</span> You're reading about <strong>{pageCtx.topic}</strong>
          </div>
        )}

        {/* Messages */}
        <div className="acf-messages" ref={messagesRef} onClick={handleMessageClick} onScroll={handleScroll}>
          {isEmpty ? (
            <div className="acf-welcome">
              <p className="acf-welcome__ornament" aria-hidden="true">✦</p>
              <p className="acf-welcome__text">
                Ask any question about the Coptic Orthodox faith. Your answer will be grounded in Holy Scripture and the writings of the Church Fathers.
              </p>
              <div className="acf-suggestions">
                {suggestions.map((s, i) => (
                  <button key={i} className="acf-suggestion" onClick={() => ask(s)}>
                    {s}
                  </button>
                ))}
              </div>
              <p className="acf-welcome__disclaimer">
                Answers are AI-generated from patristic sources. Always consult your priest for pastoral guidance.
              </p>
            </div>
          ) : (
            messages.map(msg => <Message key={msg.id} msg={msg} focusFatherId={pageCtx?.father_id} />)
          )}
        </div>

        {/* Input */}
        <form className="acf-form" onSubmit={handleSubmit}>
          <textarea
            ref={inputRef}
            className="acf-input"
            placeholder="Ask about the faith, the Fathers, the sacraments…"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); }
            }}
            rows={2}
            maxLength={500}
            disabled={loading}
            aria-label="Your question"
          />
          {loading ? (
            <button
              className="acf-submit"
              type="button"
              onClick={() => abortRef.current?.abort()}
              aria-label="Stop answering"
            >
              <span className="acf-submit__stop" aria-hidden="true" />
            </button>
          ) : (
            <button
              className="acf-submit"
              type="submit"
              disabled={!input.trim()}
              aria-label="Send question"
            >
              <span aria-hidden="true">↑</span>
            </button>
          )}
        </form>

        {!isEmpty && (
          <button className="acf-new-btn" onClick={() => { setMessages([]); threadIdRef.current = null; }}>
            + New conversation
          </button>
        )}
      </div>
    </>
  );
}
