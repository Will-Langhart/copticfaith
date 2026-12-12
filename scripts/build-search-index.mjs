// Renders every library page and writes its headings and paragraphs to
// src/data/siteSearchIndex.json, the records behind site-wide search and the
// "Keep reading" links beside the chat. Run by hand when page content changes:
//   node scripts/build-search-index.mjs
// (The long essay keeps its hand-written records in src/data/searchData.js.)
import { readFile, writeFile } from 'node:fs/promises';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { createServer } from 'vite';

// The pages expect a browser; these are the few globals they touch while rendering.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.document = { documentElement: { dataset: {} } };
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false });

// Not indexed: the home page and the essay (own records), tools without prose, and the catch-all.
const SKIP = new Set(['/', '/the-ancient-faith', '/ask', '/explore', '/contact', '*']);
// Indexed by title only: their content changes with the date.
const TITLE_ONLY = new Set(['/daily-readings', '/saints-calendar']);

const root = new URL('../', import.meta.url);
const routesSrc = await readFile(new URL('src/router/routes.jsx', root), 'utf8');
const componentOf = Object.fromEntries(
  [...routesSrc.matchAll(/path: '([^']+)',\s*element: withSuspense\((\w+)\)/g)].map(m => [m[1], m[2]])
);

const vite = await createServer({ root: root.pathname, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const load = path => vite.ssrLoadModule(path);

await load('/src/i18n/index.js');
const { ThemeProvider } = await load('/src/context/ThemeContext.jsx');
const { FATHERS } = await load('/src/data/fathers.js');
const { resolveMeta } = await load('/src/data/seoMeta.js');

const decode = s => s
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ').trim();

const records = [];

async function indexPage(pattern, path) {
  const { title, description } = resolveMeta(path);
  const pageTitle = title.replace(/ — CopticFaith$/, '');
  records.push({ id: path, path, pageTitle, heading: pageTitle, text: description });
  if (TITLE_ONLY.has(path)) return;

  const { default: Page } = await load(`/src/pages/${componentOf[pattern]}.jsx`);
  const html = renderToStaticMarkup(
    h(ThemeProvider, null,
      h(MemoryRouter, { initialEntries: [path] },
        h(Routes, null, h(Route, { path: pattern, element: h(Page) }))))
  );
  const main = html.match(/<main[^>]*>([\s\S]*)<\/main>/)?.[1] ?? '';

  let heading = pageTitle;
  const seen = new Set();
  for (const [, tag, inner] of main.matchAll(/<(h[1-4]|p|li|blockquote|dd|td)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const text = decode(inner);
    if (tag.startsWith('h')) { if (text) heading = text; continue; }
    if (text.length < 40 || seen.has(text)) continue;
    seen.add(text);
    records.push({ id: `${path}:${seen.size}`, path, pageTitle, heading, text });
  }
}

for (const pattern of Object.keys(componentOf)) {
  if (SKIP.has(pattern)) continue;
  if (pattern === '/fathers/:id') {
    for (const { id } of FATHERS) await indexPage(pattern, `/fathers/${id}`);
  } else {
    await indexPage(pattern, pattern);
  }
}

await vite.close();
await writeFile(new URL('src/data/siteSearchIndex.json', root), JSON.stringify(records) + '\n');
const pages = new Set(records.map(r => r.path)).size;
console.log(`${records.length} records from ${pages} pages`);
