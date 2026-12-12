import { useState, useRef, useEffect, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { DEFAULT_SUGGESTIONS, pageContextFor, useAskFatherChat } from './askFatherChat';
import Message from './AskFatherMessage';
import './AskAFather.css';

// ── Main Widget ───────────────────────────────────────────────
export default function AskAFather() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [hasUnread, setHasUnread] = useState(false);

  const messagesRef = useRef(null);
  const stickToBottomRef = useRef(true);  // false once the reader scrolls up
  const inputRef = useRef(null);
  const openRef = useRef(open);  // read when an answer finishes, to flag it unread
  const { pathname } = useLocation();

  const pageCtx = useMemo(() => pageContextFor(pathname), [pathname]);
  const chat = useAskFatherChat(pageCtx);
  const { messages, loading } = chat;

  function ask(question) {
    setInput('');
    stickToBottomRef.current = true;
    chat.ask(question).then(finished => {
      if (finished && !openRef.current) setHasUnread(true);
    });
  }
  const suggestions = pageCtx?.suggestions ?? DEFAULT_SUGGESTIONS;

  useEffect(() => {
    // Follow the answer as it streams, unless the reader has scrolled up to read.
    const el = messagesRef.current;
    // Instant, not the list's smooth scroll: mid-animation positions would read as scrolling up.
    if (el && stickToBottomRef.current) el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });
  }, [messages]);

  // Lets pages open the drawer, e.g. the "Ask about …" button on a Father's profile.
  useEffect(() => {
    const openDrawer = () => { setOpen(true); setHasUnread(false); };
    window.addEventListener('ask-father:open', openDrawer);
    return () => window.removeEventListener('ask-father:open', openDrawer);
  }, []);

  useEffect(() => {
    openRef.current = open;
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [open]);

  useEffect(() => {
    const handler = e => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  function handleSubmit(e) {
    e.preventDefault();
    ask(input);
  }

  function handleMessageClick(e) {
    const q = e.target.closest('[data-question]')?.dataset.question;
    if (q) return ask(q);

    const retryId = e.target.closest('[data-retry]')?.dataset.retry;
    if (retryId) chat.retry(retryId);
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
        onClick={() => { setOpen(o => !o); setHasUnread(false); }}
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
        className={`acf-drawer acf-palette ${open ? 'acf-drawer--open' : ''}`}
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
              onClick={chat.stop}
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
          <button className="acf-new-btn" onClick={chat.startNew}>
            + New conversation
          </button>
        )}
      </div>
    </>
  );
}
