import { useState, useRef, useEffect, useCallback } from 'react';
import { FATHERS } from '../data/fathers';
import { prefetchPassages } from '../data/bible';
import i18n from '../i18n/index';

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

export const DEFAULT_SUGGESTIONS = ['What is Coptic Christianity?', 'How is this different from the church I grew up in?', 'Why do Coptic Christians venerate saints?', 'What do the Church Fathers have to do with the Bible?'];

// The saints calendar files some Fathers under a second id.
const FATHER_ALIASES = {
  'basil-great': 'basil',
  'john-chrysostom': 'chrysostom',
  'gregory-theologian': 'gregory-nazianzus',
  'ignatius-antioch': 'ignatius',
  'justin-martyr': 'justin',
};

export function getFatherByID(id) {
  const canonical = FATHER_ALIASES[id] ?? id;
  return FATHERS.find(f => f.id === canonical);
}

export const shortName = father => father.name.replace(/^(Saint|The Scholar)\s/, '');

// Context for a /fathers/:id profile; father_id focuses the graph's retrieval on him.
export function fatherContext(id) {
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

const STORE_KEY = 'ask-father-conversations';
const MAX_CONVERSATIONS = 30;
const NO_MESSAGES = [];

function loadStore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
    const conversations = (saved?.conversations ?? [])
      .map(c => ({
        ...c,
        // Drop anything left mid-flight by a reload; an answer caught mid-stream was cut off.
        messages: c.messages.filter(m => !m.loading).map(m => ({
          ...m, streaming: false, step: null, interrupted: m.interrupted || !!m.streaming,
        })),
      }))
      .filter(c => c.messages.length > 0);
    const activeId = conversations.some(c => c.id === saved?.activeId) ? saved.activeId : null;
    return { conversations, activeId };
  } catch {
    return { conversations: [], activeId: null };
  }
}

/** The page a reader is on, as context for their question. */
export function pageContextFor(pathname) {
  const fatherId = pathname.match(/^\/fathers\/([^/]+)$/)?.[1];
  return fatherId ? fatherContext(fatherId) : PAGE_CONTEXT[pathname] ?? null;
}

// ── Conversations ─────────────────────────────────────────────
/**
 * The reader's conversations, kept in localStorage, and the means to ask a
 * question in the active one. Shared by the drawer and the home page.
 */
export function useAskFatherChat(pageCtx) {
  const [store, setStore] = useState(loadStore);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef(null);  // stops the answer in flight

  const active = store.conversations.find(c => c.id === store.activeId);
  const messages = active?.messages ?? NO_MESSAGES;

  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* storage unavailable */ }
  }, [store]);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  // `history` is the conversation the question follows: all of it, or, for a
  // retry, all but the failed exchange. `fresh` starts a new conversation.
  // Resolves true if the answer finished.
  const ask = useCallback(async (question, { history = messages, fresh = false } = {}) => {
    if (!question.trim() || loading) return false;
    const activeId = fresh ? null : store.activeId;

    const userMsg = { role: 'user', text: question.trim(), id: Date.now() };
    const loadingMsg = { role: 'father', loading: true, id: Date.now() + 1, question: userMsg.text };
    // The conversation id doubles as the AG-UI thread id
    const convId = activeId ?? `thread-${userMsg.id}`;

    const setMessages = fn => setStore(s => ({
      ...s,
      conversations: s.conversations.map(c =>
        c.id === convId ? { ...c, messages: fn(c.messages), updatedAt: Date.now() } : c
      ),
    }));

    if (activeId) {
      setMessages(() => [...history, userMsg, loadingMsg]);
    } else {
      setStore(s => ({
        activeId: convId,
        conversations: [
          { id: convId, title: userMsg.text, messages: [userMsg, loadingMsg], updatedAt: Date.now() },
          ...s.conversations,
        ].slice(0, MAX_CONVERSATIONS),
      }));
    }
    setLoading(true);

    const abort = new AbortController();
    abortRef.current = abort;
    let answer = '';
    let steps = [];  // every step the run has started, in order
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
          threadId: convId,
          runId: `run-${userMsg.id}`,
          messages: [...(activeId ? history : []), userMsg].flatMap(m => {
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
        return false;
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
            steps = [...steps, payload.stepName];
            update({ step: payload.stepName, steps });
          } else if (payload.type === 'STEP_FINISHED') {
            update({ step: null });
          } else if (payload.type === 'TEXT_MESSAGE_CONTENT') {
            answer += payload.delta;
            update({ loading: false, streaming: true, answer });
          } else if (payload.type === 'TEXT_MESSAGE_END') {
            update({ streaming: false });
          } else if (payload.type === 'CUSTOM' && payload.name === 'references') {
            update(payload.value);
            // Its Scripture opens at a tap: have the passages ready by then
            prefetchPassages(payload.value.scripture, i18n.language);
          } else if (payload.type === 'RUN_FINISHED') {
            finished = true;
          } else if (payload.type === 'RUN_ERROR') {
            finished = true;
            update({ loading: false, streaming: false, error: payload.message });
          }
        }
      }

      update({ loading: false, streaming: false, step: null, interrupted: !finished });
      return finished;
    } catch {
      if (!abort.signal.aborted) {
        update({ loading: false, streaming: false, step: null, error: 'Could not connect. Please check your connection and try again.' });
      } else if (answer) {
        update({ loading: false, streaming: false, step: null });  // stopped: keep what was written
      } else {
        setMessages(prev => prev.filter(m => m.id !== loadingMsg.id));
      }
      return false;
    } finally {
      setLoading(false);
    }
  }, [loading, messages, pageCtx, store.activeId]);

  // Asks the same question again, in place of the failed answer and the question above it
  const retry = useCallback((messageId) => {
    const i = messages.findIndex(m => String(m.id) === String(messageId));
    if (i > 0) return ask(messages[i].question, { history: messages.filter((_, j) => j !== i && j !== i - 1) });
    return Promise.resolve(false);
  }, [ask, messages]);

  const select = useCallback((id) => {
    stop();
    setStore(s => ({ ...s, activeId: id }));
  }, [stop]);

  const remove = useCallback((id) => {
    setStore(s => {
      if (s.activeId === id) stop();
      return {
        conversations: s.conversations.filter(c => c.id !== id),
        activeId: s.activeId === id ? null : s.activeId,
      };
    });
  }, [stop]);

  return {
    messages, loading, ask, retry, stop,
    conversations: store.conversations,
    activeId: store.activeId,
    select,
    startNew: () => select(null),
    remove,
  };
}
