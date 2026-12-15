import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchPassage } from '../data/bible';

const readerLang = i18n => (i18n.language?.startsWith('ar') ? 'ar' : 'en');

/** A passage in the reader's language: null until it arrives. */
export function usePassage(ref) {
  const { i18n } = useTranslation();
  const key = ref && `${readerLang(i18n)}:${ref}`;
  const [loaded, setLoaded] = useState({ key: null, passage: null });

  useEffect(() => {
    if (!ref) return;
    let live = true;
    fetchPassage(ref, readerLang(i18n)).then(passage => { if (live) setLoaded({ key, passage }); });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return loaded.key === key ? loaded.passage : null;
}
