/**
 * Scripture references, read into the book and verses they name, and those
 * verses picked out of a chapter as bible.helloao.org serves it. Shared by
 * the /api/bible proxy and its tests.
 */

// [id, names…]: the id is the book's USFM code; `dc` marks the deuterocanon,
// which the Arabic Van Dyck does not carry.
const BOOKS = [
  ['GEN', 'Genesis'], ['EXO', 'Exodus'], ['LEV', 'Leviticus'], ['NUM', 'Numbers'],
  ['DEU', 'Deuteronomy'], ['JOS', 'Joshua'], ['JDG', 'Judges'], ['RUT', 'Ruth'],
  ['1SA', '1 Samuel'], ['2SA', '2 Samuel'], ['1KI', '1 Kings'], ['2KI', '2 Kings'],
  ['1CH', '1 Chronicles'], ['2CH', '2 Chronicles'], ['EZR', 'Ezra'], ['NEH', 'Nehemiah'],
  ['EST', 'Esther'], ['JOB', 'Job'], ['PSA', 'Psalms', 'Psalm'], ['PRO', 'Proverbs'],
  ['ECC', 'Ecclesiastes'], ['SNG', 'Song of Solomon', 'Song of Songs'], ['ISA', 'Isaiah'],
  ['JER', 'Jeremiah'], ['LAM', 'Lamentations'], ['EZK', 'Ezekiel'], ['DAN', 'Daniel'],
  ['HOS', 'Hosea'], ['JOL', 'Joel'], ['AMO', 'Amos'], ['OBA', 'Obadiah'], ['JON', 'Jonah'],
  ['MIC', 'Micah'], ['NAM', 'Nahum'], ['HAB', 'Habakkuk'], ['ZEP', 'Zephaniah'],
  ['HAG', 'Haggai'], ['ZEC', 'Zechariah'], ['MAL', 'Malachi'],
  ['MAT', 'Matthew'], ['MRK', 'Mark'], ['LUK', 'Luke'], ['JHN', 'John'],
  ['ACT', 'Acts', 'Acts of the Apostles'], ['ROM', 'Romans'], ['1CO', '1 Corinthians'],
  ['2CO', '2 Corinthians'], ['GAL', 'Galatians'], ['EPH', 'Ephesians'], ['PHP', 'Philippians'],
  ['COL', 'Colossians'], ['1TH', '1 Thessalonians'], ['2TH', '2 Thessalonians'],
  ['1TI', '1 Timothy'], ['2TI', '2 Timothy'], ['TIT', 'Titus'], ['PHM', 'Philemon'],
  ['HEB', 'Hebrews'], ['JAS', 'James'], ['1PE', '1 Peter'], ['2PE', '2 Peter'],
  ['1JN', '1 John'], ['2JN', '2 John'], ['3JN', '3 John'], ['JUD', 'Jude'],
  ['REV', 'Revelation', 'Revelations'],
].map(([id, ...names]) => ({ id, name: names[0], names }));

const DEUTEROCANON = [
  ['TOB', 'Tobit'], ['JDT', 'Judith'], ['WIS', 'Wisdom of Solomon', 'Wisdom'],
  ['SIR', 'Sirach', 'Ecclesiasticus'], ['BAR', 'Baruch'],
  ['1MA', '1 Maccabees'], ['2MA', '2 Maccabees'],
].map(([id, ...names]) => ({ id, name: names[0], names, dc: true }));

const byName = new Map();
for (const book of [...BOOKS, ...DEUTEROCANON]) {
  for (const name of book.names) byName.set(name.toLowerCase(), book);
}

// Psalm 151 is a book of its own in the WEB
const PSALM_151 = { id: 'PS2', name: 'Psalm', dc: true };

/**
 * "Acts 12:25-13:5" → { book, ranges: [{ from: [12, 25], to: [13, 5] }], label }.
 * A range's verse is null for a whole chapter. Takes ranges and comma lists
 * within a reference ("John 1:1, 14"; "Romans 6:3-4, 8"). Null if unreadable.
 */
export function parseRef(ref) {
  const m = String(ref ?? '').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
    .match(/^((?:[123] ?)?[a-z][a-z .]*?)\.? (\d.*)$/i);
  if (!m) return null;
  let book = byName.get(m[1].replace(/\./g, '').replace(/^([123]) ?/, '$1 ').toLowerCase());
  if (!book) return null;

  const ranges = [];
  let chapter = null;
  for (const part of m[2].replace(/\s/g, '').split(',')) {
    const r = part.match(/^(?:(\d+):)?(\d+)(?:-(?:(\d+):)?(\d+))?$/);
    if (!r) return null;
    const [, c1, a, c2, b] = r.map(n => n && Number(n));
    if (c1 != null || chapter == null) {
      // "3:16" names a chapter and verse; a bare first number ("Psalm 23", "Psalm 23-24") names chapters
      if (c1 == null) {
        if (c2 != null) return null;
        ranges.push({ from: [a, null], to: [b ?? a, null] });
        continue;
      }
      chapter = c1;
    }
    ranges.push({ from: [chapter, a], to: [c2 ?? chapter, b ?? a] });
    if (c2 != null) chapter = c2;
  }
  for (const { from, to } of ranges) {
    if (from[0] < 1 || to[0] < from[0] || (to[0] === from[0] && to[1] < from[1])) return null;
  }

  const verses = m[2].replace(/\s*,\s*/g, ', ').replace(/\s*-\s*/g, '-');
  if (book.id === 'PSA' && ranges.every(r => r.from[0] === 151 && r.to[0] === 151)) {
    book = PSALM_151;
    for (const r of ranges) r.from[0] = r.to[0] = 1;
  }
  return { book, ranges, verses, label: `${book.name} ${verses}` };
}

// A book's name, then chapter:verse, with a range or a comma list after it.
// A comma takes a number only when no book follows ("6:4, 2 Corinthians 5:17").
const NAMES = [...byName.keys()].sort((a, b) => b.length - a.length)
  .map(n => n.replace(/ /g, '\\s'));
const REF_IN_PROSE = new RegExp(
  `\\b(?:${NAMES.join('|')})\\s\\d+:\\d+(?:\\s?[-–—]\\s?\\d+(?::\\d+)?)?(?:,\\s?\\d+(?:[-–]\\d+)?(?![\\d:]|\\s?[A-Za-z]))*`,
  'gi'
);

/**
 * Prose split around the Scripture references in it: strings, and
 * { ref } for each reference that reads as one ("as in Romans 6:4, …").
 */
export function splitRefs(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(REF_IN_PROSE)) {
    if (!parseRef(m[0])) continue;
    out.push(text.slice(last, m.index), { ref: m[0] });
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter(piece => piece !== '');
}

/** The chapters a parsed reference spans, in order. */
export function chaptersOf({ ranges }) {
  const chapters = new Set();
  for (const { from, to } of ranges) for (let c = from[0]; c <= to[0]; c++) chapters.add(c);
  return [...chapters];
}

// A verse's content: strings, or {text} runs between footnote marks ({noteId});
// in poetry each line is a run of its own ({text, poem}). A mark stands where
// a space was, so it becomes one, unless punctuation follows.
const verseText = content => content
  .map(item => (typeof item === 'string' ? item : item.text != null ? ` ${item.text}` : ' '))
  .join('').replace(/\s+/g, ' ').replace(/ ([,.;:!?’”)])/g, '$1').trim();

/**
 * The verses a parsed reference names, from its chapters' content keyed by
 * chapter number: [{ chapter, verse, text }].
 */
export function selectVerses({ ranges }, chapters) {
  const out = [];
  const seen = new Set();
  for (const { from, to } of ranges) {
    for (let c = from[0]; c <= to[0]; c++) {
      for (const item of chapters[c] ?? []) {
        if (item.type !== 'verse') continue;
        const v = item.number;
        if (c === from[0] && from[1] != null && v < from[1]) continue;
        if (c === to[0] && to[1] != null && v > to[1]) continue;
        if (seen.has(`${c}:${v}`)) continue;
        seen.add(`${c}:${v}`);
        out.push({ chapter: c, verse: v, text: verseText(item.content) });
      }
    }
  }
  return out;
}
