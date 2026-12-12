import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import AskAFather from './AskAFather';
import FastBadge from './FastBadge';
import NavOverlay from './NavOverlay';
import SearchModal from './SearchModal';
import SiteNav from './SiteNav';

/**
 * `flush` lets the page start right under the header; `footer` and `drawer`
 * (the Ask a Church Father drawer) can be switched off for pages that replace them.
 */
export default function PageShell({ children, title, flush = false, footer = true, drawer = true }) {
  const { t } = useTranslation();
  const { theme, toggle } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Cmd+K / Ctrl+K opens search
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSearchOpen(o => !o);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="page-shell">
      <header className="page-shell__header header header--visible" role="banner">
        <Link to="/" className="header__logo" aria-label={t('site_title')}>
          <span className="header__logo-svg" aria-hidden>
            <img src="/logo-128.png" alt="" width="32" height="32" />
          </span>
          <span className="header__logo-text">{t('site_title')}</span>
        </Link>

        <SiteNav />

        <FastBadge />

        <button
          className="header__icon-btn"
          onClick={() => setSearchOpen(true)}
          aria-label={t('header.search')}
          title={`${t('header.search')} (⌘K)`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
        </button>

        <button
          className="dark-toggle header__icon-btn"
          onClick={toggle}
          aria-label={t('theme.toggle')}
          title={t(theme === 'dark' ? 'theme.light' : 'theme.dark')}
        >
          {theme === 'dark' ? '☀' : '☾'}
        </button>

        <button
          className="header__menu-btn"
          onClick={() => setMenuOpen(true)}
          aria-label={t('nav.open_menu')}
        >
          <span className="header__menu-icon" />
          <span className="header__menu-icon" />
          <span className="header__menu-icon" />
        </button>
      </header>

      <NavOverlay isOpen={menuOpen} sections={[]} onClose={() => setMenuOpen(false)} />
      <SearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />

      <main className={`page-shell__main${flush ? ' page-shell__main--flush' : ''}`}>
        {title && <div className="page-hero"><h1 className="page-hero__title">{title}</h1></div>}
        {children}
      </main>

      {footer && (
        <footer className="page-shell__footer">
          <p>{t('footer.text')}</p>
          <Link to="/">{t('footer.home')}</Link>
        </footer>
      )}

      {drawer && <AskAFather />}
    </div>
  );
}
