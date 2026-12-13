import { test, expect } from '@playwright/test';
import { ROUTES, useTheme } from './helpers.js';

for (const path of ROUTES) {
  test(`${path} renders cleanly`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => {
      // Failed third-party fetches (book covers, Bible passages) are not page bugs
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
    });

    await page.goto(path);
    await expect(page.locator('h1')).toHaveCount(1);
    if (path !== '/') await expect(page).not.toHaveTitle('The Ancient Faith | Coptic Orthodoxy');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'page scrolls sideways').toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test('an unknown address shows the not-found page', async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page).toHaveTitle(/Page Not Found/);
});

// Light theme once left dark cards under dark text on these pages.
const luminance = color => {
  const [r, g, b] = color.match(/[\d.]+/g).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

for (const [path, card] of [['/daily-readings', '.dr-nav'], ['/saints-calendar', '.sc-months__btn']]) {
  test(`${path} is readable in the light theme`, async ({ page }) => {
    await useTheme(page, 'light');
    await page.goto(path);
    const el = page.locator(card).first();
    await expect(el).toBeVisible();
    const { background, color } = await el.evaluate(node => {
      const s = getComputedStyle(node);
      return { background: s.backgroundColor, color: s.color };
    });
    expect(luminance(background) - luminance(color), 'text should be darker than its card').toBeGreaterThan(0.4);
  });
}

test('the Explore hero keeps light text on its dark icon in the light theme', async ({ page }) => {
  await useTheme(page, 'light');
  await page.goto('/explore');
  const color = await page.locator('.home-hero__title').evaluate(node => getComputedStyle(node).color);
  expect(luminance(color)).toBeGreaterThan(0.8);
});

test('the Books page looks up no covers in the browser', async ({ page }) => {
  const lookups = [];
  page.on('request', r => {
    if (/googleapis\.com\/books|openlibrary\.org\/search/.test(r.url())) lookups.push(r.url());
  });
  await page.goto('/books');
  await expect(page.locator('.pps-card').first()).toBeVisible();
  await page.waitForTimeout(1000);
  expect(lookups).toEqual([]);
});

test('a Father card links to the full profile, and a click opens its summary here', async ({ page }) => {
  await page.goto('/fathers');
  const card = page.locator('a.father-card[href="/fathers/athanasius"]');
  await card.click();
  await expect(page).toHaveURL(/\/fathers$/);
  await expect(card).toHaveAttribute('aria-expanded', 'true');
  await page.locator('.father-detail__profile-link').click();
  await expect(page).toHaveURL(/\/fathers\/athanasius$/);
});
