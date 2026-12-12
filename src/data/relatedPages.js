// Words too common on this site, or in questions, to tell one page from another.
const STOP = new Set([
  'what', 'does', 'that', 'this', 'with', 'from', 'have', 'about', 'which', 'were', 'when', 'where',
  'their', 'there', 'they', 'them', 'into', 'than', 'then', 'your', 'teach', 'taught', 'mean',
  'church', 'coptic', 'orthodox', 'christian', 'christians', 'christianity', 'fathers', 'father',
  'faith', 'really', 'truly', 'understand', 'believe', 'matter', 'important', 'different',
]);

// Indexes and catalogs: they mention everything, so they are never "related"
const NOT_RELATED = new Set(['/scripture-index', '/books', '/reading-list']);

/**
 * Library pages that bear on a question, best first. A page scores by its share
 * of all the paragraphs that mention each of the question's words, so a word
 * that one page dwells on counts for more than a word found everywhere; a word
 * in the page's title counts double.
 */
export async function relatedPages(question, limit = 3) {
  const { default: records } = await import('./siteSearchIndex.json');
  const words = [...new Set(question.toLowerCase().match(/[a-z]{4,}/g) ?? [])].filter(w => !STOP.has(w));

  const pages = new Map();
  for (const word of words) {
    const hits = records.filter(r =>
      !NOT_RELATED.has(r.path) && `${r.heading} ${r.text}`.toLowerCase().includes(word)
    );
    for (const { path, pageTitle } of hits) {
      const page = pages.get(path) ?? { path, title: pageTitle, score: 0 };
      if (page.score === 0 || !page.seen?.has(word)) {
        (page.seen ??= new Set()).add(word);
        if (pageTitle.toLowerCase().includes(word)) page.score += 1;
      }
      page.score += 1 / hits.length;
      pages.set(path, page);
    }
  }

  return [...pages.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ path, title }) => ({ path, title }));
}
