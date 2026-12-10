import { expect, test } from '@playwright/test';

interface RecordedUmamiCall {
  type: 'pageview' | 'event';
  payload?: { url?: string; hostname?: string };
  name?: string;
  data?: Record<string, unknown>;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://gravatar.com/**', (route) => route.abort());
});

test('never loads analytics before consent or with legacy essential-only confirmation', async ({
  page
}) => {
  let scriptRequests = 0;
  page.on('request', (request) => {
    if (request.url().includes('/umami/script.js')) scriptRequests += 1;
  });

  await page.goto('/en');
  const banner = page.getByRole('region', { name: 'Cookies' });
  await expect(banner).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Essential only' })).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Accept analytics' })).toBeVisible();
  expect(scriptRequests).toBe(0);

  await banner.getByRole('button', { name: 'Essential only' }).click();
  await expect(banner).toHaveCount(0);
  await page.getByRole('navigation').getByRole('link', { name: 'Exams', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/exams$/);
  expect(scriptRequests).toBe(0);

  // Legacy 'yes' value must keep banner hidden without enabling analytics.
  await page.evaluate(() => localStorage.setItem('@AntiRecurso:consent', 'yes'));
  await page.goto('/en/about');
  await expect(page.getByRole('region', { name: 'Cookies' })).toHaveCount(0);
  expect(scriptRequests).toBe(0);
});

test('loads Umami after consent, tracks sanitized page views and exam events, and stops on opt-out', async ({
  page
}) => {
  await page.goto('/en?oauth_code=secret-should-not-leak');
  const banner = page.getByRole('region', { name: 'Cookies' });
  await expect(banner).toBeVisible();

  const scriptLoad = page.waitForResponse((response) =>
    response.url().includes('/umami/script.js')
  );
  await banner.getByRole('button', { name: 'Accept analytics' }).click();
  expect((await scriptLoad).ok()).toBe(true);

  const scriptAttrs = await page.evaluate(() => {
    const el = document.querySelector<HTMLScriptElement>(
      'script[data-antirecurso-analytics="umami"]'
    );
    return el
      ? {
          defer: el.defer,
          async: el.async,
          websiteId: el.dataset.websiteId,
          autoTrack: el.dataset.autoTrack,
          excludeSearch: el.dataset.excludeSearch,
          doNotTrack: el.dataset.doNotTrack
        }
      : null;
  });
  expect(scriptAttrs).toEqual({
    defer: true,
    async: true,
    websiteId: '00000000-0000-4000-8000-000000000082',
    autoTrack: 'false',
    excludeSearch: 'true',
    doNotTrack: 'true'
  });

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          ((window as unknown as { __umamiEvents?: RecordedUmamiCall[] }).__umamiEvents ?? [])
            .length
      )
    )
    .toBeGreaterThanOrEqual(1);

  // Navigate to exam, complete it, and verify sanitized pageviews + allowlisted events.
  await page.getByRole('navigation').getByRole('link', { name: 'Exams', exact: true }).click();
  const main = page.getByRole('main');
  await main.getByRole('link', { name: /Web Engineering/ }).click();
  await main.getByRole('link', { name: /Random mode/ }).click();
  await expect(main.getByText('What does HTML describe?')).toBeVisible();
  await main.getByRole('button', { name: /Hypertext/ }).click();
  await main.getByRole('button', { name: 'Finish exam' }).click();
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(page).toHaveURL('/en/exams/17/points');

  const events = await page.evaluate(
    () => (window as unknown as { __umamiEvents?: RecordedUmamiCall[] }).__umamiEvents ?? []
  );

  const pageviews = events
    .filter((entry) => entry.type === 'pageview')
    .map((entry) => entry.payload?.url);
  expect(pageviews).toContain('/en');
  expect(pageviews).toContain('/en/exams');
  expect(pageviews).toContain('/en/exams/[id]/points');
  expect(pageviews.every((url) => typeof url === 'string' && !url.includes('secret'))).toBe(true);

  expect(events).toContainEqual({
    type: 'event',
    name: 'exam_started',
    data: { subject_id: 17, mode: 'default', resumed: false, authenticated: false }
  });
  expect(events).toContainEqual({
    type: 'event',
    name: 'exam_completed',
    data: { subject_id: 17, mode: 'default', passed: true, authenticated: false }
  });

  // Revoking consent in preferences removes the script and halts further tracking.
  await page.goto('/en/preferences');
  const toggle = page.getByRole('switch', { name: 'Usage analytics' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');

  const scriptCountAfterOptOut = await page.evaluate(
    () => document.querySelectorAll('script[data-antirecurso-analytics]').length
  );
  expect(scriptCountAfterOptOut).toBe(0);

  const countBeforeNav = await page.evaluate(
    () => ((window as unknown as { __umamiEvents?: RecordedUmamiCall[] }).__umamiEvents ?? []).length
  );
  await page.getByRole('navigation').getByRole('link', { name: 'About', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/about$/);
  const countAfterNav = await page.evaluate(
    () => ((window as unknown as { __umamiEvents?: RecordedUmamiCall[] }).__umamiEvents ?? []).length
  );
  expect(countAfterNav).toBe(countBeforeNav);
});
