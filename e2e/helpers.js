import { readFileSync } from 'node:fs';

/** Every static path in the router, plus one Father profile. */
export const ROUTES = [
  ...[...readFileSync(new URL('../src/router/routes.jsx', import.meta.url), 'utf8')
    .matchAll(/path: '([^']+)'/g)]
    .map(m => m[1])
    // /ask only redirects to the home page
    .filter(p => p !== '*' && p !== '/ask' && !p.includes(':')),
  '/fathers/athanasius',
];

export const ANSWER = 'Theosis is sharing by grace in what Christ is by nature.';

/**
 * Answers /api/ask-father with a canned AG-UI event stream: the dev server has
 * no API, and the tests should not depend on a live model.
 */
export async function mockAskFather(page) {
  const events = [
    { type: 'RUN_STARTED' },
    { type: 'STEP_STARTED', stepName: 'Searching the Fathers…' },
    { type: 'STEP_FINISHED', stepName: 'Searching the Fathers…' },
    { type: 'TEXT_MESSAGE_CONTENT', delta: ANSWER },
    { type: 'TEXT_MESSAGE_END' },
    {
      type: 'CUSTOM',
      name: 'references',
      value: {
        citations: [{
          fatherId: 'athanasius',
          name: 'Saint Athanasius the Apostolic',
          work: 'On the Incarnation, §54',
          quote: 'He, indeed, assumed humanity that we might become God.',
        }],
        scripture: ['2 Peter 1:4'],
        suggestedFollowUps: ['How does the Eucharist relate to our union with God?'],
      },
    },
    { type: 'RUN_FINISHED' },
  ];
  await page.route('**/api/ask-father', route => route.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    body: events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''),
  }));
}

/** Starts the page in the given theme, as a returning visitor would have it. */
export const useTheme = (page, theme) =>
  page.addInitScript(t => localStorage.setItem('cf-theme', t), theme);
