import { expect, test, type Locator, type Page } from '@playwright/test';
import { signIn } from './session';

const subject = 'Web Engineering';
const picker = '/en/exams/17/answer';
const question = 'What does HTML describe?';

async function pauseGaugeSweepOnStart(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener(
      'animationstart',
      (event) => {
        const target = event.target;
        if (
          event.animationName === 'indicator-fill' &&
          target instanceof SVGPathElement &&
          target.dataset.testid === 'score-indicator-progress'
        ) {
          target.dataset.initialPlayState = getComputedStyle(target).animationPlayState;
          const animation = target
            .getAnimations()
            .find(
              (entry): entry is CSSAnimation =>
                entry instanceof CSSAnimation && entry.animationName === 'indicator-fill'
            );
          animation?.pause();
        }
      },
      true
    );
  });
}

async function expectScoreGaugeContained(
  card: Locator,
  expectedResult: string,
  expectedPoints: string,
  expectedDashOffset: number,
  {
    verifyAnimation = true,
    allowLabelReflowBelowArc = false
  }: { verifyAnimation?: boolean; allowLabelReflowBelowArc?: boolean } = {}
) {
  const gauge = card.locator('.indicator-gauge');
  const progress = card.getByTestId('score-indicator-progress');
  const result = card.locator('.result');
  const valores = card.locator('.valores');

  await expect(gauge).toBeVisible();
  await expect(progress).toBeVisible();

  if (verifyAnimation) {
    await expect(progress).toHaveAttribute('data-initial-play-state', 'running');
    const sweep = await progress.evaluate((node) => {
      const style = getComputedStyle(node);
      const animation = node
        .getAnimations()
        .find(
          (entry): entry is CSSAnimation =>
            entry instanceof CSSAnimation && entry.animationName === 'indicator-fill'
        );
      if (!animation) {
        return {
          animationName: style.animationName,
          animationDuration: style.animationDuration,
          animationPlayState: style.animationPlayState,
          initialPlayState: node.dataset.initialPlayState ?? null,
          hasAnimation: false,
          startDashOffset: null,
          midDashOffset: null,
          settledDashOffset: Number.parseFloat(style.strokeDashoffset)
        };
      }
      animation.pause();
      animation.currentTime = 0;
      const startDashOffset = Number.parseFloat(getComputedStyle(node).strokeDashoffset);
      animation.currentTime = 600;
      const midDashOffset = Number.parseFloat(getComputedStyle(node).strokeDashoffset);
      animation.finish();
      const settledDashOffset = Number.parseFloat(getComputedStyle(node).strokeDashoffset);
      return {
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        animationPlayState: style.animationPlayState,
        initialPlayState: node.dataset.initialPlayState ?? null,
        hasAnimation: true,
        startDashOffset,
        midDashOffset,
        settledDashOffset
      };
    });

    expect(sweep.animationName).toBe('indicator-fill');
    expect(sweep.animationDuration).toBe('1.2s');
    expect(sweep.animationPlayState).toBe('running');
    expect(sweep.initialPlayState).toBe('running');
    expect(sweep.hasAnimation).toBe(true);
    expect(sweep.startDashOffset).toBeCloseTo(100, 1);
    expect(sweep.midDashOffset).not.toBeNull();
    expect(sweep.midDashOffset!).toBeGreaterThan(expectedDashOffset);
    expect(sweep.midDashOffset!).toBeLessThan(100);
    expect(sweep.settledDashOffset).toBeCloseTo(expectedDashOffset, 1);
  } else {
    await progress.evaluate(async (node) => {
      await Promise.all(node.getAnimations().map((animation) => animation.finished));
    });
  }

  await expect(result).toContainText(expectedResult);
  await expect(valores).toContainText(expectedPoints);

  const metrics = await card.evaluate((cardEl) => {
    const svg = cardEl.querySelector<SVGSVGElement>('.indicator-gauge');
    const trackEl = cardEl.querySelector<SVGPathElement>('[data-testid="score-indicator-track"]');
    const progressEl = cardEl.querySelector<SVGPathElement>(
      '[data-testid="score-indicator-progress"]'
    );
    const resultEl = cardEl.querySelector<HTMLElement>('.result');
    const valoresEl = cardEl.querySelector<HTMLElement>('.valores');
    if (!svg || !trackEl || !progressEl || !resultEl || !valoresEl) return null;
    const toBox = (rect: DOMRect) => ({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height
    });
    const trackStyle = getComputedStyle(trackEl);
    const progressStyle = getComputedStyle(progressEl);
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    return {
      cardBox: toBox(cardEl.getBoundingClientRect()),
      gaugeBox: toBox(svg.getBoundingClientRect()),
      trackBox: toBox(trackEl.getBoundingClientRect()),
      progressBox: toBox(progressEl.getBoundingClientRect()),
      resultBox: toBox(resultEl.getBoundingClientRect()),
      valoresBox: toBox(valoresEl.getBoundingClientRect()),
      scaleX: Math.hypot(ctm.a, ctm.b),
      scaleY: Math.hypot(ctm.c, ctm.d),
      track: {
        visibility: trackStyle.visibility,
        opacity: Number.parseFloat(trackStyle.opacity),
        stroke: trackStyle.stroke,
        strokeWidth: Number.parseFloat(trackStyle.strokeWidth),
        strokeLinecap: trackStyle.strokeLinecap,
        length: trackEl.getTotalLength()
      },
      progress: {
        visibility: progressStyle.visibility,
        opacity: Number.parseFloat(progressStyle.opacity),
        stroke: progressStyle.stroke,
        strokeWidth: Number.parseFloat(progressStyle.strokeWidth),
        strokeLinecap: progressStyle.strokeLinecap,
        strokeDashoffset: Number.parseFloat(progressStyle.strokeDashoffset),
        length: progressEl.getTotalLength()
      }
    };
  });

  expect(metrics).not.toBeNull();
  if (!metrics) return;

  const {
    cardBox,
    gaugeBox,
    trackBox,
    progressBox,
    resultBox,
    valoresBox,
    scaleX,
    scaleY,
    track: trackPaint,
    progress: progressPaint
  } = metrics;

  expect(gaugeBox.width / gaugeBox.height).toBeCloseTo(2, 1);

  expect(trackPaint.visibility).toBe('visible');
  expect(trackPaint.opacity).toBeGreaterThan(0);
  expect(trackPaint.stroke).not.toBe('none');
  expect(trackPaint.stroke).not.toBe('rgba(0, 0, 0, 0)');
  expect(trackPaint.strokeWidth).toBeGreaterThan(0);
  expect(trackPaint.length).toBeGreaterThan(0);

  expect(progressPaint.visibility).toBe('visible');
  expect(progressPaint.opacity).toBeGreaterThan(0);
  expect(progressPaint.stroke).not.toBe('none');
  expect(progressPaint.stroke).not.toBe('rgba(0, 0, 0, 0)');
  expect(progressPaint.stroke).not.toBe(trackPaint.stroke);
  expect(progressPaint.strokeWidth).toBeGreaterThan(0);
  expect(progressPaint.length).toBeGreaterThan(0);
  expect(progressPaint.strokeDashoffset).toBeCloseTo(expectedDashOffset, 1);

  expect(gaugeBox.x).toBeGreaterThanOrEqual(cardBox.x);
  expect(gaugeBox.x + gaugeBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
  expect(gaugeBox.y).toBeGreaterThanOrEqual(cardBox.y);
  expect(gaugeBox.y + gaugeBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height);

  const cardCenterX = cardBox.x + cardBox.width / 2;
  const gaugeCenterX = gaugeBox.x + gaugeBox.width / 2;
  expect(Math.abs(gaugeCenterX - cardCenterX)).toBeLessThanOrEqual(2);

  expect(Math.abs(trackBox.x - progressBox.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(trackBox.y - progressBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(trackBox.width - progressBox.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(trackBox.height - progressBox.height)).toBeLessThanOrEqual(1);

  for (const [pathBox, paint] of [
    [trackBox, trackPaint],
    [progressBox, progressPaint]
  ] as const) {
    const halfStrokeX = (paint.strokeWidth / 2) * scaleX;
    const halfStrokeY = (paint.strokeWidth / 2) * scaleY;
    const capExtendY = paint.strokeLinecap === 'butt' ? 0 : halfStrokeY;
    const pathCenterX = pathBox.x + pathBox.width / 2;
    expect(Math.abs(pathCenterX - gaugeCenterX)).toBeLessThanOrEqual(1);
    expect(pathBox.x - halfStrokeX).toBeGreaterThanOrEqual(gaugeBox.x - 0.5);
    expect(pathBox.x + pathBox.width + halfStrokeX).toBeLessThanOrEqual(
      gaugeBox.x + gaugeBox.width + 0.5
    );
    expect(pathBox.y - halfStrokeY).toBeGreaterThanOrEqual(gaugeBox.y - 0.5);
    expect(pathBox.y + pathBox.height + capExtendY).toBeLessThanOrEqual(
      gaugeBox.y + gaugeBox.height + 0.5
    );
  }

  const arcCenterY = Math.max(trackBox.y + trackBox.height, progressBox.y + progressBox.height);
  const innerRadius = Math.min(
    trackBox.width / 2 - (trackPaint.strokeWidth / 2) * scaleX,
    trackBox.height - (trackPaint.strokeWidth / 2) * scaleY,
    progressBox.width / 2 - (progressPaint.strokeWidth / 2) * scaleX,
    progressBox.height - (progressPaint.strokeWidth / 2) * scaleY
  );
  expect(innerRadius).toBeGreaterThan(0);
  for (const labelBox of [resultBox, valoresBox]) {
    expect(labelBox.x).toBeGreaterThanOrEqual(cardBox.x);
    expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    expect(labelBox.y).toBeGreaterThanOrEqual(cardBox.y);
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height);

    const labelCenterX = labelBox.x + labelBox.width / 2;
    expect(Math.abs(labelCenterX - gaugeCenterX)).toBeLessThanOrEqual(2);
    if (labelBox.y < arcCenterY) {
      const topLeftDist = Math.hypot(labelBox.x - gaugeCenterX, arcCenterY - labelBox.y);
      const topRightDist = Math.hypot(
        labelBox.x + labelBox.width - gaugeCenterX,
        arcCenterY - labelBox.y
      );
      expect(topLeftDist).toBeLessThan(innerRadius);
      expect(topRightDist).toBeLessThan(innerRadius);
    }
    if (!allowLabelReflowBelowArc) {
      expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(arcCenterY + 4);
    }
  }

  expect(resultBox.y + resultBox.height).toBeLessThanOrEqual(valoresBox.y + 1);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://gravatar.com/**', (route) => route.abort());
  await page.addInitScript(() => localStorage.setItem('@AntiRecurso:consent', 'yes'));
});

test('returning from AuthNEI sign-out clears the app session and denies protected access', async ({
  page
}) => {
  const sessionId = await signIn(page, 'student');
  await page.goto('/en');
  await expect(page.getByRole('button', { name: 'Profile', exact: true })).toBeVisible();
  const [sessionCookie] = (await page.context().cookies()).filter(
    ({ name }) => name === '__Secure-next-auth.session-token'
  );

  const logout = await page.request.delete(`http://127.0.0.1:43189/v2/sessions/${sessionId}`);
  expect(logout.ok()).toBe(true);

  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('button', { name: 'Profile', exact: true })).toHaveCount(0);
  expect(await page.context().cookies()).not.toContainEqual(
    expect.objectContaining({ name: '__Secure-next-auth.session-token' })
  );

  await page.context().addCookies([sessionCookie]);
  const protectedResponse = await page.request.get('/api/protected/user');
  expect(protectedResponse.status()).toBe(401);
});

test('guest browses subjects, completes a random exam and sees the result', async ({ page }) => {
  await pauseGaugeSweepOnStart(page);
  await page.goto('/en');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Exams', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/exams$/);
  await main.getByRole('link', { name: new RegExp(subject) }).click();

  const generation = page.waitForResponse(
    (response) =>
      response.url().includes('/api/public/exams/generate/17?mode=default') &&
      response.request().method() === 'GET'
  );
  await main.getByRole('link', { name: /Random mode/ }).click();
  expect((await generation).ok()).toBe(true);
  await expect(main.getByText(question)).toBeVisible();
  await main.getByRole('button', { name: /Hypertext/ }).click();
  await main.getByRole('button', { name: 'Finish exam' }).click();
  const submission = page.waitForResponse((response) =>
    response.url().includes('/api/public/exams/verify')
  );
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  expect((await submission).ok()).toBe(true);

  await expect(page).toHaveURL('/en/exams/17/points');
  await expect(main.getByText('You passed the exam!')).toBeVisible();
  const resultCard = main.locator('.rounded-xl').first();
  await expectScoreGaugeContained(resultCard, '100 out of 100', '20 points', 0);
  await page.setViewportSize({ width: 320, height: 812 });
  await expectScoreGaugeContained(resultCard, '100 out of 100', '20 points', 0, {
    verifyAnimation: false
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await main.getByRole('button', { name: 'Review answers' }).click();
  await expect(
    page.getByText('Detailed review of saved exams requires authentication.')
  ).toBeVisible();
});

for (const [mode, label] of [
  ['default', 'Random mode'],
  ['realistic', 'Realistic mode'],
  ['new', 'New questions mode'],
  ['wrong', 'Wrong answers mode'],
  ['hard', 'Difficult questions mode'],
  ['custom', 'Custom mode']
]) {
  test(`signed-in student generates a ${mode} exam`, async ({ page }) => {
    await signIn(page, 'student');
    await page.goto(picker);
    const main = page.getByRole('main');
    await expect(main.getByText('Account required')).toHaveCount(0);
    const generation = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === '/api/protected/exams/generate/17' &&
        url.searchParams.get('mode') === mode &&
        response.request().method() === 'POST'
      );
    });
    if (mode === 'custom') {
      await main.getByRole('button', { name: new RegExp(label) }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: '10%', exact: true }).click();
      await dialog.getByRole('button', { name: 'All', exact: true }).click();
      await dialog.getByRole('button', { name: 'Create exam' }).click();
      await expect(page).toHaveURL(/n_of_questions=10&penalizing_factor=0.1&filter=all$/);
    } else {
      await main.getByRole('link', { name: new RegExp(label) }).click();
    }
    const response = await generation;
    expect(response.ok()).toBe(true);
    await expect(main.getByText(question)).toBeVisible();
  });
}

test('student resumes server-saved progress and opens an exam from profile history', async ({
  page
}) => {
  await signIn(page, 'student');
  await page.goto(picker);
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(page.getByText('Practice Student', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const main = page.getByRole('main');
  await main.getByRole('link', { name: /Random mode/ }).click();

  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/protected/exams/state') &&
      response.request().method() === 'POST' &&
      response.request().postDataJSON().state.answers.length === 1
  );
  await main.getByRole('button', { name: /Hypertext/ }).click();
  expect((await saved).ok()).toBe(true);

  await page.evaluate(() => localStorage.clear());
  await page.goto('/en/profile');
  await expect(main.getByRole('heading', { name: /Welcome, Practice Student/ })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Unfinished exams' })).toBeVisible();
  await main.getByRole('button', { name: subject, exact: true }).click();
  await expect(page).toHaveURL(/\/answer\/default\?resume=true$/);
  await expect(main.getByText('1 / 1 answered')).toBeVisible();

  await page.goto('/en/profile');
  await expect(main.getByRole('heading', { name: 'Your exams' })).toBeVisible();
  const subjectLink = page
    .getByRole('link', { name: subject, exact: true })
    .and(page.locator('a[href="/en/exams/42/review"]'));
  const examRow = main.getByRole('row').filter({ has: subjectLink });
  const reviewLink = examRow.getByRole('link', { name: `Review answers: ${subject}`, exact: true });
  await expect(subjectLink).toBeVisible();
  await expect(reviewLink).toBeVisible();
  await expect(reviewLink).toHaveText('Review answers');
  await subjectLink.focus();
  await page.keyboard.press('Tab');
  await expect(reviewLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/en\/exams\/42\/review\/?$/);
  await expect(main.getByText(question)).toBeVisible();
});

test('student records a note visit and opens the returned document', async ({ page, context }) => {
  await signIn(page, 'student');
  await page.goto('/en/notes/17');
  await expect(page.getByRole('heading', { name: 'HTML study notes' })).toBeVisible();
  const visit = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/protected/notes/8/view') &&
      response.request().method() === 'POST'
  );
  const document = context.waitForEvent('page');
  await page.getByRole('button', { name: 'View study notes' }).click();
  expect((await visit).ok()).toBe(true);
  await expect((await document).locator('body')).toHaveText('HTML study notes content');
});

test('admin can list users', async ({ page }) => {
  await signIn(page, 'admin');
  await page.goto('/en/admin/users');
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'student@example.test' })).toBeVisible();
});

test('regular student cannot list users', async ({ page }) => {
  await signIn(page, 'student');
  const session = page.waitForResponse('**/api/auth/session');
  await page.goto('/en/admin/users');
  expect((await session).ok()).toBe(true);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Users', exact: true })).toHaveCount(0);
  const operation = await page.request.get('/api/protected/users');
  expect(operation.status()).toBe(403);
});

for (const scenario of [
  {
    name: 'desktop (EN)',
    width: 1280,
    height: 800,
    path: '/en/stats/17',
    heading: 'Overall average',
    result: '75 out of 100',
    points: '15 points'
  },
  {
    name: 'narrow desktop (EN)',
    width: 1024,
    height: 800,
    path: '/en/stats/17',
    heading: 'Overall average',
    result: '75 out of 100',
    points: '15 points'
  },
  {
    name: 'mobile 375px (EN)',
    width: 375,
    height: 812,
    path: '/en/stats/17',
    heading: 'Overall average',
    result: '75 out of 100',
    points: '15 points'
  },
  {
    name: 'narrow mobile 320px (PT)',
    width: 320,
    height: 812,
    path: '/pt/stats/17',
    heading: 'Média global',
    result: '75 em 100',
    points: '15 valores',
    rootFontSizePx: null
  },
  {
    name: 'narrow mobile 320px at 200% text size (EN)',
    width: 320,
    height: 812,
    path: '/en/stats/17',
    heading: 'Overall average',
    result: '75 out of 100',
    points: '15 points',
    rootFontSizePx: 32
  },
  {
    name: 'mobile 375px at 200% text size (EN)',
    width: 375,
    height: 812,
    path: '/en/stats/17',
    heading: 'Overall average',
    result: '75 out of 100',
    points: '15 points',
    rootFontSizePx: 32,
    overrideAverageGrade: null
  },
  {
    name: 'narrow desktop 1024px at 200% text size with 100 score (EN)',
    width: 1024,
    height: 800,
    path: '/en/stats/17',
    heading: 'Overall average',
    result: '100 out of 100',
    points: '20 points',
    rootFontSizePx: 32,
    overrideAverageGrade: 100
  }
]) {
  test(`subject stats global average gauge stays centered and unclipped on ${scenario.name}`, async ({
    page
  }) => {
    await pauseGaugeSweepOnStart(page);
    const overrideAverageGrade =
      'overrideAverageGrade' in scenario ? (scenario.overrideAverageGrade ?? null) : null;
    if (overrideAverageGrade !== null) {
      await page.route('**/api/protected/subjects/17/stats', async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({
          response,
          json: { ...body, average_grade: overrideAverageGrade }
        });
      });
    }
    await page.setViewportSize({ width: scenario.width, height: scenario.height });
    await signIn(page, 'student');
    await page.goto(scenario.path);

    const heading = page.getByText(scenario.heading, { exact: true });
    await expect(heading).toBeVisible();

    const card = page.locator('.rounded-xl').filter({ has: heading }).first();
    const readLabelFontSizes = () =>
      card.evaluate((cardEl) => {
        const resultEl = cardEl.querySelector<HTMLElement>('.result');
        const scoreEl = cardEl.querySelector<HTMLElement>('.result span:first-child');
        const valoresEl = cardEl.querySelector<HTMLElement>('.valores');
        if (!resultEl || !scoreEl || !valoresEl) return null;
        return {
          result: Number.parseFloat(getComputedStyle(resultEl).fontSize),
          score: Number.parseFloat(getComputedStyle(scoreEl).fontSize),
          valores: Number.parseFloat(getComputedStyle(valoresEl).fontSize)
        };
      });

    if ('rootFontSizePx' in scenario && scenario.rootFontSizePx) {
      await expect(card.locator('.result')).toBeVisible();
      const baseSizes = await readLabelFontSizes();
      expect(baseSizes).not.toBeNull();
      await page.addStyleTag({
        content: `html { font-size: ${scenario.rootFontSizePx}px !important; }`
      });
      const enlargedSizes = await readLabelFontSizes();
      expect(enlargedSizes).not.toBeNull();
      if (baseSizes && enlargedSizes) {
        expect(enlargedSizes.result / baseSizes.result).toBeCloseTo(2, 2);
        expect(enlargedSizes.score / baseSizes.score).toBeCloseTo(2, 2);
        expect(enlargedSizes.valores / baseSizes.valores).toBeCloseTo(2, 2);
      }
    }

    const expectedDashOffset = overrideAverageGrade !== null ? 100 - overrideAverageGrade : 25;
    await expectScoreGaugeContained(card, scenario.result, scenario.points, expectedDashOffset, {
      allowLabelReflowBelowArc: Boolean('rootFontSizePx' in scenario && scenario.rootFontSizePx)
    });
  });
}
