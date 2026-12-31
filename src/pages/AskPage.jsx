import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import PageShell from '../components/PageShell';
import Message, { CitationCard, PassageCard, ScriptureRefs } from '../components/AskFatherMessage';
import { usePassage } from '../components/usePassage';
import FatherPicker, { FatherAvatar } from '../components/FatherPicker';
import {
  DEFAULT_SUGGESTIONS, fatherContext, getFatherByID, shortName, useAskFatherChat,
} from '../components/askFatherChat';
import { getReadingsForDay, questionForDay, refToLabel } from '../data/lectionary';
import { relatedPages } from '../data/relatedPages';
import { COPTIC_MONTHS, getNextFeast, getSaintsForDay, gregorianToCoptic } from '../data/saints';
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

  const { citations = [], scripture = [], sources: passages = [], unverified } = answer;

  return (
    <>
      {unverified && !answer.streaming && (
        <p className="ask-sources__empty">
          The verified citation check was unavailable. Quotation cards are hidden because these quotes were not matched to the Fathers’ corpus.
        </p>
      )}

      {passages.length > 0 && (
        <section className="ask-sources__group">
          <h3 className="ask-sources__label">Passages the answer draws on</h3>
          {passages.map((p, i) => <PassageCard key={p.n} passage={p} number={i + 1} id={`${answer.id}-${p.n}`} />)}
        </section>
      )}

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
            <ScriptureRefs refs={scripture} />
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

      {passages.length === 0 && citations.length === 0 && scripture.length === 0 && related.length === 0 && !answer.streaming && !unverified && (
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
const MAX_QUESTION = 500;

/** Today in the Church: a line of context, a question to ask about it, its Gospel and its saints. */
function today() {
  const date = new Date();
  const coptic = gregorianToCoptic(date);
  const readings = getReadingsForDay(date, coptic.month, coptic.day);
  const saints = getSaintsForDay(coptic.month, coptic.day);
  const next = getNextFeast(coptic.month, coptic.day);
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  return {
    when: [weekday, `${coptic.day} ${coptic.monthName}`, readings.fast].filter(Boolean).join(' · '),
    question: questionForDay(readings),
    gospel: readings.gospel,
    saints: saints.length > 0
      ? `Commemorated today · ${saints.map(s => s.name).join(' · ')}`
      : `Next feast · ${next.name}, ${next.copticDay} ${COPTIC_MONTHS[next.copticMonth - 1]?.name}`,
  };
}

// Verses of today's Gospel on the welcome before "Read all"
const GOSPEL_OPENING = 3;

/** Today's Gospel: its opening verses on the welcome, the rest a tap away, and a question to ask about it. */
function TodaysGospel({ gospelRef }) {
  const passage = usePassage(gospelRef);
  const [whole, setWhole] = useState(false);
  const label = refToLabel(gospelRef);
  const heading = <Link to="/daily-readings" className="ask-day__link">Today's Gospel · {label}</Link>;
  if (passage && !passage.text) return <div className="ask-day__links">{heading}</div>;

  const verses = passage?.verses ?? [];
  const more = verses.length > GOSPEL_OPENING;
  return (
    <figure className="ask-gospel">
      <figcaption className="ask-gospel__head">{heading}</figcaption>
      <blockquote className="ask-gospel__text" lang={passage?.lang} dir={passage?.dir} aria-busy={!passage}>
        {!passage ? <span className="ask-gospel__opening">Opening today's Gospel…</span> : (<>
          {(whole ? verses : verses.slice(0, GOSPEL_OPENING)).map(v => (
            <span key={`${v.chapter}:${v.verse}`}><sup className="ask-gospel__num">{v.verse}</sup>{v.text} </span>
          ))}
          {more && !whole && '…'}
        </>)}
      </blockquote>
      {passage && (
        <div className="ask-gospel__foot">
          {more && (
            <button className="ask-gospel__more" onClick={() => setWhole(!whole)} aria-expanded={whole}>
              {whole ? 'Show less' : `Read all ${verses.length} verses`}
            </button>
          )}
          <button className="ask-gospel__ask" data-question={`How do the Fathers read today's Gospel, ${label}?`}>
            Ask the Fathers about this passage
          </button>
          <span className="ask-gospel__translation">{passage.translation}</span>
        </div>
      )}
    </figure>
  );
}

// Two passages from the Salvation page, and an answer drawn only from them
const SAMPLE = {
  question: 'What is theosis?',
  answer: [
    ['Theosis is the goal of salvation: that we become partakers of the divine nature, progressively united with God and transformed into His likeness.', 1],
    ['The Church describes it as a lifelong journey through purification, illumination, and union.', 2],
  ],
  passages: [
    {
      n: 1,
      title: 'Salvation & Theosis — The Goal of Salvation: Theosis',
      text: 'The central concept of Coptic (and broadly Eastern Christian) soteriology is theosis — also called deification or divinization. It is the doctrine that the ultimate purpose of salvation is for human beings to become partakers of the divine nature — to be progressively united with God, transformed into His likeness, and granted participation in the immortal, incorruptible life that belongs to God alone.',
      href: '/salvation',
    },
    {
      n: 2,
      title: 'Salvation & Theosis — Three Stages of Theosis',
      text: 'The Eastern and Coptic patristic tradition describes theosis as unfolding through three progressive stages: Purification (katharsis) — the cleansing from sinful passions through repentance, ascetical discipline, fasting, and confession. Illumination (photismos) — deepening communion with God through the Holy Spirit. Union (henosis) — full participation in the divine life.',
      href: '/salvation',
    },
  ],
};

/** What an answer looks like: each sentence numbered to the passage it rests on. */
function AnswerSample() {
  return (
    <section className="ask-sample" aria-labelledby="ask-sample-title">
      <h2 className="ask-welcome__label" id="ask-sample-title">How an answer reads</h2>
      <div className="ask-sample__card">
        <div className="acf-msg acf-msg--user"><p className="acf-msg__text" dir="auto">{SAMPLE.question}</p></div>
        <div className="acf-msg__answer ask-sample__answer" dir="auto">
          <p>
            {SAMPLE.answer.map(([sentence, n]) => (
              <span key={n}>{sentence}<sup><span className="acf-cite ask-sample__cite">{n}</span></sup> </span>
            ))}
          </p>
        </div>
        <div className="ask-sample__passages">
          {SAMPLE.passages.map(p => <PassageCard key={p.n} passage={p} number={p.n} id={`sample-${p.n}`} />)}
        </div>
      </div>
      <p className="ask-sample__note">
        Every numbered sentence opens the passage behind it, and every passage links back to where it is written.
      </p>
    </section>
  );
}

export default function AskPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [fatherId, setFatherId] = useState(() => getFatherByID(params.get('father'))?.id ?? '');
  const [input, setInput] = useState('');
  // Open on a wide screen unless the reader collapsed it; a phone starts with it closed
  const [railOpen, setRailOpen] = useState(() => isWide() && localStorage.getItem(RAIL_KEY) !== 'closed');
  const [day] = useState(today);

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
    // The question box grows with what is typed, up to a limit, then scrolls
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  useEffect(() => {
    // Follow the answer as it streams, unless the reader has scrolled up to read.
    const el = threadRef.current;
    // The welcome has no answer to follow: it starts at the top
    if (el && stickToBottomRef.current && messages.length > 0) el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });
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

          <h2 className="ask-rail__label" id="ask-rail-fathers">Ask one Father</h2>
          <FatherPicker compact value={fatherId} onChange={setFatherId} labelledBy="ask-rail-fathers" />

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

          {father && (
            <div className="ask-focus">
              <FatherAvatar father={father} />
              <div className="ask-focus__body">
                <p className="ask-focus__name">Asking {father.name}</p>
                <p className="ask-focus__meta">{father.dates} · Feast, {father.feast}</p>
              </div>
              <button className="ask-focus__clear" onClick={() => setFatherId('')}>Ask all the Fathers</button>
            </div>
          )}

          <div className="ask-thread" ref={threadRef} onClick={handleThreadClick} onScroll={handleScroll}>
            <div className="ask-thread__inner">
              {messages.length === 0 ? (
                <div className="ask-welcome">
                  <h1 className="ask-welcome__title">
                    {father ? `Ask ${shortName(father)}` : 'In the Words of the Church Fathers'}
                  </h1>
                  <p className="ask-welcome__text">
                    Ask about the Coptic Orthodox faith and read the answer in the context of the Fathers'
                    own writings and Holy Scripture, with each passage cited.
                  </p>
                  {!father && (
                    <section className="ask-day" aria-label="Today in the Church">
                      <button className="ask-today" data-question={day.question}>
                        <span className="ask-today__when">Ask about today · {day.when}</span>
                        <span className="ask-today__question">{day.question}</span>
                      </button>
                      <TodaysGospel gospelRef={day.gospel} />
                      <div className="ask-day__links">
                        <Link to="/saints-calendar" className="ask-day__link">{day.saints}</Link>
                      </div>
                    </section>
                  )}
                  <div className="ask-welcome__suggestions">
                    {suggestions.map(s => (
                      <button key={s} className="acf-suggestion" data-question={s}>{s}</button>
                    ))}
                  </div>
                  {!father && (<>
                    <div className="ask-welcome__fathers">
                      <div className="ask-welcome__head">
                        <h2 className="ask-welcome__label" id="ask-welcome-fathers">Or ask one Father</h2>
                        <Link to="/fathers" className="ask-welcome__more">Their lives →</Link>
                      </div>
                      <FatherPicker value={fatherId} onChange={setFatherId} labelledBy="ask-welcome-fathers" />
                    </div>
                    <AnswerSample />
                  </>)}
                </div>
              ) : (
                messages.map(msg => <Message key={msg.id} msg={msg} focusFatherId={pageCtx?.father_id} />)
              )}
            </div>
          </div>

          <div className="ask-composer">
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
                maxLength={MAX_QUESTION}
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
            <div className="ask-composer__meta">
              <span className="ask-composer__hint">Enter to send · Shift + Enter for a new line</span>
              {input.length >= MAX_QUESTION - 100 && (
                <span className="ask-composer__count" aria-live="polite">{input.length} / {MAX_QUESTION}</span>
              )}
            </div>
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
