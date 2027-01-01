import { setTimeout as wait } from 'node:timers/promises';
import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { board, problem, team, teamPlace, type MockApi } from '../mock-api.ts';
import { answerTeams, listIn, others, placesIn, sixTeams } from '../support/many-boards.ts';

const fiveTeams = [team, ...others];

/**
 * Notes what has been seen in the window and is at another place later on. It looks after each frame has
 * been painted, because only then the browser knows the size of what it leaves out of long lists. Letters
 * of the first typeface have another width, so it begins with the typeface of the page.
 */
async function watchPlaces(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const first = new Map<Element, { x: number; y: number }>();
    globalThis.moved = {};
    const look = (): void => {
      for (const element of document.querySelectorAll('main :is(h1, h2, a, button, input, li)')) {
        const { x, y, width, height } = element.getBoundingClientRect();
        const isSeen = width > 0 && y < innerHeight && y + height > 0;
        if (!isSeen || !element.checkVisibility({ visibilityProperty: true })) continue;
        const before = first.get(element);
        if (before === undefined) first.set(element, { x, y });
        else if (Math.abs(before.x - x) > 1 || Math.abs(before.y - y) > 1) {
          const name = element.getAttribute('aria-label') ?? element.textContent.trim();
          globalThis.moved[`${element.localName} ${name}`] = [x - before.x, y - before.y];
        }
      }
    };
    const { port1: painted, port2: frame } = new MessageChannel();
    const waitForFrame = (): void => {
      requestAnimationFrame(() => {
        frame.postMessage(null);
      });
    };
    painted.onmessage = () => {
      if ([...document.fonts].some(({ status }) => status === 'loaded')) look();
      waitForFrame();
    };
    waitForFrame();
  });
}

/**
 * Once the page is there, every answer and every file takes its time, one after the other, as on a slow
 * connection.
 */
async function slowDown(page: Page): Promise<void> {
  let isShown = false;
  await page.route('**/_nuxt/*.js', async (route) => {
    if (isShown) await wait(400);
    await route.fallback();
  });
  await page.route(/\/api\/(boards|teams)(\?|$)/, async (route) => {
    const { searchParams, pathname } = new URL(route.request().url());
    await page.getByRole('heading', { level: 1 }).waitFor();
    isShown = true;
    if (pathname.endsWith('/teams')) await wait(700);
    else if (searchParams.get('show') === 'favorites') await wait(500);
    else if (searchParams.get('sort') === 'name') await wait(900);
    await route.fallback();
  });
}

/** The page is there once the last answer and the last file are. */
async function openSlowly(page: Page): Promise<void> {
  await watchPlaces(page);
  await slowDown(page);
  await page.goto('/', { waitUntil: 'networkidle' });
}

const movedOn = (page: Page): Promise<unknown> => page.evaluate(() => globalThis.moved);

const boardsOf = (count: number, api: MockApi): MockApi =>
  api.boards(
    ...Array.from({ length: count }, (_, index) =>
      board(index + 1, { isFavorite: index % 5 === 3, place: teamPlace() }),
    ),
  );

test('BRD-10 AK1: with a team that cannot be loaded should still lead to the trash', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, fiveTeams).on('GET /api/teams/*', () => problem(503, 'unavailable'));

  await quietPage.goto(`/teams/${team.id}`);

  await expect(quietPage.getByRole('alert')).toContainText('Zukumi is not available');
  await expect(quietPage.getByRole('link', { name: 'Trash' })).toBeVisible();
});

for (const [width, height] of [
  [1280, 1600],
  [390, 844],
] as const) {
  for (const count of [5, 30, 51, 120]) {
    test(`BRD-01 AK5: with ${String(count)} boards arriving slowly at ${String(width)} px should move nothing that is there already`, async ({
      quietPage,
      api,
    }) => {
      await quietPage.setViewportSize({ width, height });
      boardsOf(count, api);

      await openSlowly(quietPage);

      await expect(
        quietPage.getByRole('button', { name: 'Favourites', exact: true }),
      ).toBeVisible();
      await expect(listIn(quietPage).getByRole('listitem')).not.toHaveCount(0);
      expect(await movedOn(quietPage)).toEqual({});
    });
  }

  for (const teams of [fiveTeams, sixTeams]) {
    test(`BRD-10 AK1: with ${String(teams.length)} teams arriving slowly at ${String(width)} px should keep their room from the second visit on`, async ({
      quietPage,
      api,
    }) => {
      await quietPage.setViewportSize({ width, height });
      boardsOf(30, answerTeams(api, teams));
      await quietPage.goto('/', { waitUntil: 'networkidle' });

      await openSlowly(quietPage);

      if (width > 390) {
        await expect(placesIn(quietPage).getByRole('link', { name: 'Garden' })).toBeVisible();
      }
      expect(await movedOn(quietPage)).toEqual({});
    });
  }
}
