// Schema.org structured data (JSON-LD) for each page, written into the
// prerendered HTML by scripts/prerender.mjs. It tells search engines what a
// page is (an article, a person, a glossary, an FAQ) and where it sits in the
// site, which they can show as breadcrumbs and richer results.
import { SITE, resolveMeta } from './seoMeta.js';
import { FATHERS } from './fathers.js';
import { GLOSSARY } from './glossary.js';
import { FAQS } from './faqs.js';

const ORGANIZATION = {
  '@type': 'Organization',
  '@id': `${SITE.baseUrl}/#organization`,
  name: SITE.name,
  url: `${SITE.baseUrl}/`,
  logo: `${SITE.baseUrl}/logo-128.png`,
};

const WEBSITE = {
  '@type': 'WebSite',
  '@id': `${SITE.baseUrl}/#website`,
  name: SITE.name,
  alternateName: 'The Ancient Faith',
  url: `${SITE.baseUrl}/`,
  description: SITE.defaultDescription,
  inLanguage: 'en',
  publisher: { '@id': ORGANIZATION['@id'] },
};

const SACRAMENTS = ['/baptism', '/chrismation', '/eucharist', '/confession', '/unction', '/matrimony', '/holy-orders'];

// Long-form teaching pages, marked up as articles
const ARTICLES = new Set([
  '/the-ancient-faith', '/sacraments', ...SACRAMENTS, '/salvation',
  '/church-history', '/intercession-of-saints',
]);

// Pages that list other things
const COLLECTIONS = new Set(['/explore', '/fathers', '/books', '/reading-list', '/scripture-index', '/saints-calendar', '/daily-readings']);

// A page's name without the site suffix, for breadcrumbs and headlines
const shortTitle = path => resolveMeta(path).title.replace(/ — CopticFaith$/, '');

function breadcrumbs(path) {
  const trail = [['/', 'Home']];
  if (SACRAMENTS.includes(path)) trail.push(['/sacraments', shortTitle('/sacraments')]);
  if (path.startsWith('/fathers/')) trail.push(['/fathers', shortTitle('/fathers')]);
  trail.push([path, shortTitle(path)]);
  return {
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([p, name], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: `${SITE.baseUrl}${p}`,
    })),
  };
}

function pageNode(path, type) {
  const { title, description, canonical } = resolveMeta(path);
  return {
    '@type': type,
    '@id': `${canonical}#page`,
    url: canonical,
    name: title,
    headline: type === 'Article' ? shortTitle(path) : undefined,
    description,
    inLanguage: 'en',
    image: SITE.ogImage,
    isPartOf: { '@id': WEBSITE['@id'] },
    publisher: type === 'Article' ? { '@id': ORGANIZATION['@id'] } : undefined,
    author: type === 'Article' ? { '@id': ORGANIZATION['@id'] } : undefined,
  };
}

/** The JSON-LD object for a page, or null for an unknown path. */
export function structuredData(path) {
  if (resolveMeta(path).noindex) return null;

  if (path === '/') {
    return { '@context': 'https://schema.org', '@graph': [WEBSITE, ORGANIZATION, pageNode('/', 'WebPage')] };
  }

  let nodes;
  const fatherId = path.match(/^\/fathers\/([^/]+)$/)?.[1];
  const father = fatherId && FATHERS.find(f => f.id === fatherId);
  if (father) {
    nodes = [{
      ...pageNode(path, 'ProfilePage'),
      mainEntity: {
        '@type': 'Person',
        name: father.name,
        alternateName: father.epithet,
        description: father.bio,
        image: father.image,
        jobTitle: father.title,
      },
    }];
  } else if (path === '/faq') {
    nodes = [{
      ...pageNode(path, 'FAQPage'),
      mainEntity: FAQS.map(f => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    }];
  } else if (path === '/glossary') {
    nodes = [pageNode(path, 'WebPage'), {
      '@type': 'DefinedTermSet',
      '@id': `${SITE.baseUrl}/glossary#terms`,
      name: 'Glossary of Coptic Orthodox and patristic terms',
      hasDefinedTerm: GLOSSARY.map(g => ({
        '@type': 'DefinedTerm',
        name: g.term,
        description: g.definition,
        inDefinedTermSet: `${SITE.baseUrl}/glossary#terms`,
      })),
    }];
  } else if (ARTICLES.has(path)) {
    nodes = [pageNode(path, 'Article')];
  } else if (COLLECTIONS.has(path)) {
    nodes = [pageNode(path, 'CollectionPage')];
  } else {
    nodes = [pageNode(path, path === '/contact' ? 'ContactPage' : 'WebPage')];
  }

  return { '@context': 'https://schema.org', '@graph': [...nodes, breadcrumbs(path), ORGANIZATION] };
}
