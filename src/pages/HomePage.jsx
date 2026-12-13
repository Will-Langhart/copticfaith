import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PageShell from '../components/PageShell';
import ReflectionOfTheDay from '../components/ReflectionOfTheDay';
import { DEFAULT_SUGGESTIONS } from '../components/askFatherChat';
import { COPTIC_MONTHS, getNextFeast, getSaintsForDay, gregorianToCoptic } from '../data/saints';
import { getReadingsForDay, refToLabel } from '../data/lectionary';
import { ESSAY_PATH } from '../data/sectionMeta';
import './HomePage.css';

const LIBRARY = [
  { to: '/sacraments', title: 'The Seven Holy Mysteries', text: 'Baptism, Chrismation, Confession, Eucharist, Unction, Matrimony, Holy Orders.' },
  { to: '/salvation', title: 'Salvation & Theosis', text: 'Salvation as a lifelong journey of union with God.' },
  { to: '/fathers', title: 'The Church Fathers', text: 'Lives and teachings, from Ignatius to Cyril of Alexandria.' },
  { to: '/church-history', title: 'Church History', text: 'From Saint Mark in Alexandria to Chalcedon and after.' },
  { to: '/intercession-of-saints', title: 'Intercession of the Saints', text: 'Why the Church asks the saints to pray for us.' },
  { to: '/books', title: 'Books', text: 'The Popular Patristics Series and a reading list.' },
];

const askHref = question => `/?q=${encodeURIComponent(question)}`;

export default function HomePage() {
  const navigate = useNavigate();
  const [question, setQuestion] = useState('');
  const [today] = useState(() => new Date());

  const coptic = gregorianToCoptic(today);
  const readings = getReadingsForDay(today, coptic.month, coptic.day);
  const saints = getSaintsForDay(coptic.month, coptic.day);
  const nextFeast = getNextFeast(coptic.month, coptic.day);
  const weekday = today.toLocaleDateString('en-US', { weekday: 'long' });
  const copticDate = `${coptic.day} ${coptic.monthName}`;

  // A question drawn from the day: its fast if there is one, otherwise its readings
  const questionOfTheDay = readings.fast
    ? `Why does the Church keep the ${readings.fast}?`
    : `What do today's readings on ${readings.label} teach?`;

  function handleSubmit(e) {
    e.preventDefault();
    if (question.trim()) navigate(askHref(question.trim()));
  }

  return (
    <PageShell flush drawer={false}>
      <section className="home-hero">
        <div className="home-hero__bg" aria-hidden="true" />
        <div className="home-hero__inner">
          <p className="home-hero__eyebrow">
            {[weekday, copticDate, readings.fast].filter(Boolean).join(' · ')}
          </p>
          <h1 className="home-hero__title">In the Words of the Church Fathers</h1>
          <p className="home-hero__text">
            Ask about the Coptic Orthodox faith and read the answer in the context of the Fathers'
            own writings and Holy Scripture, with each passage cited.
          </p>

          <form className="home-ask" onSubmit={handleSubmit}>
            <input
              className="home-ask__input"
              type="text"
              value={question}
              onChange={e => setQuestion(e.target.value)}
              placeholder="Why does the Coptic Church baptize infants?"
              maxLength={500}
              aria-label="Your question"
            />
            <button className="home-ask__submit" type="submit" disabled={!question.trim()} aria-label="Ask">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          </form>

          <div className="home-hero__suggestions">
            {DEFAULT_SUGGESTIONS.map(s => (
              <Link key={s} to={askHref(s)} className="home-hero__suggestion">{s}</Link>
            ))}
          </div>
          <p className="home-hero__disclaimer">
            Answers are AI-generated from patristic sources. Always consult your priest for pastoral guidance.
          </p>
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-today">
        <h2 id="home-today" className="home-section__title">Today in the Church</h2>
        <div className="home-today">
          <Link to="/daily-readings" className="home-card">
            <span className="home-card__eyebrow">Daily Readings</span>
            <span className="home-card__title">{readings.label}</span>
            <span className="home-card__text">Holy Gospel · {refToLabel(readings.gospel)}</span>
            <span className="home-card__cta">Read today's lections →</span>
          </Link>
          <Link to="/saints-calendar" className="home-card">
            <span className="home-card__eyebrow">Saints Calendar</span>
            <span className="home-card__title">{copticDate}</span>
            <span className="home-card__text">
              {saints.length > 0
                ? saints.map(s => s.name).join(' · ')
                : `Next feast: ${nextFeast.name} · ${nextFeast.copticDay} ${COPTIC_MONTHS[nextFeast.copticMonth - 1]?.name}`}
            </span>
            <span className="home-card__cta">Open the calendar →</span>
          </Link>
          <Link to={askHref(questionOfTheDay)} className="home-card home-card--ask">
            <span className="home-card__eyebrow">Ask about today</span>
            <span className="home-card__title home-card__title--question">{questionOfTheDay}</span>
            <span className="home-card__cta">Ask this →</span>
          </Link>
        </div>
      </section>

      <ReflectionOfTheDay />

      <section className="home-section" aria-labelledby="home-library">
        <div className="home-section__head">
          <h2 id="home-library" className="home-section__title">The Library</h2>
          <p className="home-section__aside">Everything the Fathers' answers link back to.</p>
        </div>
        <div className="home-library">
          {LIBRARY.map(page => (
            <Link key={page.to} to={page.to} className="home-library__card">
              <span className="home-library__title">{page.title}</span>
              <span className="home-library__text">{page.text}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="home-section">
        <Link to={ESSAY_PATH} className="home-essay">
          <span className="home-essay__body">
            <span className="home-card__eyebrow">The long read · Eleven parts</span>
            <span className="home-essay__title">The Ancient Faith, Once Delivered to the Saints</span>
            <span className="home-essay__text">
              The Biblical and historical case for Coptic Orthodoxy, prepared for Protestant readers —
              drawing on Scripture, Protestant scholarship, and primary historical sources.
            </span>
          </span>
          <span className="home-essay__cta">Begin reading</span>
        </Link>
      </section>
    </PageShell>
  );
}
