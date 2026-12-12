import { test, expect } from '@playwright/test';
import { ANSWER, mockAskFather } from './helpers.js';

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

test('a question from the Explore page, or an old /ask link, opens in the chat', async ({ page }) => {
  await mockAskFather(page);
  await page.goto('/explore');
  await page.getByLabel('Your question').fill('What is theosis?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.acf-msg__answer')).toContainText(ANSWER);

  await page.goto('/ask?father=athanasius');
  await expect(page).toHaveURL(/\/\?father=athanasius$/);
  await expect(page.getByLabel('Ask one Father')).toHaveValue('athanasius');
});

test('the conversations sidebar collapses and stays collapsed', async ({ page }) => {
  await page.goto('/');
  const rail = page.getByRole('complementary', { name: 'Conversations' });
  const toggle = page.locator('.ask-main__rail-toggle');
  await expect(toggle).toBeVisible();  // the page has loaded
  if (!(await rail.isVisible())) await toggle.click();  // a phone starts with it closed
  await expect(rail).toBeVisible();
  await toggle.click();
  await expect(rail).toBeHidden();
  await page.reload();
  await expect(page.locator('.ask-welcome')).toBeVisible();
  await expect(rail).toBeHidden();
});
