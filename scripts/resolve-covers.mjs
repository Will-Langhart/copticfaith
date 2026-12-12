// Looks up a cover image for every book in the Popular Patristics catalog and
// writes src/data/bookCovers.json ({ [vol]: url | null }), so the Books page
// needs no lookups in the browser. Run by hand when the catalog changes:
//   node scripts/resolve-covers.mjs
import { writeFile } from 'node:fs/promises';
import { BOOKS } from '../src/data/books.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

// Some catalog entries repeat another volume's ISBN; only the first is trusted.
const seenIsbn = new Set();

async function resolve(book) {
  if (book.isbn && !seenIsbn.has(book.isbn)) {
    seenIsbn.add(book.isbn);
    const url = `https://covers.openlibrary.org/b/isbn/${book.isbn}-L.jpg`;
    const r = await fetch(`${url}?default=false`, { method: 'HEAD' }).catch(() => null);
    if (r?.ok) return url;
  }
  try {
    const q = encodeURIComponent(`${book.title} ${book.author.split(',')[0].split(' ').at(-1)}`);
    const d = await json(`https://openlibrary.org/search.json?q=${q}&limit=1&fields=cover_i`);
    if (d.docs?.[0]?.cover_i) return `https://covers.openlibrary.org/b/id/${d.docs[0].cover_i}-M.jpg`;
  } catch { /* fall through */ }
  try {
    const d = await json(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`intitle:${book.title}`)}&maxResults=1`);
    const thumb = d.items?.[0]?.volumeInfo?.imageLinks?.thumbnail;
    if (thumb) return thumb.replace('http://', 'https://').replace('zoom=1', 'zoom=2');
  } catch { /* no cover */ }
  return null;
}

const covers = {};
for (const book of BOOKS) {
  covers[book.vol] = await resolve(book);
  console.log(covers[book.vol] ? '✓' : '–', book.vol, book.title);
  await sleep(400);
}

await writeFile(new URL('../src/data/bookCovers.json', import.meta.url), JSON.stringify(covers, null, 2) + '\n');
console.log(`${Object.values(covers).filter(Boolean).length} of ${BOOKS.length} covers found`);
