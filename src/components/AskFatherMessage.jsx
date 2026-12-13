import { useState } from 'react';
import { Link } from 'react-router-dom';
import { track } from '@vercel/analytics';
import { getFatherByID } from './askFatherChat';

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

// ── Citation Card ─────────────────────────────────────────────
export function CitationCard({ citation }) {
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

// ── Actions on a finished answer ─────────────────────────────
const ICONS = {
  copy: <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>,
  share: <><path d="M12 3v13M7 8l5-5 5 5" /><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></>,
  up: <path d="M7 11v9H4v-9h3zm0 0 4-8a2 2 0 0 1 2 2v4h6a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.8 20H7" />,
  down: <path d="M17 13V4h3v9h-3zm0 0-4 8a2 2 0 0 1-2-2v-4H5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.2 4H17" />,
};

function Icon({ name }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/** The answer as plain text, with its sources, for the clipboard. */
function answerAsText({ answer, citations = [], scripture = [] }) {
  const parts = [answer.trim()];
  for (const c of citations) {
    parts.push(`"${c.quote}" — ${c.name}${c.work ? `, ${c.work}` : ''}`);
  }
  if (scripture.length > 0) parts.push(`Scripture: ${scripture.join('; ')}`);
  return parts.join('\n\n');
}

function AnswerActions({ msg }) {
  const [done, setDone] = useState(null);  // 'copy' | 'share': which just succeeded
  const [rating, setRating] = useState(null);  // 'up' | 'down'

  function flash(action) {
    setDone(action);
    setTimeout(() => setDone(d => (d === action ? null : d)), 2000);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(answerAsText(msg));
      flash('copy');
    } catch { /* clipboard refused */ }
  }

  // Shares a link that asks the same question; the answer itself lives only on this device
  async function share() {
    const url = `${window.location.origin}/?q=${encodeURIComponent(msg.question)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: msg.question, url });
      } else {
        await navigator.clipboard.writeText(url);
        flash('share');
      }
    } catch { /* share sheet dismissed, or clipboard refused */ }
  }

  function rate(value) {
    if (value === rating) return;
    setRating(value);
    // Custom event property values are capped at 255 characters
    track('Answer rated', { helpful: value === 'up', question: msg.question.slice(0, 250) });
  }

  return (
    <div className="acf-actions" role="group" aria-label="Answer actions">
      <button className="acf-actions__btn" onClick={copy} title="Copy the answer and its sources">
        <Icon name="copy" /> {done === 'copy' ? 'Copied' : 'Copy'}
      </button>
      {msg.question && (
        <button className="acf-actions__btn" onClick={share} title="Share a link that asks this question">
          <Icon name="share" /> {done === 'share' ? 'Link copied' : 'Share'}
        </button>
      )}
      {msg.question && (<>
        <button
          className="acf-actions__btn acf-actions__btn--icon"
          onClick={() => rate('up')}
          aria-pressed={rating === 'up'}
          aria-label="Helpful"
          title="Helpful"
        >
          <Icon name="up" />
        </button>
        <button
          className="acf-actions__btn acf-actions__btn--icon"
          onClick={() => rate('down')}
          aria-pressed={rating === 'down'}
          aria-label="Not helpful"
          title="Not helpful"
        >
          <Icon name="down" />
        </button>
        {rating && <span className="acf-actions__thanks" role="status">Thank you</span>}
      </>)}
    </div>
  );
}

// ── Message ───────────────────────────────────────────────────
export default function Message({ msg, focusFatherId }) {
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

      {answer && !streaming && !step && <AnswerActions msg={msg} />}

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
