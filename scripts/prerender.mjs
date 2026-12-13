// Writes every page in the sitemap as its own HTML file in dist/, with the
// page's content, title, description, canonical link, social tags and
// structured data already in place. Without this every URL served the same
// empty shell titled as the home page, with a canonical link to the home page:
// crawlers that run no JavaScript (Bing, AI crawlers, link previews) saw no
// content, and Google was told every page was a copy of the home page.
//
// Runs after `vite build` and the SSR build of src/entry-server.jsx (see the
// build script in package.json). With "cleanUrls" in vercel.json, Vercel
// serves dist/baptism.html at /baptism.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Render with React's production build, as visitors get it
process.env.NODE_ENV ??= 'production';
const { render, resolveMeta, structuredData, SITE } = await import('../dist-ssr/entry-server.js');

const shell = readFileSync('dist/index.html', 'utf8');
const paths = [...readFileSync('public/sitemap.xml', 'utf8')
  .matchAll(/<loc>https:\/\/copticfaith\.app([^<]*)<\/loc>/g)]
  .map(([, path]) => path || '/');

const escapeAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escapeText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// Keep "</script>" inside a string from closing the script tag
const jsonLd = data => JSON.stringify(data).replace(/</g, '\\u003c');

// Replace exactly one match in the shell, so a changed index.html fails the
// build instead of silently shipping the home page's tags on every page.
function replaceOnce(html, pattern, replacement, path) {
  const matches = html.match(new RegExp(pattern, 'g')) ?? [];
  if (matches.length !== 1) throw new Error(`${path}: expected one ${pattern} in index.html, found ${matches.length}`);
  return html.replace(pattern, replacement);
}

const problems = [];

for (const path of paths) {
  const { title, description, canonical } = resolveMeta(path);
  const body = await render(path);
  const data = structuredData(path);

  // Guard against a page that rendered only its loading spinner or an error
  const text = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  if ((body.match(/<h1[\s>]/g) ?? []).length !== 1) problems.push(`${path}: expected one <h1>`);
  if (text.split(' ').length < 100) problems.push(`${path}: only ${text.split(' ').length} words rendered`);
  if (path !== '/' && title === SITE.defaultTitle) problems.push(`${path}: has the home page's title`);

  let html = shell;
  const tag = (pattern, value) => { html = replaceOnce(html, pattern, value, path); };
  tag(/<title>[^<]*<\/title>/, `<title>${escapeText(title)}</title>`);
  tag(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${escapeAttr(description)}"`);
  tag(/<link rel="canonical" href="[^"]*"/, `<link rel="canonical" href="${canonical}"`);
  tag(/<meta property="og:type" content="[^"]*"/, `<meta property="og:type" content="${path === '/' ? 'website' : 'article'}"`);
  tag(/<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${escapeAttr(title)}"`);
  tag(/<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="${escapeAttr(description)}"`);
  tag(/<meta property="og:url" content="[^"]*"/, `<meta property="og:url" content="${canonical}"`);
  tag(/<meta name="twitter:title" content="[^"]*"/, `<meta name="twitter:title" content="${escapeAttr(title)}"`);
  tag(/<meta name="twitter:description" content="[^"]*"/, `<meta name="twitter:description" content="${escapeAttr(description)}"`);
  if (data) tag(/<\/head>/, `<script type="application/ld+json" data-prerendered>${jsonLd(data)}</script>\n  </head>`);
  tag(/<div id="root"><\/div>/, `<div id="root">${body}</div>`);

  const file = path === '/' ? 'dist/index.html' : `dist${path}.html`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

if (problems.length) {
  console.error(`Prerender found problems:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Prerendered ${paths.length} pages`);
