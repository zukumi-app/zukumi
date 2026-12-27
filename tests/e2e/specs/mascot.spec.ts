import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { board, MockApi, problem, team } from '../mock-api.ts';

interface Place {
  readonly name: string;
  readonly path: string;
  readonly prepare: (api: MockApi) => unknown;
}

const nothingFound = { boards: [], teams: [], projects: [], next: null };

const withMascot: Place[] = [
  { name: 'an overview without boards', path: '/', prepare: (api) => api.boards() },
  {
    name: 'an empty trash',
    path: '/trash',
    prepare: (api) => api.on('GET /api/trash', () => ({ body: { items: [], next: null } })),
  },
  {
    name: 'a team without boards',
    path: `/teams/${team.id}`,
    prepare: (api) =>
      api
        .boards()
        .on('GET /api/teams', () => ({ body: { teams: [team] } }))
        .on('GET /api/teams/*', () => ({ body: team }))
        .on('GET /api/teams/*/projects', () => ({ body: { projects: [] } })),
  },
  { name: 'the help', path: '/help', prepare: (api) => api.signedOut() },
  {
    name: 'a search that finds nothing',
    path: '/search?text=zeppelin',
    prepare: (api) => api.on('GET /api/search', () => ({ body: nothingFound })),
  },
];

const withoutMascot: Place[] = [
  { name: 'an overview with boards', path: '/', prepare: (api) => api.boards(board(1)) },
  {
    name: 'an overview that could not be loaded',
    path: '/',
    prepare: (api) => api.on('GET /api/boards', () => problem(503, 'unavailable')),
  },
  { name: 'a search that has not started', path: '/search', prepare: () => undefined },
  {
    name: 'a refused search',
    path: '/search?text=ladder',
    prepare: (api) => api.on('GET /api/search', () => problem(429, 'rate_limited')),
  },
];

function mascotOn(page: Page): Locator {
  return page.locator('[data-part=mascot]');
}

for (const { name, path, prepare } of withMascot) {
  test(`with ${name} should show the mascot once and to nobody who listens`, async ({
    quietPage,
    api,
  }) => {
    prepare(api);

    await quietPage.goto(path);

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
  await expect(page.locator('main svg')).toHaveCount(1);
  await expect(mascotOn(page)).toHaveCount(0);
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
    const { icons } = (await answer.json()) as { icons: { src: string; sizes: string }[] };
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
