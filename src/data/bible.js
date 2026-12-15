// A passage of Scripture from /api/bible: the World English Bible, or the Van Dyck in Arabic.
// Each passage is fetched once per language and shared by everything that shows it;
// one that failed is fetched afresh next time.
const passages = new Map();

async function load(ref, lang) {
  try {
    const params = new URLSearchParams({ ref, lang });
    // The iOS app is served from capacitor://localhost, so it needs an absolute API URL
    const res = await fetch(`${import.meta.env.VITE_API_BASE ?? ''}/api/bible?${params}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.text) return { ref, text: null, error: data.error ?? 'Could not load passage.' };
    return data;
  } catch {
    return { ref, text: null, error: 'Network error.' };
  }
}

export function fetchPassage(ref, lang = 'en') {
  if (!ref) return Promise.resolve(null);
  const language = lang.startsWith('ar') ? 'ar' : 'en';
  const key = `${language}:${ref}`;
  if (!passages.has(key)) {
    const passage = load(ref, language);
    passages.set(key, passage);
    passage.then(p => { if (!p.text) passages.delete(key); });
  }
  return passages.get(key);
}

/** Start fetching passages a reader is likely to open next. */
export function prefetchPassages(refs, lang) {
  if (Array.isArray(refs)) for (const ref of refs) fetchPassage(ref, lang);
}
