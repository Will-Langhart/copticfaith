// A passage of Scripture, in the World English Bible, from bible-api.com
export async function fetchPassage(ref) {
  if (!ref) return null;
  try {
    const encoded = encodeURIComponent(ref);
    const res = await fetch(`https://bible-api.com/${encoded}?translation=web`);
    if (!res.ok) return { ref, text: null, error: 'Could not load passage.' };
    const data = await res.json();
    return {
      ref: data.reference,
      text: data.text?.trim() ?? null,
    };
  } catch {
    return { ref, text: null, error: 'Network error.' };
  }
}
