import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { Analytics } from '@vercel/analytics/react';
import { ThemeProvider } from './context/ThemeContext';
import i18n from './i18n/index';
import { routes, preloadPage } from './router/routes';
import './index.css';
import './App.css';
import './styles/themes.css';
import './styles/print.css';

const router = createBrowserRouter(routes);

// The page arrives prerendered (scripts/prerender.mjs). Load its code first so
// React swaps in the live page directly, with no loading spinner in between.
preloadPage(window.location.pathname).finally(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <Analytics />
        </ThemeProvider>
      </I18nextProvider>
    </StrictMode>,
  );
});
