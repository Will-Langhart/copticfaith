import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import PageShell from '../components/PageShell';
import { FAQS } from '../data/faqs';

function FaqItem({ faq, sectionId }) {
  const [open, setOpen] = useState(false);

  return (
    <div className={`faq-item ${open ? 'faq-item--open' : ''}`}>
      <button
        className="faq-item__question"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
      >
        <span>{faq.q}</span>
        <span className="faq-item__chevron" aria-hidden>{open ? '▲' : '▼'}</span>
      </button>
      {/* Kept in the page while closed, so search engines can read every answer */}
      <div className="faq-item__answer" hidden={!open}>
        {faq.a.split('\n\n').map((para, i) => (
          <p key={i}>{para}</p>
        ))}
        {faq.ref && (
          <p className="protestant-note">Key references: {faq.ref}</p>
        )}
        {faq.sectionId && (
          <p className="faq-item__link">
            <Link to={`/#${faq.sectionId}`}>Read the full section →</Link>
          </p>
        )}
      </div>
    </div>
  );
}

export default function FaqPage() {
  const { t } = useTranslation();

  return (
    <PageShell>
      <div className="page-content">
        <div className="page-content__header">
          <h1>{t('pages.faq.title')}</h1>
          <p className="page-content__subtitle">{t('pages.faq.subtitle')}</p>
          <p className="page-content__back">
            <Link to="/">{t('pages.faq.back')}</Link>
          </p>
        </div>

        <div className="faq-list">
          {FAQS.map((faq, i) => (
            <FaqItem key={i} faq={faq} />
          ))}
        </div>
      </div>
    </PageShell>
  );
}
