import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import PageShell from '../components/PageShell';
import Message, { CitationCard } from '../components/AskFatherMessage';
import {
  DEFAULT_SUGGESTIONS, fatherContext, getFatherByID, shortName, useAskFatherChat,
} from '../components/askFatherChat';
import { FATHERS } from '../data/fathers';
import { relatedPages } from '../data/relatedPages';
import { ESSAY_PATH, SECTIONS } from '../data/sectionMeta';
import './AskPage.css';

// ── Sources for one answer ────────────────────────────────────
function Sources({ answer }) {
  const [related, setRelated] = useState([]);
  const question = answer?.question;

  useEffect(() => {
    if (!question) return;
    let live = true;
    relatedPages(question).then(pages => { if (live) setRelated(pages); });
    return () => { live = false; };
  }, [question]);

  if (!answer) {
    return <p className="ask-sources__empty">The Fathers and Scripture behind each answer appear here.</p>;
  }

  const { citations = [], scripture = [] } = answer;

  return (
    <>
      {citations.length > 0 && (
        <section className="ask-sources__group">
          <h3 className="ask-sources__label">The Fathers speak</h3>
          {citations.map((c, i) => <CitationCard key={i} citation={c} />)}
        </section>
      )}

      {scripture.length > 0 && (
        <section className="ask-sources__group">
          <h3 className="ask-sources__label">Scripture</h3>
          <div className="ask-sources__refs">
            {scripture.map((s, i) => <span key={i} className="acf-msg__scripture-ref">{s}</span>)}
          </div>
        </section>
      )}

      {related.length > 0 && (
        <section className="ask-sources__group">
          <h3 className="ask-sources__label">Keep reading</h3>
          {related.map(page => (
            <Link key={page.path} to={page.path} className="ask-sources__page">{page.title}</Link>
          ))}
        </section>
      )}

      {citations.length === 0 && scripture.length === 0 && related.length === 0 && !answer.streaming && (
        <p className="ask-sources__empty">No sources were attached to this answer.</p>
      )}
    </>
  );
}

// ── Page ──────────────────────────────────────────────────────
function SidebarIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
    </svg>
  );
}

const RAIL_KEY = 'ask-rail';
// False when prerendering in Node, so the page first shows with the list closed
const isWide = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches;

export default function AskPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [fatherId, setFatherId] = useState(() => getFatherByID(params.get('father'))?.id ?? '');
  const [input, setInput] = useState('');
  // Open on a wide screen unless the reader collapsed it; a phone starts with it closed
  const [railOpen, setRailOpen] = useState(() => isWide() && localStorage.getItem(RAIL_KEY) !== 'closed');

  const threadRef = useRef(null);
  const stickToBottomRef = useRef(true);  // false once the reader scrolls up
  const inputRef = useRef(null);
  const arrivedRef = useRef(false);

  const pageCtx = useMemo(() => (fatherId ? fatherContext(fatherId) : null), [fatherId]);
  const chat = useAskFatherChat(pageCtx);
  const { messages, loading, conversations, activeId } = chat;

  const father = getFatherByID(fatherId);
  const suggestions = pageCtx?.suggestions ?? DEFAULT_SUGGESTIONS;
  const latestAnswer = messages.findLast(m => m.role === 'father' && (m.answer || m.streaming));
  const recent = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);

  function ask(question, options) {
    setInput('');
    stickToBottomRef.current = true;
    chat.ask(question, options);
  }

  // The essay used to live at this address: send its old section links (/#eucharist) on to it
  useEffect(() => {
    if (SECTIONS.some(s => `#${s.id}` === hash)) navigate(`${ESSAY_PATH}${hash}`, { replace: true });
  }, [hash, navigate]);

  // A question handed over in the URL (?q=…, from the Explore page) starts a new conversation
  useEffect(() => {
    const q = params.get('q');
    if (!q || arrivedRef.current) return;
    arrivedRef.current = true;
    setParams({}, { replace: true });
    ask(q, { fresh: true });
    // Runs once, on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Follow the answer as it streams, unless the reader has scrolled up to read.
    const el = threadRef.current;
    if (el && stickToBottomRef.current) el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });
  }, [messages]);

  function handleThreadClick(e) {
    const q = e.target.closest('[data-question]')?.dataset.question;
    if (q) return ask(q);
    const retryId = e.target.closest('[data-retry]')?.dataset.retry;
    if (retryId) chat.retry(retryId);
  }

  function handleScroll(e) {
    const el = e.currentTarget;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  }

  function toggleRail() {
    localStorage.setItem(RAIL_KEY, railOpen ? 'closed' : 'open');
    setRailOpen(!railOpen);
  }

  function open(id) {
    chat.select(id);
    if (!isWide()) setRailOpen(false);  // on a phone the list covers the thread
    stickToBottomRef.current = true;
    inputRef.current?.focus();
  }

  return (
    <PageShell flush footer={false} drawer={false}>
      <div className={`ask-page acf-palette${railOpen ? ' ask-page--rail' : ''}`}>
        <aside className={`ask-rail${railOpen ? ' ask-rail--open' : ''}`} aria-label="Conversations">
          <div className="ask-rail__top">
            <button
              className="ask-rail__icon-btn"
              onClick={toggleRail}
              aria-expanded={railOpen}
              aria-label={railOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              title={railOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            >
              <SidebarIcon />
            </button>
            {railOpen ? (
              <button className="ask-rail__new" onClick={() => open(null)}>New conversation</button>
            ) : (
              <button
                className="ask-rail__icon-btn"
                onClick={() => open(null)}
                aria-label="New conversation"
                title="New conversation"
              >
                <span aria-hidden="true">+</span>
              </button>
            )}
          </div>
          {railOpen && (<>

          <label className="ask-rail__label" htmlFor="ask-father-select">Ask one Father</label>
          <select
            id="ask-father-select"
            className="ask-rail__select"
            value={fatherId}
            onChange={e => setFatherId(e.target.value)}
          >
            <option value="">All the Fathers</option>
            {FATHERS.map(f => <option key={f.id} value={f.id}>{shortName(f)}</option>)}
          </select>

          <h2 className="ask-rail__label">Your conversations</h2>
          {recent.length === 0 ? (
            <p className="ask-rail__empty">Conversations you start are kept here, on this device.</p>
          ) : (
            <ul className="ask-rail__list">
              {recent.map(c => (
                <li key={c.id} className={`ask-rail__item${c.id === activeId ? ' ask-rail__item--active' : ''}`}>
                  <button
                    className="ask-rail__open"
                    onClick={() => open(c.id)}
                    aria-current={c.id === activeId ? 'true' : undefined}
                  >
                    {c.title}
                  </button>
                  <button
                    className="ask-rail__delete"
                    onClick={() => chat.remove(c.id)}
                    aria-label={`Delete conversation: ${c.title}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          </>)}
        </aside>

        <section className="ask-main" aria-label="Conversation">
          <button
            className="ask-main__rail-toggle"
            onClick={toggleRail}
            aria-expanded={railOpen}
          >
            {railOpen ? 'Hide conversations' : 'Conversations'}
          </button>

          <div className="ask-thread" ref={threadRef} onClick={handleThreadClick} onScroll={handleScroll}>
            <div className="ask-thread__inner">
              {messages.length === 0 ? (
                <div className="ask-welcome">
                  <h1 className="ask-welcome__title">
                    {father ? `Ask ${shortName(father)}` : 'Ask the Fathers of the Church'}
                  </h1>
                  <p className="ask-welcome__text">
                    Bring any question about the Coptic Orthodox faith. Your answer will be grounded in
                    Holy Scripture and the writings of the Church Fathers.
                  </p>
                  <div className="ask-welcome__suggestions">
                    {suggestions.map(s => (
                      <button key={s} className="acf-suggestion" data-question={s}>{s}</button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map(msg => <Message key={msg.id} msg={msg} focusFatherId={pageCtx?.father_id} />)
              )}
            </div>
          </div>

          <div className="ask-composer">
            {father && (
              <p className="ask-composer__focus">
                Answers will draw on <strong>{father.name}</strong>.{' '}
                <button className="ask-composer__clear" onClick={() => setFatherId('')}>Ask all the Fathers</button>
              </p>
            )}
            <form className="ask-composer__form" onSubmit={e => { e.preventDefault(); ask(input); }}>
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
                <button className="acf-submit" type="button" onClick={chat.stop} aria-label="Stop answering">
                  <span className="acf-submit__stop" aria-hidden="true" />
                </button>
              ) : (
                <button className="acf-submit" type="submit" disabled={!input.trim()} aria-label="Send question">
                  <span aria-hidden="true">↑</span>
                </button>
              )}
            </form>
            <p className="ask-composer__disclaimer">
              Answers are AI-generated from patristic sources. Always consult your priest for pastoral guidance.
            </p>
          </div>
        </section>

        <aside className="ask-sources" aria-label="Sources">
          <h2 className="ask-sources__title">Sources for this answer</h2>
          <Sources key={latestAnswer?.id} answer={latestAnswer} />
        </aside>
      </div>
    </PageShell>
  );
}
