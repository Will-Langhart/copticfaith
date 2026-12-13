// Renders a page to HTML in Node, for scripts/prerender.mjs. Search engines,
// AI crawlers and link previews then read each page's real content and tags
// without running JavaScript.
/* eslint-disable react-refresh/only-export-components -- runs only in Node, never hot-reloaded */
import { StrictMode } from 'react';
import { prerenderToNodeStream } from 'react-dom/static';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { ThemeProvider } from './context/ThemeContext';
import i18n from './i18n/index';
import { routes } from './router/routes';
import { SITE } from './data/seoMeta';

export { resolveMeta, SITE } from './data/seoMeta';
export { structuredData } from './data/structuredData';

const handler = createStaticHandler(routes);

/** The HTML for the page at this path, with every lazy-loaded page resolved. */
export async function render(path) {
  const context = await handler.query(new Request(`${SITE.baseUrl}${path}`));
  if (context instanceof Response) throw new Error(`${path} redirects; it has no page to prerender`);
  const router = createStaticRouter(handler.dataRoutes, context);

  const errors = [];
  const { prelude } = await prerenderToNodeStream(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <StaticRouterProvider router={router} context={context} hydrate={false} />
        </ThemeProvider>
      </I18nextProvider>
    </StrictMode>,
    // A component that throws would otherwise ship its loading fallback
    { onError: error => { errors.push(error); } },
  );
  if (errors.length) throw new Error(`${path} failed to render`, { cause: errors[0] });
  let html = '';
  for await (const chunk of prelude) html += chunk;
  return html;
}
