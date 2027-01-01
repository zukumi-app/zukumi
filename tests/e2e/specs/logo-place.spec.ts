import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { board, detailsOf, MockApi, problem, team } from '../mock-api.ts';
import { harmlessInFirefox } from '../real-server.ts';

// Every board converts a stream while it loads.
test.use({ expected: [[harmlessInFirefox], { scope: 'test' }] });

const toolWall = board(1, { name: 'Tool wall' });
const boardPath = `/boards/${String(toolWall['id'])}`;

interface Place {
  /** Where the logo lies and how large it is. */
  readonly logo: readonly number[];
  /** Where the letters beside it begin. */
  readonly text: number;
}

/** Rounded to tenths, because browsers calculate with fractions. */
function placeOnPage(page: Page): Promise<Place> {
  return page.getByRole('banner').evaluate((header) => {
    const rounded = (value: number): number => Math.round(value * 10) / 10;
    const box = header.querySelector('svg')?.getBoundingClientRect();
    if (box === undefined) throw new Error('There is no logo');
    const logo = [box.x, box.y, box.width, box.height].map(rounded);
    const field = header.querySelector('input');
    if (field !== null) {
      const { borderLeftWidth, paddingLeft } = getComputedStyle(field);
      const inner = Number.parseFloat(borderLeftWidth) + Number.parseFloat(paddingLeft);
      return { logo, text: rounded(field.getBoundingClientRect().x + inner) };
    }
    const letters = document.createRange();
    const name = [...header.querySelectorAll('span, bdi')].find(
      (part) => part.children.length === 0 && part.textContent.trim() !== '',
    );
    if (name === undefined) throw new Error('There is no name');
    letters.selectNodeContents(name);
    return { logo, text: rounded(letters.getBoundingClientRect().x) };
  });
}

/** How far the picture of the person is from the end of the page. */
async function personOnPage(page: Page): Promise<number> {
  const button = page.getByRole('banner').locator('[aria-labelledby^=person-menu-name]');
  return button.evaluate(
    (element) => document.documentElement.clientWidth - element.getBoundingClientRect().right,
  );
}

/** Firefox reports every file whose loading ends with the page. */
async function untilLoaded(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
}

async function answerAll(api: MockApi): Promise<void> {
  // A real server does not know the invented board and would end the visit.
  await api.page.routeWebSocket('**/live', () => undefined);
  api
    .boards(toolWall, board(2))
    .on('GET /api/boards/*', () => ({ body: detailsOf(toolWall) }))
    .on('GET /api/boards/*/document', () => ({
      body: { epoch: toolWall['id'], seq: 0, objects: [] },
    }))
    .on('GET /api/teams', () => ({ body: { teams: [team] } }))
    .on('GET /api/teams/*', () => ({ body: team }))
    .on('GET /api/teams/*/projects', () => ({ body: { projects: [] } }))
    .on('GET /api/organization/accounts', () => ({ body: { items: [], next: null } }));
}

const invitation = {
  state: 'open',
  boardName: 'Tool wall',
  invitedBy: 'Jonas Perlich',
  right: 'edit',
  guests: 'allowed',
  defaultLanguage: 'en',
  you: 'unknown',
};

interface Expected extends Place {
  /** How far the person is from the end of the page. */
  readonly end: number;
}

async function expectPlace(page: Page, { end, ...place }: Expected, when: string): Promise<void> {
  expect(await placeOnPage(page), when).toEqual(place);
  expect(await personOnPage(page), when).toBe(end);
}

/** Describes the same for every kind of screen. */
function onEachDevice(define: (expected: Expected) => void): void {
  for (const { device, width, height, hasTouch, inset, text } of [
    { device: 'a computer', width: 1280, height: 800, hasTouch: false, inset: 16, text: 66 },
    { device: 'a tablet', width: 820, height: 1180, hasTouch: true, inset: 16, text: 66 },
    { device: 'a phone', width: 390, height: 844, hasTouch: true, inset: 12, text: 54 },
    { device: 'a narrow window', width: 390, height: 844, hasTouch: false, inset: 12, text: 54 },
  ]) {
    test.describe(`on ${device}`, () => {
      test.use({ viewport: { width, height }, hasTouch });
      define({ logo: [inset, 12, 32, 32], text, end: inset });
    });
  }
}

onEachDevice((expected) => {
  test('should show logo, name and person at the same place on every page', async ({ page }) => {
    await answerAll(await new MockApi(page).start());

    for (const [path, title] of [
      ['/', /./],
      [`/teams/${team.id}`, team.name],
      ['/search', 'Search'],
      ['/help', /./],
      ['/administration', 'Administration'],
      ['/trash', 'Trash'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expectPlace(page, expected, path);
      await untilLoaded(page);
    }
  });
});

onEachDevice((expected) => {
  test('should keep them there from the overview to a board and when it fails', async ({
    page,
  }) => {
    const api = await new MockApi(page).start();
    await answerAll(api);
    const { promise: answered, resolve: answer } = Promise.withResolvers<undefined>();
    await page.route(`**/api${boardPath}`, async (route) => {
      await answered;
      await route.fallback();
    });
    await page.goto('/');

    await page.getByRole('link', { name: 'Tool wall' }).first().click();

    await expect(page).toHaveURL(new RegExp(boardPath));
    await expect(page.getByRole('banner').getByText('Zukumi')).toBeVisible();
    await expectPlace(page, expected, 'while the board loads');
    answer(undefined);
    await expect(page.getByRole('banner').locator('input')).toHaveValue('Tool wall');
    await expectPlace(page, expected, 'on the board');

    api.on('GET /api/boards/*', () => problem(404, 'not_found'));
    await untilLoaded(page);
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('This board does not exist');
    await expectPlace(page, expected, 'without the board');
  });
});

onEachDevice((expected) => {
  test('should show them there to a guest', async ({ page }) => {
    const api = await new MockApi(page).start();
    await answerAll(api);
    api
      .signedInAs('link_guest')
      .on('GET /api/boards/*', () => ({ body: { ...detailsOf(toolWall), right: 'view' } }));

    await page.goto(boardPath);

    await expect(page.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
    await expectPlace(page, expected, 'on the board');
  });
});

onEachDevice(({ logo, text }) => {
  // The start fails on purpose.
  test.use({ expected: [[/^\[NUXT_E1005\]$/], { scope: 'test' }] });

  test('should show logo and name there before somebody has signed in', async ({ page }) => {
    const api = await new MockApi(page).start();
    api.signedOut().on('POST /api/invitations', () => ({ body: invitation }));

    await page.goto('/sign-in');
    await expect(page.getByRole('button', { name: 'Mira Sandhoff' })).toBeVisible();
    expect(await placeOnPage(page), 'signing in').toEqual({ logo, text });

    await page.goto('/join#secret-part');
    await expect(page.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
    expect(await placeOnPage(page), 'invited').toEqual({ logo, text });

    api.on('GET /api/me', () => problem(503, 'unavailable'));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Zukumi could not start' })).toBeVisible();
    expect(await placeOnPage(page), 'after a failed start').toEqual({ logo, text });
  });
});

test('with a finger should offer enough room around the logo of a board', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true });
  const page = await context.newPage();
  await answerAll(await new MockApi(page).start());

  await page.goto(boardPath);

  const home = page.getByRole('banner').getByRole('link', { name: 'To the overview' });
  await expect(home).toBeVisible();
  const box = await home.boundingBox();
  expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  await context.close();
});
