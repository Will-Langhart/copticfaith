/**
 * Vercel Serverless Function — /api/bible?ref=Luke%201:26-38&lang=ar
 *
 * A passage of Scripture, from the public-domain texts at bible.helloao.org:
 * the World English Bible (with the deuterocanon and Psalm 151) in English,
 * the Van Dyck in Arabic. The Van Dyck has no deuterocanon, so those books
 * come in English whatever the language asked for.
 *
 * 200 → { ref, text, verses: [{chapter, verse, text}], translation, lang, dir }
 * 400 unreadable reference · 404 no such verses · 502 the source failed
 *
 * Scripture doesn't change, so answers are cached at the edge for a month.
 */

import { parseRef, chaptersOf, selectVerses } from '../src/data/bibleRef.js';

const SOURCE = 'https://bible.helloao.org/api';
const TRANSLATIONS = {
  en: { id: 'eng_web', name: 'World English Bible', dir: 'ltr' },
  ar: { id: 'arb_vdv', name: 'ترجمة فان دايك', dir: 'rtl' },
};
const MAX_CHAPTERS = 5;

class NotFound extends Error {}

async function fetchChapter(translation, book, chapter) {
  const res = await fetch(`${SOURCE}/${translation}/${book}/${chapter}.json`, {
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) throw new NotFound();
  if (!res.ok) throw new Error(`source answered ${res.status}`);
  return res.json();
}

function send(res, status, body, cache) {
  res.setHeader('Cache-Control', cache);
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const briefly = 'public, max-age=300, s-maxage=3600';
  const ref = String(req.query.ref ?? '').slice(0, 80);
  const parsed = parseRef(ref);
  if (!parsed) return send(res, 400, { ref, error: 'Could not read that reference.' }, briefly);

  const chapters = chaptersOf(parsed);
  if (chapters.length > MAX_CHAPTERS) {
    return send(res, 400, { ref, error: 'That passage is too long to open here.' }, briefly);
  }

  const lang = req.query.lang === 'ar' && !parsed.book.dc ? 'ar' : 'en';
  const translation = TRANSLATIONS[lang];

  let data;
  try {
    data = await Promise.all(chapters.map(c => fetchChapter(translation.id, parsed.book.id, c)));
  } catch (err) {
    if (err instanceof NotFound) return send(res, 404, { ref, error: 'No such passage.' }, briefly);
    console.error('[bible] source failed:', err.message);
    return send(res, 502, { ref, error: 'Could not load passage.' }, 'no-store');
  }

  const content = Object.fromEntries(data.map((d, i) => [chapters[i], d.chapter.content]));
  const verses = selectVerses(parsed, content);
  if (verses.length === 0) return send(res, 404, { ref, error: 'No such passage.' }, briefly);

  return send(res, 200, {
    ref: lang === 'ar' ? `${data[0].book.name} ${parsed.verses}` : parsed.label,
    text: verses.map(v => v.text).join(' '),
    verses,
    translation: translation.name,
    lang,
    dir: translation.dir,
  }, 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400');
}
