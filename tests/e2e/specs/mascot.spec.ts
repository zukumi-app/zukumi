import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { speak } from '../language.ts';
import { board, MockApi, problem, team } from '../mock-api.ts';

interface Place {
  readonly name: string;
  readonly path: string;
  readonly prepare: (api: MockApi) => unknown;
}

const nothingFound = { boards: [], teams: [], projects: [], next: null };
const trashed = {
  id: board(1)['id'],
  name: 'Tool wall',
  place: board(1)['place'],
  trashedAt: '2026-12-20T10:00:00.000Z',
  deletionAt: '2027-01-19T10:00:00.000Z',
  isErasing: false,
};
const manyBoards = Array.from({ length: 12 }, (_, index) => board(index));
const byDay = /^(morning|day|evening|night)$/;

const inTeam = (api: MockApi): MockApi =>
  api
    .on('GET /api/teams', () => ({ body: { teams: [team] } }))
    .on('GET /api/teams/*', () => ({ body: team }))
    .on('GET /api/teams/*/projects', () => ({ body: { projects: [] } }));

const withMascot: (Place & { readonly pose: string | RegExp })[] = [
  {
    name: 'an overview without boards',
    path: '/',
    pose: byDay,
    prepare: (api) => api.boards(),
  },
  {
    name: 'an overview with boards',
    path: '/',
    pose: byDay,
    prepare: (api) => api.boards(board(1)),
  },
  {
    name: 'a filter that finds nothing',
    path: '/?text=zeppelin',
    pose: 'search',
    prepare: (api) => api.boards(...manyBoards),
  },
  {
    name: 'an empty trash',
    path: '/trash',
    pose: 'trash',
    prepare: (api) => api.on('GET /api/trash', () => ({ body: { items: [], next: null } })),
  },
  {
    name: 'a board in the trash',
    path: '/trash',
    pose: 'trash',
    prepare: (api) => api.on('GET /api/trash', () => ({ body: { items: [trashed], next: null } })),
  },
  {
    name: 'a team without boards',
    path: `/teams/${team.id}`,
    pose: 'empty',
    prepare: (api) => inTeam(api).boards(),
  },
  { name: 'the help', path: '/help', pose: 'help', prepare: (api) => api.signedOut() },
  { name: 'the privacy note', path: '/privacy', pose: 'help', prepare: (api) => api.signedOut() },
  { name: 'the sign-in page', path: '/sign-in', pose: byDay, prepare: (api) => api.signedOut() },
  { name: 'a link nobody knows', path: '/join', pose: byDay, prepare: (api) => api.signedOut() },
  {
    name: 'a search that has not started',
    path: '/search',
    pose: 'search',
    prepare: () => undefined,
  },
  {
    name: 'a search that finds nothing',
    path: '/search?text=zeppelin',
    pose: 'search',
    prepare: (api) => api.on('GET /api/search', () => ({ body: nothingFound })),
  },
];

const withoutMascot: Place[] = [
  {
    name: 'an overview that could not be loaded',
    path: '/',
    prepare: (api) => api.on('GET /api/boards', () => problem(503, 'unavailable')),
  },
  {
    name: 'a trash that could not be loaded',
    path: '/trash',
    prepare: (api) => api.on('GET /api/trash', () => problem(503, 'unavailable')),
  },
  {
    name: 'a refused search',
    path: '/search?text=ladder',
    prepare: (api) => api.on('GET /api/search', () => problem(429, 'rate_limited')),
  },
  {
    name: 'the administration',
    path: '/administration',
    prepare: (api) =>
      api.on('GET /api/organization/accounts', () => ({ body: { items: [], next: null } })),
  },
];

/** Lists that stay away without a connection, by the request that brings them. */
const unplugged: (Place & { readonly request: string })[] = [
  { name: 'the overview', path: '/', request: '**/api/boards?*', prepare: () => undefined },
  {
    name: 'a team',
    path: `/teams/${team.id}`,
    request: `**/api/teams/${team.id}`,
    prepare: (api) => inTeam(api).boards(),
  },
  {
    name: 'the boards of a team',
    path: `/teams/${team.id}`,
    request: '**/api/boards?*',
    prepare: inTeam,
  },
  { name: 'the trash', path: '/trash', request: '**/api/trash*', prepare: () => undefined },
  {
    name: 'the search',
    path: '/search?text=ladder',
    request: '**/api/search?*',
    prepare: () => undefined,
  },
];

function mascotOn(page: Page): Locator {
  return page.locator('[data-part=mascot]');
}

for (const { name, path, pose, prepare } of withMascot) {
  test(`with ${name} should show the mascot once and to nobody who listens`, async ({
    quietPage,
    api,
  }) => {
    prepare(api);

    await quietPage.goto(path);

    await expect(mascotOn(quietPage)).toHaveAttribute('data-pose', pose);
    await expect(mascotOn(quietPage).locator('path').first()).toBeAttached();
    await expect(mascotOn(quietPage)).toHaveCount(1);
    await expect(mascotOn(quietPage)).toBeVisible();
    await expect(mascotOn(quietPage)).toHaveAttribute('aria-hidden', 'true');
  });
}

for (const { name, path, prepare } of withoutMascot) {
  test(`with ${name} should show no mascot`, async ({ quietPage, api }) => {
    prepare(api);

    await quietPage.goto(path);

    await expect(quietPage.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(quietPage.locator('.late')).toHaveCount(0);
    await expect(mascotOn(quietPage)).toHaveCount(0);
  });
}

for (const { name, path, request, prepare } of unplugged) {
  test(`with ${name} not loading without a connection should show the unplugged mascot next to the reason`, async ({
    quietPage,
    api,
  }) => {
    prepare(api);
    await quietPage.route(request, (route) => route.abort());

    await quietPage.goto(path);

    const reason = quietPage.getByRole('alert').filter({ has: mascotOn(quietPage) });
    await expect(reason).toBeVisible();
    await expect(mascotOn(quietPage)).toHaveAttribute('data-pose', 'offline');
    await expect(mascotOn(quietPage).locator('path').first()).toBeAttached();
    await expect(mascotOn(quietPage)).toHaveCount(1);
  });
}

test('with the connection gone after the page has loaded should still show its picture', async ({
  quietPage,
  api,
}) => {
  api.on('GET /api/boards', () => problem(503, 'unavailable'));
  await quietPage.goto('/', { waitUntil: 'networkidle' });
  await quietPage.route('**/*', (route) => route.abort());

  await quietPage.getByRole('button', { name: 'Try again' }).click();

  await expect(mascotOn(quietPage)).toHaveAttribute('data-pose', 'offline');
  await expect(mascotOn(quietPage).locator('path').first()).toBeAttached();
});

test('with a board about to be deleted for good should not have the mascot in the question', async ({
  quietPage,
  api,
}) => {
  api.on('GET /api/trash', () => ({ body: { items: [trashed], next: null } }));
  await quietPage.goto('/trash');

  await quietPage.getByRole('button', { name: 'Delete for good' }).click();

  const question = quietPage.getByRole('group', { name: /Tool wall/ });
  await expect(question).toBeVisible();
  await expect(question.locator('[data-part=mascot]')).toHaveCount(0);
});

const at = (hour: number, minute = 0): Date => new Date(Date.UTC(2026, 11, 27, hour - 1, minute));

test.describe('by the time of day', () => {
  test.use({ timezoneId: 'Europe/Berlin' });

  for (const [hour, pose, greeting] of [
    [7, 'morning', 'Good morning'],
    [13, 'day', 'Hello'],
    [19, 'evening', 'Good evening'],
    [23, 'night', 'Good evening'],
  ] as const) {
    test(`BRD-10 AK8: with the clock at ${String(hour)} should show greeting and mascot that belong together`, async ({
      quietPage,
      api,
    }) => {
      api.boards(board(1));
      await quietPage.clock.setFixedTime(at(hour));

      await quietPage.goto('/');

      await expect(quietPage.getByRole('heading', { level: 1 })).toContainText(greeting);
      await expect(mascotOn(quietPage)).toHaveAttribute('data-pose', pose);
    });
  }

  test('BRD-10 AK8: with the page left open past eleven should change neither, until it is loaded again', async ({
    quietPage,
    api,
  }) => {
    api.boards(board(1));
    await quietPage.clock.setFixedTime(at(10, 59));
    await quietPage.goto('/');
    await expect(mascotOn(quietPage)).toHaveAttribute('data-pose', 'morning');
    await quietPage.clock.setFixedTime(at(11, 1));

    await speak(quietPage, 'de');

    const heading = quietPage.getByRole('heading', { level: 1 });
    await expect(heading).toContainText('Guten Morgen');
    await expect(mascotOn(quietPage)).toHaveAttribute('data-pose', 'morning');
    // Firefox reports every file whose loading ends with the page.
    await quietPage.waitForLoadState('networkidle');
    await quietPage.reload();
    await expect(heading).toContainText('Hello');
    await expect(mascotOn(quietPage)).toHaveAttribute('data-pose', 'day');
  });
});

test.describe('by the time of day', () => {
  test.use({ timezoneId: 'Europe/Berlin' });

  test('BRD-10 AK8: with the overview open should load one of the four pictures only', async ({
    quietPage,
    api,
  }) => {
    api.boards(board(1));
    // Part of each drawing, as the names of the files say nothing.
    const drawings = ['M18 42L92 42', 'M10 63H118', 'M64 3V20', 'M8 57H88'];
    const scripts: Promise<string>[] = [];
    quietPage.on('response', (response) => {
      if (response.request().resourceType() === 'script') scripts.push(response.text());
    });
    await quietPage.clock.setFixedTime(at(23));

    await quietPage.goto('/', { waitUntil: 'networkidle' });

    await expect(mascotOn(quietPage).locator('path').first()).toBeAttached();
    const code = (await Promise.all(scripts)).join('\n');
    expect(drawings.filter((drawing) => code.includes(drawing))).toEqual(['M8 57H88']);
  });
});

for (const [timezoneId, pose] of [
  ['Europe/Berlin', 'morning'],
  ['America/Los_Angeles', 'night'],
  ['Asia/Tokyo', 'day'],
] as const) {
  test.describe(`in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test(`BRD-10 AK8: with the same moment in ${timezoneId} should follow the clock of the person`, async ({
      quietPage,
      api,
    }) => {
      api.boards(board(1));
      await quietPage.clock.setFixedTime(new Date('2026-12-27T08:00:00Z'));

      await quietPage.goto('/');

      await expect(mascotOn(quietPage)).toHaveAttribute('data-pose', pose);
    });
  });
}

test.describe('without a page to open', () => {
  test.use({ expected: [[/^\[NUXT_E1005\]$/], { scope: 'test' }] });

  test('with an unknown address should show the mascot in place of the logo', async ({ page }) => {
    await new MockApi(page).start();

    await page.goto('/nowhere');

    await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
    await expect(page.locator('main svg')).toHaveCount(1);
    await expect(mascotOn(page)).toHaveAttribute('aria-hidden', 'true');
  });

  test('with a failed start should show the logo and no mascot', async ({ page }) => {
    const api = await new MockApi(page).start();
    api.on('GET /api/me', () => problem(503, 'unavailable'));

    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Zukumi could not start' })).toBeVisible();
    await expect(page.getByRole('banner').locator('svg')).toHaveCount(1);
    await expect(mascotOn(page)).toHaveCount(0);
  });
});

test('with a page open should find every picture for tabs and home screens in the named size', async ({
  quietPage,
  api,
}) => {
  api.signedOut();
  await quietPage.goto('/sign-in');

  const pictures = await quietPage.evaluate(async () => {
    const links = [
      ...document.querySelectorAll<HTMLLinkElement>('link[rel=icon], link[rel=apple-touch-icon]'),
    ].map((link) => ({ source: link.href, sizes: link.sizes.value }));
    const manifest = document.querySelector<HTMLLinkElement>('link[rel=manifest]');
    if (manifest === null) throw new Error('The page names no manifest');
    const answer = await fetch(manifest.href);
    const listed: unknown = await answer.json();
    const isIcon = (value: unknown): value is { src: string; sizes: string } =>
      typeof value === 'object' && value !== null && 'src' in value && 'sizes' in value;
    const icons: unknown =
      typeof listed === 'object' && listed !== null && 'icons' in listed ? listed.icons : [];
    if (!Array.isArray(icons) || !icons.every(isIcon)) throw new Error('These are no icons');
    const named = [...links, ...icons.map(({ src, sizes }) => ({ source: src, sizes }))];
    return Promise.all(
      named.map(async ({ source, sizes }) => {
        const image = new Image();
        image.src = source;
        await image.decode();
        const size = `${String(image.naturalWidth)}x${String(image.naturalHeight)}`;
        return { source, sizes, size };
      }),
    );
  });

  expect(pictures).toHaveLength(8);
  expect(pictures.filter(({ sizes, size }) => sizes !== 'any' && sizes !== size)).toEqual([]);
});
