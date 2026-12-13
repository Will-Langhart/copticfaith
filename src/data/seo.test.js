// The sitemap is the list of pages scripts/prerender.mjs writes as HTML, so a
// page missing from it ships as an empty shell. These tests keep it complete
// and keep each page's metadata and structured data distinct and well formed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FATHERS } from './fathers.js';
import { FAQS } from './faqs.js';
import { resolveMeta } from './seoMeta.js';
import { structuredData } from './structuredData.js';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const sitemap = [...read('public/sitemap.xml').matchAll(/<loc>https:\/\/copticfaith\.app([^<]*)<\/loc>/g)]
  .map(([, path]) => path || '/');

const routerPages = [...read('src/router/routes.jsx').matchAll(/path: '([^']+)'/g)]
  .map(m => m[1])
  // /ask only redirects to the home page
  .filter(p => p !== '*' && p !== '/ask' && !p.includes(':'));

test('the sitemap lists every page and Father profile, once', () => {
  const expected = [...routerPages, ...FATHERS.map(f => `/fathers/${f.id}`)];
  assert.deepEqual([...sitemap].sort(), [...expected].sort());
});

test('every page has its own title and description', () => {
  const metas = sitemap.map(resolveMeta);
  for (const [i, m] of metas.entries()) {
    assert.equal(m.noindex, false, `${sitemap[i]} is noindex`);
    assert.ok(m.description.length >= 100 && m.description.length <= 170,
      `${sitemap[i]} description is ${m.description.length} characters`);
  }
  assert.equal(new Set(metas.map(m => m.title)).size, metas.length, 'titles repeat');
  assert.equal(new Set(metas.map(m => m.description)).size, metas.length, 'descriptions repeat');
});

test('every page has structured data that names its own address', () => {
  for (const path of sitemap) {
    const data = structuredData(path);
    assert.equal(data['@context'], 'https://schema.org');
    const page = data['@graph'].find(n => n['@id']?.endsWith('#page'));
    assert.equal(page.url, resolveMeta(path).canonical, path);
  }
  assert.equal(structuredData('/no-such-page'), null);
});

test('breadcrumbs place sacraments and Father profiles under their index pages', () => {
  const trail = path => structuredData(path)['@graph']
    .find(n => n['@type'] === 'BreadcrumbList').itemListElement.map(i => i.item.replace('https://copticfaith.app', ''));
  assert.deepEqual(trail('/baptism'), ['/', '/sacraments', '/baptism']);
  assert.deepEqual(trail('/fathers/athanasius'), ['/', '/fathers', '/fathers/athanasius']);
  assert.deepEqual(trail('/glossary'), ['/', '/glossary']);
});

test('the FAQ page publishes every question with its answer', () => {
  const faq = structuredData('/faq')['@graph'].find(n => n['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, FAQS.length);
  assert.ok(faq.mainEntity.every(q => q.name && q.acceptedAnswer.text));
});
