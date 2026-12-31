import { test, expect } from '@playwright/test';
import { ANSWER, PASSAGE, mockAskFather } from './helpers.js';

test('a question on the home page is answered there and kept', async ({ page }) => {
  await mockAskFather(page);
  await page.goto('/');
  await page.getByLabel('Your question').fill('What is theosis?');
  await page.getByRole('button', { name: 'Send question' }).click();

  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);
  // The citation shows in the sources panel on wide screens, under the answer on narrow ones
  await expect(page.locator('.acf-citation:visible')).toContainText('Athanasius');

  // The conversation survives a reload…
  await page.reload();
  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);

  // …and is the one the drawer shows on a library page
  await page.goto('/salvation');
  await page.getByRole('button', { name: 'Ask a Church Father' }).click();
  await expect(page.locator('.acf-drawer .acf-msg__answer')).toContainText(ANSWER);
});

test('the drawer answers a suggested question', async ({ page }) => {
  await mockAskFather(page);
  await page.goto('/baptism');
  await page.getByRole('button', { name: 'Ask a Church Father' }).click();
  await expect(page.locator('.acf-context-pill')).toContainText('Holy Baptism');
  await page.locator('.acf-suggestion').first().click();
  await expect(page.locator('.acf-drawer .acf-msg__answer')).toContainText(ANSWER);
});

test('an unverified fallback answer says citations were not checked', async ({ page }) => {
  const events = [
    { type: 'RUN_STARTED' },
    { type: 'STEP_STARTED', stepName: 'Answering without verified citations…' },
    { type: 'TEXT_MESSAGE_CONTENT', delta: ANSWER },
    { type: 'TEXT_MESSAGE_END' },
    {
      type: 'CUSTOM',
      name: 'references',
      value: {
        citations: [],
        sources: [],
        scripture: ['2 Peter 1:4'],
        suggestedFollowUps: [],
        unverified: true,
      },
    },
    { type: 'RUN_FINISHED' },
  ];
  await page.route('**/api/ask-father', route => route.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    body: events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''),
  }));
  await page.goto('/');
  await page.getByLabel('Your question').fill('What is theosis?');
  await page.getByRole('button', { name: 'Send question' }).click();

  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);
  await expect(page.locator('.acf-msg__unverified')).toContainText('were not matched to the Fathers');
  await expect(page.locator('.acf-citation')).toHaveCount(0);
});

test('a failed answer offers a retry', async ({ page }) => {
  await page.route('**/api/ask-father', route => route.fulfill({ status: 500, json: {} }));
  await page.goto('/');
  await page.locator('.acf-suggestion').first().click();
  await expect(page.locator('.acf-msg--error')).toContainText('Something went wrong');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('search finds a word from a library page and opens that page', async ({ page }) => {
  await page.goto('/glossary');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('searchbox', { name: 'Search' }).fill('theosis');
  const result = page.locator('.search-result__btn').first();
  await expect(result).toHaveAttribute('href', /^\/salvation/);
  await result.click();
  await expect(page).toHaveTitle(/Salvation/);
});

test("the essay's old section links lead to its new address", async ({ page }) => {
  await page.goto('/#eucharist');
  await expect(page).toHaveURL(/\/the-ancient-faith#/);
  await expect(page.locator('#eucharist')).toBeInViewport({ timeout: 15000 });
});

test("the Explore page's question of the day, or an old /ask link, opens in the chat", async ({ page }) => {
  await mockAskFather(page);
  await page.goto('/explore');
  await page.locator('.home-card--ask').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);

  await page.goto('/ask?father=athanasius');
  await expect(page).toHaveURL(/\/\?father=athanasius$/);
  await expect(page.locator('.ask-focus')).toContainText('Athanasius');
});

test('the conversations sidebar collapses and stays collapsed', async ({ page, isMobile }) => {
  await page.goto('/');
  const list = page.getByLabel('Ask one Father', { exact: true });
  if (isMobile) {
    // A phone starts with it closed, behind a toggle above the thread
    await page.getByRole('button', { name: 'Conversations' }).click();
  }
  await expect(list).toBeVisible();
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(list).toBeHidden();
  if (!isMobile) {
    // Collapsed on a wide screen, a strip keeps expand and new-conversation buttons
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New conversation' })).toBeVisible();
  }
  await page.reload();
  await expect(page.locator('.ask-welcome')).toBeVisible();
  await expect(list).toBeHidden();
  if (!isMobile) {
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect(list).toBeVisible();
  }
});

test("the welcome offers today's question and a Father to ask", async ({ page }) => {
  await mockAskFather(page);
  await page.goto('/');
  await expect(page.locator('.ask-today__question')).toHaveText(/\?$/);

  // Choosing a Father puts him above the thread; the button beside him undoes it
  await page.getByRole('group', { name: 'Or ask one Father' }).getByRole('button', { name: 'Athanasius' }).click();
  await expect(page.locator('.ask-focus')).toContainText('Athanasius');
  await expect(page.locator('.ask-welcome__title')).toHaveText(/Athanasius/);
  await page.getByRole('button', { name: 'Ask all the Fathers' }).click();
  await expect(page.locator('.ask-focus')).toBeHidden();

  // Today's question is asked like any other
  await page.locator('.ask-today').click();
  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);
});

test('the welcome shows today in the Church, the Fathers, and how an answer reads', async ({ page }) => {
  await page.goto('/');
  const day = page.getByRole('region', { name: 'Today in the Church' });
  await expect(day.getByRole('link', { name: /Today's Gospel/ })).toHaveAttribute('href', '/daily-readings');
  await expect(day.getByRole('link', { name: /Commemorated today|Next feast/ })).toHaveAttribute('href', '/saints-calendar');

  await expect(page.locator('.father-picker__dates').first()).toHaveText(/\d/);
  await expect(page.locator('.ask-welcome__more')).toHaveAttribute('href', '/fathers');

  const sample = page.getByRole('region', { name: 'How an answer reads' });
  await expect(sample.locator('.ask-sample__cite')).toHaveCount(2);
  await expect(sample.locator('.acf-passage')).toHaveCount(2);
  await expect(sample.getByRole('link', { name: 'Read it in context →' }).first()).toHaveAttribute('href', '/salvation');
});

test('the Explore page leads with the library and sends questions to the chat', async ({ page }) => {
  await page.goto('/explore');
  await expect(page.locator('.home-library__card')).toHaveCount(9);
  await page.getByRole('link', { name: 'Ask the Fathers a question' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByLabel('Your question')).toBeVisible();
});

test('a finished answer can be copied and rated', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockAskFather(page);
  await page.goto('/');
  await page.getByLabel('Your question').fill('What is theosis?');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);

  const actions = page.getByRole('group', { name: 'Answer actions' });
  await actions.getByRole('button', { name: 'Copy' }).click();
  await expect(actions.getByRole('button', { name: 'Copied' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(ANSWER);
  expect(copied).toContain('Athanasius');

  await actions.getByRole('button', { name: 'Helpful', exact: true }).click();
  await expect(actions.getByRole('button', { name: 'Helpful', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(actions.getByText('Thank you')).toBeVisible();
});

test('the question box counts down near its limit', async ({ page }) => {
  await page.goto('/');
  const box = page.getByLabel('Your question');
  await box.fill('a'.repeat(350));
  await expect(page.locator('.ask-composer__count')).toBeHidden();
  await box.fill('a'.repeat(420));
  await expect(page.locator('.ask-composer__count')).toHaveText('420 / 500');
});

test('a tagged sentence leads to the passage it draws on, and Scripture opens', async ({ page }) => {
  await mockAskFather(page);
  await page.route('**/api/bible?**', route => route.fulfill({
    json: { ref: '2 Peter 1:4', text: 'that through these you may become partakers of the divine nature', translation: 'World English Bible', lang: 'en', dir: 'ltr' },
  }));
  await page.goto('/');
  await page.getByLabel('Your question').fill('What is theosis?');
  await page.getByRole('button', { name: 'Send question' }).click();

  // The tag, split across two deltas, shows as one numbered button, never as text
  const answer = page.locator('.acf-msg__answer');
  await expect(answer).toContainText(ANSWER);
  await expect(answer).not.toContainText('[S');
  await answer.getByRole('button', { name: 'Passage 1' }).click();

  const card = page.locator('.acf-passage:visible');
  await expect(card).toHaveClass(/acf-passage--flash/);
  await expect(card).toContainText(PASSAGE.title);
  await expect(card.getByRole('link', { name: 'Read it in context' })).toHaveAttribute('href', PASSAGE.href);
  await card.getByRole('button', { name: 'Show the whole passage' }).click();
  await expect(card.getByRole('button', { name: 'Show less' })).toBeVisible();

  await page.locator('button.acf-msg__scripture-ref:visible').click();
  await expect(page.locator('.acf-scripture:visible')).toContainText('partakers of the divine nature');
});

/** Answers /api/bible with the passage asked for: `count` numbered verses. */
function mockBible(page, count = 13) {
  const asked = [];
  page.route('**/api/bible?**', route => {
    const ref = new URL(route.request().url()).searchParams.get('ref');
    asked.push(ref);
    const verses = Array.from({ length: count }, (_, i) => ({ chapter: 1, verse: i + 1, text: `Verse ${i + 1} of ${ref}.` }));
    return route.fulfill({
      json: { ref, text: verses.map(v => v.text).join(' '), verses, translation: 'World English Bible', lang: 'en', dir: 'ltr' },
    });
  });
  return asked;
}

test('the welcome reads today’s Gospel, and asks the Fathers about it', async ({ page }) => {
  await mockAskFather(page);
  mockBible(page);
  await page.goto('/');

  const gospel = page.locator('.ask-gospel');
  await expect(gospel.getByRole('link', { name: /Today's Gospel/ })).toHaveAttribute('href', '/daily-readings');
  await expect(gospel.locator('.ask-gospel__text')).toContainText('Verse 3 of');
  await expect(gospel.locator('.ask-gospel__text')).not.toContainText('Verse 4 of');
  await gospel.getByRole('button', { name: 'Read all 13 verses' }).click();
  await expect(gospel.locator('.ask-gospel__text')).toContainText('Verse 13 of');
  await expect(gospel).toContainText('World English Bible');

  await gospel.getByRole('button', { name: 'Ask the Fathers about this passage' }).click();
  await expect(page.locator('.acf-msg--user')).toContainText("How do the Fathers read today's Gospel");
  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);
});

test('Scripture is fetched as the references arrive, and opens from the answer’s own words', async ({ page }) => {
  const asked = mockBible(page, 2);
  const prose = 'We are buried with Him, as Romans 6:4 says.';
  const events = [
    { type: 'RUN_STARTED' },
    { type: 'TEXT_MESSAGE_CONTENT', delta: prose },
    { type: 'TEXT_MESSAGE_END' },
    { type: 'CUSTOM', name: 'references', value: { citations: [], sources: [], scripture: ['2 Peter 1:4'], suggestedFollowUps: [] } },
    { type: 'RUN_FINISHED' },
  ];
  await page.route('**/api/ask-father', route => route.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    body: events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''),
  }));
  await page.goto('/');
  await page.getByLabel('Your question').fill('What is baptism?');
  await page.getByRole('button', { name: 'Send question' }).click();

  // Fetched before anyone taps it
  await expect.poll(() => asked).toContain('2 Peter 1:4');

  const answer = page.locator('.acf-msg__answer');
  await answer.getByRole('button', { name: 'Romans 6:4' }).click();
  await expect(answer.locator('.acf-scripture')).toContainText('Verse 1 of Romans 6:4.');
  await expect(answer.locator('.acf-scripture')).toContainText('World English Bible');
});

test('in Arabic, an English answer still reads left to right, and an Arabic question right to left', async ({ page }) => {
  await mockAskFather(page);
  await page.addInitScript(() => localStorage.setItem('cf-lang', 'ar'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  await page.getByLabel('Your question').fill('ما هو التأله؟');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);

  const direction = locator => locator.evaluate(el => getComputedStyle(el).direction);
  expect(await direction(page.locator('.acf-msg__answer > p'))).toBe('ltr');
  expect(await direction(page.locator('.acf-msg__followup').first())).toBe('ltr');
  expect(await direction(page.locator('.acf-passage:visible'))).toBe('ltr');
  expect(await direction(page.locator('.acf-msg--user .acf-msg__text'))).toBe('rtl');
});
