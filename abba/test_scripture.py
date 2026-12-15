"""Tests for scripture.py and how the graph presents its passages.

    cd abba && .venv/bin/python -m unittest test_scripture
"""
import asyncio
import unittest
from unittest import mock

import scripture
from scripture import Passage


def chapter(book_name: str, verses: dict) -> dict:
    """A chapter as bible.helloao.org serves it."""
    return {
        "book": {"commonName": book_name},
        "chapter": {"content": [
            {"type": "heading", "content": ["A heading"]},
            *({"type": "verse", "number": n, "content": c} for n, c in verses.items()),
        ]},
    }


ROMANS_6 = chapter("Romans", {
    2: ["May it never be!"],
    3: [{"text": "Or don’t you know that all of us who were baptized into Christ Jesus"}, {"noteId": 1},
        {"text": "were baptized into his death?"}],
    4: ["We were buried therefore with him through baptism into death"],
    5: ["For if we have become united with him"],
})


class VerseText(unittest.TestCase):
    def test_runs_poetry_and_footnote_marks(self):
        self.assertEqual(
            scripture.verse_text([{"text": "I was small among my brothers,", "poem": 1},
                                  {"text": "and youngest", "poem": 2}, {"noteId": 3}, {"text": "."}]),
            "I was small among my brothers, and youngest.",
        )


class Select(unittest.TestCase):
    def test_takes_the_verses_named(self):
        verses = scripture.select(ROMANS_6, Passage(book="ROM", chapter=6, first_verse=3, last_verse=4))
        self.assertEqual([n for n, _ in verses], [3, 4])
        self.assertIn("baptized into Christ Jesus were baptized", verses[0][1])

    def test_caps_a_long_passage(self):
        long = chapter("John", {n: [f"v{n}"] for n in range(1, 30)})
        verses = scripture.select(long, Passage(book="JHN", chapter=1, first_verse=1, last_verse=29))
        self.assertEqual(len(verses), scripture.MAX_VERSES)

    def test_a_backwards_range_is_one_verse(self):
        verses = scripture.select(ROMANS_6, Passage(book="ROM", chapter=6, first_verse=4, last_verse=2))
        self.assertEqual([n for n, _ in verses], [4])


class Label(unittest.TestCase):
    def test_labels(self):
        p = Passage(book="ROM", chapter=6, first_verse=3, last_verse=4)
        self.assertEqual(scripture.label("Romans", p, [(3, ""), (4, "")]), "Romans 6:3-4")
        self.assertEqual(scripture.label("Psalms", Passage(book="PSA", chapter=23, first_verse=1, last_verse=1),
                                         [(1, "")]), "Psalm 23:1")


class Fetch(unittest.TestCase):
    def run_fetch(self, passages, chapters):
        async def fake(_client, book, number):
            got = chapters[(book, number)]
            if isinstance(got, Exception):
                raise got
            return got
        with mock.patch.object(scripture, "_chapter", fake):
            return asyncio.run(scripture.fetch(passages))

    def test_passages_become_sources(self):
        [src] = self.run_fetch([Passage(book="ROM", chapter=6, first_verse=3, last_verse=4)],
                               {("ROM", 6): ROMANS_6})
        self.assertEqual(src["title"], "Romans 6:3-4")
        self.assertEqual(src["type"], "bible")
        self.assertEqual(src["source"], "World English Bible")
        self.assertTrue(src["text"].startswith("Or don’t you know"))
        self.assertTrue(src["text"].endswith("into death"))

    def test_skips_failures_missing_verses_and_repeats(self):
        out = self.run_fetch(
            [Passage(book="ROM", chapter=6, first_verse=4, last_verse=4),
             Passage(book="ROM", chapter=6, first_verse=4, last_verse=4),
             Passage(book="ROM", chapter=6, first_verse=40, last_verse=41),
             Passage(book="JHN", chapter=3, first_verse=5, last_verse=5)],
            {("ROM", 6): ROMANS_6, ("JHN", 3): RuntimeError("source down")},
        )
        self.assertEqual([s["title"] for s in out], ["Romans 6:4"])


class Graph(unittest.TestCase):
    def test_scripture_is_offered_as_scripture_not_by_relevance(self):
        import graph
        block = graph._context_block([
            {"type": "glossary", "title": "Theosis", "text": "Union with God.", "score": 0.9},
            {"type": "bible", "title": "2 Peter 1:4", "subject_name": "2 Peter 1:4",
             "source": "World English Bible", "text": "partakers of the divine nature", "score": 0.0},
        ])
        self.assertIn("[S2] 2 Peter 1:4 (HOLY SCRIPTURE — World English Bible):", block)
        self.assertNotIn("relevance 0.00", block)

    def test_only_real_references_become_scripture_chips(self):
        import graph
        for ref in ["John 3:5", "1 Corinthians 13:4-7", "Romans 6:3–4", "Song of Solomon 2:1", "Exodus 12",
                    "Acts 12:25-13:5", "John 1:1, 14"]:
            self.assertTrue(graph._looks_like_ref(ref), ref)
        for ref in ["Council of Chalcedon (451 AD)", "Ephesus II (449 AD)", "St Athanasius 3", "Romans"]:
            self.assertFalse(graph._looks_like_ref(ref), ref)

    def test_a_failed_lookup_gives_no_scripture(self):
        import graph
        with mock.patch.object(scripture, "pick", side_effect=RuntimeError("model down")):
            self.assertEqual(asyncio.run(graph._scripture("What is baptism?")), [])


if __name__ == "__main__":
    unittest.main()
