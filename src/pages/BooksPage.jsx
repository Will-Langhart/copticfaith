import { useState } from 'react';
import PageShell from '../components/PageShell';
import { BOOKS } from '../data/books';
import COVERS from '../data/bookCovers.json';

const ALL_CATS = ["All", ...[...new Set(BOOKS.map(b => b.cat))].sort()];

const CAT_ACCENT = {
  "Christology":     { bg: "rgba(60,52,137,0.25)",  border: "rgba(111,99,220,0.5)",  text: "#b0a8f0" },
  "Liturgy":         { bg: "rgba(15,110,86,0.2)",   border: "rgba(30,180,130,0.4)",  text: "#5dd4a8" },
  "Asceticism":      { bg: "rgba(133,79,11,0.2)",   border: "rgba(210,140,40,0.4)",  text: "#e8a83a" },
  "Theology":        { bg: "rgba(24,95,165,0.2)",   border: "rgba(60,140,220,0.4)",  text: "#7ab8f0" },
  "Homilies":        { bg: "rgba(59,109,17,0.2)",   border: "rgba(100,170,40,0.4)",  text: "#8ecf44" },
  "Poetry & Hymns":  { bg: "rgba(153,53,86,0.2)",   border: "rgba(220,90,140,0.4)",  text: "#e87baa" },
  "Mariology":       { bg: "rgba(180,60,100,0.2)",  border: "rgba(230,100,150,0.4)", text: "#f09ab8" },
  "Pastoral & Ethics":{ bg: "rgba(153,60,29,0.2)",  border: "rgba(220,100,50,0.4)",  text: "#e88a5a" },
  "Ecclesiology":    { bg: "rgba(90,90,90,0.2)",    border: "rgba(150,150,150,0.4)", text: "#b8b8b8" },
  "Iconography":     { bg: "rgba(186,117,23,0.2)",  border: "rgba(232,170,0,0.5)",   text: "#e8aa00" },
  "Mysticism":       { bg: "rgba(127,119,221,0.2)", border: "rgba(180,170,240,0.4)", text: "#c4bcf8" },
  "Scripture & Prayer":{ bg:"rgba(11,110,124,0.2)", border: "rgba(30,170,190,0.4)",  text: "#5cc8d8" },
  "Clergy & Ministry":{ bg:"rgba(95,94,90,0.2)",   border: "rgba(160,155,145,0.4)", text: "#c8c0b0" },
};

function BookCard({ book }) {
  const coverUrl = COVERS[book.vol];
  const [coverLoaded, setCoverLoaded] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const accent = CAT_ACCENT[book.cat] || { bg: "rgba(100,100,100,0.15)", border: "rgba(150,150,150,0.3)", text: "#b0b0b0" };
  const isComingSoon = !book.url;
  const isNewVol = isNaN(parseInt(book.vol));

  return (
    <div className="pps-card">
      <div className="pps-card__cover" style={{ background: accent.bg, borderColor: accent.border }}>
        {coverUrl && !coverFailed && (
          <img
            className={`pps-card__cover-img${coverLoaded ? ' pps-card__cover-img--loaded' : ''}`}
            src={coverUrl}
            alt={book.title}
            loading="lazy"
            onLoad={() => setCoverLoaded(true)}
            onError={() => setCoverFailed(true)}
          />
        )}
        {!coverLoaded && (
          <div className="pps-card__spine">
            <span className="pps-card__spine-vol" style={{ color: accent.text }}>Vol. {book.vol}</span>
            <span className="pps-card__spine-title" style={{ color: accent.text }}>{book.title}</span>
            <span className="pps-card__spine-author" style={{ color: accent.text }}>{book.author}</span>
          </div>
        )}
      </div>

      <div className="pps-card__body">
        {book.best && <span className="pps-card__badge pps-card__badge--best">Best seller</span>}
        <span className={`pps-card__badge pps-card__badge--vol${isNewVol ? ' pps-card__badge--new' : ''}`} style={{ color: accent.text, borderColor: accent.border }}>
          Vol. {book.vol}
        </span>
        <p className="pps-card__title">{book.title}</p>
        <p className="pps-card__author">
          {book.author}
          <br />
          <em className="pps-card__trans">{book.trans}</em>
        </p>
        <div className="pps-card__foot">
          {book.price ? <span className="pps-card__price">{book.price}</span> : <span />}
          {isComingSoon
            ? <span className="pps-card__soon">Coming soon</span>
            : (
              <a
                className="pps-card__buy"
                href={`https://svspress.com/${book.url}/`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Buy →
              </a>
            )
          }
        </div>
      </div>
    </div>
  );
}

export default function BooksPage() {
  const [activeCat, setActiveCat] = useState('All');
  const [query, setQuery] = useState('');

  const filtered = BOOKS.filter(b => {
    const matchCat = activeCat === 'All' || b.cat === activeCat;
    const q = query.toLowerCase();
    const matchQ = !q || [b.title, b.author, b.trans, b.vol].join(' ').toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  return (
    <PageShell>
      <div className="pps-page">
        <div className="pps-hero">
          <h1 className="pps-hero__title">Popular Patristics Series</h1>
          <p className="pps-hero__sub">
            St. Vladimir's Seminary Press · Ed. Fr. Bogdan Bucur
          </p>
          <p className="pps-hero__desc">
            The complete catalog of the Popular Patristics Series — primary sources from the Church Fathers,
            translated into accessible English. The finest patristic library available in print.
          </p>
        </div>

        <div className="pps-toolbar">
          <div className="pps-stats">
            <div className="pps-stat">
              <span className="pps-stat__label">Total volumes</span>
              <span className="pps-stat__value">{BOOKS.length}</span>
            </div>
            <div className="pps-stat">
              <span className="pps-stat__label">Showing</span>
              <span className="pps-stat__value">{filtered.length}</span>
            </div>
          </div>

          <input
            className="pps-search"
            type="search"
            placeholder="Search title, author, translator…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label="Search books"
          />

          <div className="pps-filters" role="group" aria-label="Filter by category">
            {ALL_CATS.map(cat => (
              <button
                key={cat}
                className={`pps-filter-btn${activeCat === cat ? ' pps-filter-btn--active' : ''}`}
                onClick={() => setActiveCat(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="pps-empty">No volumes match your search.</p>
        ) : (
          <div className="pps-grid">
            {filtered.map(book => <BookCard key={book.vol} book={book} />)}
          </div>
        )}
      </div>
    </PageShell>
  );
}
