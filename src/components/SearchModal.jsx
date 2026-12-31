import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import SEARCH_DATA from '../data/searchData';
import { ESSAY_PATH } from '../data/sectionMeta';

let fuseInstance = null;
let fusePromise = null;

// The essay's hand-written records plus the generated record of every library
// page (scripts/build-search-index.mjs); the index is fetched on first use.
async function getFuse() {
  if (fuseInstance) return fuseInstance;
  if (!fusePromise) {
    fusePromise = Promise.all([import('fuse.js'), import('../data/siteSearchIndex.json')])
      .then(([{ default: Fuse }, { default: pages }]) => {
        const records = [
          ...SEARCH_DATA.map(r => ({ ...r, path: ESSAY_PATH })),
          ...pages.map(r => ({ ...r, type: 'page', sectionTitle: r.pageTitle })),
        ];
        fuseInstance = new Fuse(records, {
          keys: [
            { name: 'heading', weight: 3 },
            { name: 'text', weight: 2 },
            { name: 'sectionTitle', weight: 1 },
          ],
          threshold: 0.3,
          ignoreLocation: true,  // match anywhere in a paragraph, not only near its start
          includeMatches: true,
          minMatchCharLength: 2,
        });
        return fuseInstance;
      });
  }
  return fusePromise;
}

// Where a result leads. A paragraph on a library page opens that page scrolled
// to the paragraph, by way of a text fragment; "-" is a separator there, so it
// is escaped.
function hrefFor(item) {
  if (item.sectionId) return `${ESSAY_PATH}#${item.sectionId}`;
  if (item.id === item.path) return item.path;
  const start = item.text.split(' ').slice(0, 6).join(' ');
  return `${item.path}#:~:text=${encodeURIComponent(start).replace(/-/g, '%2D')}`;
}

function highlight(text, indices) {
  if (!indices?.length) return text;
  let result = '';
  let last = 0;
  for (const [start, end] of indices) {
    result += text.slice(last, start);
    result += `<mark>${text.slice(start, end + 1)}</mark>`;
    last = end + 1;
  }
  result += text.slice(last);
  return result;
}

export default function SearchModal({ isOpen, onClose, onNavigate }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const inputRef = useRef(null);
  const debounceRef = useRef(null);
  const [wasOpen, setWasOpen] = useState(isOpen);

  // Clear the last search as the modal opens, during render so the empty
  // field is what the visitor sees on the first paint.
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setQuery('');
      setResults([]);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const focus = setTimeout(() => inputRef.current?.focus(), 50);
    getFuse();
    return () => clearTimeout(focus);
  }, [isOpen]);

  // Keyboard shortcut Cmd+K / Ctrl+K — handled in App
  useEffect(() => {
    if (!isOpen) return;
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [isOpen, onClose]);

  const search = useCallback(async (q) => {
    if (q.trim().length < 2) { setResults([]); return; }
    const fuse = await getFuse();
    setResults(fuse.search(q, { limit: 20 }));
  }, []);

  const handleChange = (e) => {
    const q = e.target.value;
    setQuery(q);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(q), 150);
  };

  if (!isOpen) return null;

  const typeBadge = (type) => ({
    scripture: t('search.type_scripture'),
    father: t('search.type_father'),
    body: t('search.type_body'),
    note: t('search.type_note'),
    page: t('search.type_page'),
  }[type] || type);

  return (
    <div className="search-modal" role="dialog" aria-modal="true" aria-label={t('header.search')}>
      <div className="search-modal__backdrop" onClick={onClose} />
      <div className="search-modal__box">
        <div className="search-modal__header">
          <input
            ref={inputRef}
            className="search-modal__input"
            type="search"
            placeholder={t('search.placeholder')}
            value={query}
            onChange={handleChange}
            aria-label={t('header.search')}
          />
          <button className="search-modal__close" onClick={onClose} aria-label={t('nav.close_menu')}>×</button>
        </div>

        <div className="search-modal__hint">{t('search.hint')}</div>

        {query.trim().length >= 2 && results.length === 0 && (
          <p className="search-modal__empty">{t('search.no_results', { query: query.trim() })}</p>
        )}

        {results.length > 0 && (
          <ul className="search-results" role="listbox">
            {results.map(({ item, matches }) => {
              const textMatch = matches?.find(m => m.key === 'text');
              const headingMatch = matches?.find(m => m.key === 'heading');
              const displayText = textMatch
                ? highlight(item.text, textMatch.indices).slice(0, 200) + '…'
                : item.text.slice(0, 200) + '…';
              const displayHeading = headingMatch
                ? highlight(item.heading, headingMatch.indices)
                : item.heading;

              return (
                <li
                  key={item.id}
                  className="search-result"
                  role="option"
                  aria-selected={false}
                >
                  <a
                    className="search-result__btn"
                    href={hrefFor(item)}
                    onClick={(e) => {
                      onClose();
                      // On the essay itself, scroll to the section without a page load
                      if (item.sectionId && onNavigate) { e.preventDefault(); onNavigate(item.sectionId); }
                    }}
                  >
                    <div className="search-result__meta">
                      <span className={`search-result__badge search-result__badge--${item.type}`}>{typeBadge(item.type)}</span>
                      <span className="search-result__section">{item.sectionTitle}</span>
                    </div>
                    <div className="search-result__heading" dangerouslySetInnerHTML={{ __html: displayHeading }} />
                    <div className="search-result__text" dangerouslySetInnerHTML={{ __html: displayText }} />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
