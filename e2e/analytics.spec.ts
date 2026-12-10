import { expect, test, type Request } from '@playwright/test';
import { sessionCookieName, signIn } from './session';

interface RecordedUmamiCall {
  website: string;
  hostname: string;
  url: string;
  name?: string;
  data?: Record<string, unknown>;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://gravatar.com/**', (route) => route.abort());
  await page.route('**/api/umami-test/collect', (route) => route.fulfill({ json: {} }));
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
  const { origin, hostname } = new URL(test.info().project.use.baseURL!);
  await page.goto('/en?oauth_code=secret-should-not-leak#private', {
    referer: `${origin}/en/exams/42/review?token=private-referrer`
  });
  expect(await page.evaluate(() => document.referrer)).toContain('/en/exams/42/review');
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
          crossOrigin: el.crossOrigin,
          referrerPolicy: el.referrerPolicy,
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
    crossOrigin: 'anonymous',
    referrerPolicy: 'no-referrer',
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

  const common = { website: '00000000-0000-4000-8000-000000000082', hostname };
  const pageviews = events.filter((entry) => !entry.name).map((entry) => entry.url);
  expect(pageviews).toContain('/en');
  expect(pageviews).toContain('/en/exams');
  expect(pageviews).toContain('/en/exams/[id]/points');
  expect(events).toContainEqual({ ...common, url: '/en' });
  for (const payload of events) {
    expect(payload.url).not.toMatch(/[?#]/);
    expect(payload).not.toHaveProperty('referrer');
    expect(payload).not.toHaveProperty('title');
  }

  expect(events).toContainEqual({
    ...common,
    url: '/en/exams/17/answer/default',
    name: 'exam_started',
    data: { subject_id: 17, mode: 'default', resumed: false, authenticated: false }
  });
  expect(events).toContainEqual({
    ...common,
    url: '/en/exams/17/answer/default',
    name: 'exam_completed',
    data: { subject_id: 17, mode: 'default', passed: true, authenticated: false }
  });

  await page.getByRole('combobox', { name: 'Language' }).selectOption('pt');
  await expect(page).toHaveURL('/pt/exams/17/points');
  const languageEvents = await page.evaluate(
    () => (window as unknown as { __umamiEvents?: RecordedUmamiCall[] }).__umamiEvents ?? []
  );
  expect(languageEvents).toContainEqual({
    ...common,
    url: '/en/exams/[id]/points',
    name: 'language_changed',
    data: { from: 'en', to: 'pt' }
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

test('preserves a consented exam start while Umami loads and limits collector request referrers', async ({
  page
}) => {
  const { origin, hostname } = new URL(test.info().project.use.baseURL!);
  const examPath = '/en/exams/17/answer/default';
  const collectorRequests: Request[] = [];
  await page.addInitScript(() => localStorage.setItem('@AntiRecurso:consent', 'analytics'));
  page.on('request', (request) => {
    if (request.url() === `${origin}/api/umami-test/collect`) collectorRequests.push(request);
  });

  let releaseScript = () => {};
  const scriptGate = new Promise<void>((resolve) => {
    releaseScript = resolve;
  });
  await page.route('**/umami/script.js', async (route) => {
    await scriptGate;
    await route.continue();
  });

  try {
    await page.goto(`${examPath}?private=secret#fragment`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('What does HTML describe?')).toBeVisible();
    expect(collectorRequests).toHaveLength(0);
  } finally {
    releaseScript();
  }

  await expect.poll(() => collectorRequests.length).toBeGreaterThanOrEqual(2);
  expect(collectorRequests.map((request) => request.postDataJSON().payload)).toContainEqual({
    website: '00000000-0000-4000-8000-000000000082',
    hostname,
    url: examPath,
    name: 'exam_started',
    data: { subject_id: 17, mode: 'default', resumed: false, authenticated: false }
  });
  for (const request of collectorRequests) {
    expect(request.method()).toBe('POST');
    expect(await request.headerValue('referer')).toBe(`${origin}/`);
  }
});

test('omits the signed-in session cookie from the tracker download and collector POST', async ({ page }) => {
  await signIn(page, 'student');
  await page.addInitScript(() => localStorage.setItem('@AntiRecurso:consent', 'analytics'));

  const session = page.waitForResponse('**/api/auth/session');
  const tracker = page.waitForRequest('**/umami/script.js');
  const collector = page.waitForRequest('**/api/umami-test/collect');
  await page.goto('/en/about');

  const sessionResponse = await session;
  expect(sessionResponse.ok()).toBe(true);
  expect(await sessionResponse.json()).toMatchObject({ user: { name: 'Practice Student' } });
  expect(Boolean((await sessionResponse.request().headerValue('cookie'))?.includes(`${sessionCookieName}=`))).toBe(true);

  const trackerRequest = await tracker;
  const collectorRequest = await collector;
  const app = new URL(page.url());
  const trackerUrl = new URL(trackerRequest.url());
  // Cookie scope ignores ports, so this fixture would send the session cookie without anonymous CORS.
  expect(trackerUrl.hostname).toBe(app.hostname);
  expect(trackerUrl.origin).not.toBe(app.origin);
  expect(trackerRequest.method()).toBe('GET');
  expect(collectorRequest.method()).toBe('POST');
  expect(await trackerRequest.headerValue('cookie')).toBeNull();
  expect(await collectorRequest.headerValue('cookie')).toBeNull();
});
