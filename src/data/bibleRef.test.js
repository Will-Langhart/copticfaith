import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRef, chaptersOf, selectVerses, splitRefs } from './bibleRef.js';

const ranges = ref => parseRef(ref)?.ranges;

test('reads a verse, a range, and a range across chapters', () => {
  assert.deepEqual(ranges('John 3:16'), [{ from: [3, 16], to: [3, 16] }]);
  assert.deepEqual(ranges('Luke 1:26-38'), [{ from: [1, 26], to: [1, 38] }]);
  assert.deepEqual(ranges('Acts 12:25-13:5'), [{ from: [12, 25], to: [13, 5] }]);
  assert.equal(parseRef('1 John 1:5-2:2').book.id, '1JN');
});

test('reads comma lists, whole chapters, and dashes the model writes', () => {
  assert.deepEqual(ranges('John 1:1, 14'), [{ from: [1, 1], to: [1, 1] }, { from: [1, 14], to: [1, 14] }]);
  assert.deepEqual(ranges('Romans 6:3–4'), [{ from: [6, 3], to: [6, 4] }]);
  assert.deepEqual(ranges('Psalm 23'), [{ from: [23, null], to: [23, null] }]);
  assert.deepEqual(chaptersOf(parseRef('Acts 6:8-7:2')), [6, 7]);
});

test('knows the deuterocanon and Psalm 151', () => {
  assert.equal(parseRef('Wisdom 3:1').book.id, 'WIS');
  assert.equal(parseRef('Tobit 1:1').book.dc, true);
  const ps = parseRef('Psalm 151:1-3');
  assert.equal(ps.book.id, 'PS2');
  assert.deepEqual(ps.ranges, [{ from: [1, 1], to: [1, 3] }]);
  assert.equal(ps.label, 'Psalm 151:1-3');
});

test('gives a label in the book’s own name', () => {
  assert.equal(parseRef('psalms 51:1 - 4').label, 'Psalms 51:1-4');
  assert.equal(parseRef('1 corinthians 13:4-7').label, '1 Corinthians 13:4-7');
  assert.equal(parseRef('Revelations 21:1').label, 'Revelation 21:1');
});

test('turns away what it cannot read', () => {
  for (const bad of ['', 'John', 'Hezekiah 1:1', 'John 3:16-14', 'John three', 'John 3:16; drop table']) {
    assert.equal(parseRef(bad), null, bad);
  }
});

test('picks the verses out of the chapters, footnote marks and all', () => {
  const ch = n => [
    { type: 'heading', content: ['A heading'] },
    ...[1, 2, 3].map(v => ({ type: 'verse', number: v, content: [{ text: `${n}.${v} a` }, { noteId: 1 }, `b ` ] })),
  ];
  const verses = selectVerses(parseRef('Acts 1:3-2:1'), { 1: ch(1), 2: ch(2) });
  assert.deepEqual(verses, [
    { chapter: 1, verse: 3, text: '1.3 a b' },
    { chapter: 2, verse: 1, text: '2.1 a b' },
  ]);
  assert.deepEqual(selectVerses(parseRef('John 1:9'), { 1: ch(1) }), []);

  const poem = [{ type: 'verse', number: 1, content: [
    { text: 'I was small among my brothers,', poem: 1 }, { text: 'and youngest', poem: 2 }, { noteId: 3 }, { text: '.' },
  ] }];
  assert.equal(selectVerses(parseRef('Psalm 151:1'), { 1: poem })[0].text, 'I was small among my brothers, and youngest.');
});

test('finds the references in an answer’s prose', () => {
  assert.deepEqual(splitRefs('As Paul writes in Romans 6:3-4, we are buried with Him.'),
    ['As Paul writes in ', { ref: 'Romans 6:3-4' }, ', we are buried with Him.']);
  assert.deepEqual(splitRefs('See 1 John 1:5–2:2 and John 1:1, 14.'),
    ['See ', { ref: '1 John 1:5–2:2' }, ' and ', { ref: 'John 1:1, 14' }, '.']);
  // A comma before another book ends the reference
  assert.deepEqual(splitRefs('Romans 6:4, 2 Corinthians 5:17'),
    [{ ref: 'Romans 6:4' }, ', ', { ref: '2 Corinthians 5:17' }]);
  // Chapters alone, unknown books, and plain numbers are left as prose
  assert.deepEqual(splitRefs('In John 3 and Hezekiah 2:1 at 10:30.'), ['In John 3 and Hezekiah 2:1 at 10:30.']);
  assert.deepEqual(splitRefs('Wisdom 3:1'), [{ ref: 'Wisdom 3:1' }]);
});
