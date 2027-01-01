import { expect } from '@playwright/test';
import { objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { board, persons, problem, project, team, type MockApi } from '../mock-api.ts';
import { createBoard, openPage, test as realTest } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const found = board(1, { name: 'Tool wall' });
const object = persons.jonas.id;
const comment = persons.aylin.id;

/** A board with two matches, a team and a project. */
function answerSearch(api: MockApi, isMoreThere = false): MockApi {
  return api.on('GET /api/search', () => ({
    body: {
      boards: [
        {
          board: found,
          hits: [
            { type: 'object', target: object, text: 'Lend ladders at the weekend' },
            { type: 'comment', target: comment, text: 'Which ladder is broken?' },
          ],
          hasMoreHits: isMoreThere,
        },
      ],
      teams: [team],
      projects: [{ ...project, team: { id: team.id, name: team.name } }],
      next: isMoreThere ? 'further' : null,
    },
  }));
}

test('SVE-02 AK1: with a text typed should group what is found by board', async ({
  quietPage,
  api,
}) => {
  answerSearch(api);
  await quietPage.goto('/');
  await quietPage.getByRole('link', { name: 'Search' }).click();

  await quietPage.getByRole('searchbox', { name: 'Search all boards' }).fill('ladder');

  const boards = quietPage.getByRole('region', { name: 'Boards' });
  await expect(boards.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
  await expect(boards.locator('mark')).toHaveText(['ladder', 'ladder']);
  await expect(quietPage.getByRole('region', { name: 'Teams and projects' })).toContainText(
    project.name,
  );
});

test('SVE-02 AK1: with the first character typed should say at once that it searches, until the answer is there', async ({
  quietPage,
  api,
}) => {
  const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
  answerSearch(api);
  await quietPage.clock.install({ time: '2026-12-27T10:00:00Z' });
  await quietPage.goto('/search?text=ladder');
  const [status, match] = [
    quietPage.getByRole('status').first(),
    quietPage.getByRole('heading', { name: 'Tool wall' }),
  ];
  await expect(status).toHaveText('4 entries found');
  await quietPage.route('**/api/search?*', async (route) => {
    await isWanted;
    await route.fallback();
  });
  await quietPage.clock.pauseAt('2026-12-27T10:10:00Z');

  await quietPage.getByRole('searchbox', { name: 'Search all boards' }).fill('ladders');

  await expect(status).toHaveText('Searching');
  await expect(match).toBeVisible();
  const asked = quietPage.waitForRequest('**/api/search?*');
  await quietPage.clock.runFor(400);
  await asked;
  await expect(status).toHaveText('Searching');
  letItCome(undefined);
  await expect(status).toHaveText('4 entries found');
});

test('SVE-02 AK2: with a match on a board should link to its place', async ({ quietPage, api }) => {
  answerSearch(api);

  await quietPage.goto('/search?text=ladder');

  const address = `/boards/${String(found['id'])}`;
  await expect(quietPage.getByRole('link', { name: 'Lend ladders' })).toHaveAttribute(
    'href',
    `${address}#object=${object}`,
  );
  await expect(quietPage.getByRole('link', { name: 'Which ladder' })).toHaveAttribute(
    'href',
    `${address}#comment=${comment}`,
  );
});

test('SVE-02 AK1: with more than it shows should say so', async ({ quietPage, api }) => {
  answerSearch(api, true);

  await quietPage.goto('/search?text=ladder');

  await expect(quietPage.getByText('More than 4 entries found')).toBeVisible();
  await expect(quietPage.getByText('There are more matches on the board.')).toBeVisible();
});

test('SVE-02: with the link in the header should start a new search', async ({
  quietPage,
  api,
}) => {
  answerSearch(api);
  await quietPage.goto('/search?text=ladder');
  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();

  await quietPage.getByRole('banner').getByRole('link', { name: 'Search' }).click();

  await expect(quietPage.getByRole('searchbox', { name: 'Search all boards' })).toHaveValue('');
  await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toHaveCount(0);
});

test('SVE-02 AK2: with an answer that arrives while a board opens should still open the board', async ({
  quietPage,
  api,
}) => {
  const [answer, scripts] = [Promise.withResolvers<null>(), Promise.withResolvers<null>()];
  answerSearch(api);
  await quietPage.goto('/search?text=ladder');
  const link = quietPage.getByRole('link', { name: 'Tool wall' });
  await expect(link).toBeVisible();
  await quietPage.route('**/_nuxt/**', async (route) => {
    await scripts.promise;
    await route.fallback();
  });
  await quietPage.route('**/api/search?*', async (route) => {
    await answer.promise;
    await route.fallback();
  });
  const asked = quietPage.waitForRequest('**/api/search?*');
  await quietPage.getByRole('searchbox', { name: 'Search all boards' }).fill('ladders');
  await asked;
  const answered = quietPage.waitForResponse('**/api/search?*');

  await link.click();
  answer.resolve(null);
  await answered;
  scripts.resolve(null);

  await expect(quietPage).toHaveURL(`/boards/${String(found['id'])}`);
});

test('SVE-02 AK1: with nothing found should say so', async ({ quietPage, api }) => {
  api.on('GET /api/search', () => ({
    body: { boards: [], teams: [], projects: [], next: null },
  }));

  await quietPage.goto('/search?text=zeppelin');

  await expect(quietPage.getByRole('status').first()).toHaveText('Nothing found for “zeppelin”.');
});

test('BAR-05 AK1: with nothing found should say so in a place that screen readers already know', async ({
  quietPage,
  api,
}) => {
  api.on('GET /api/search', () => ({
    body: { boards: [], teams: [], projects: [], next: null },
  }));
  await quietPage.goto('/search');
  const main = quietPage.getByRole('main');
  await main.getByRole('status').evaluate((place) => {
    place.dataset['known'] = '';
  });

  await quietPage.getByRole('searchbox', { name: 'Search all boards' }).fill('zeppelin');

  await expect(main.locator('[data-known]')).toHaveText('Nothing found for “zeppelin”.');
});

test('SVE-02: with too many searches should say what helps', async ({ quietPage, api }) => {
  api.on('GET /api/search', () => problem(429, 'rate_limited'));

  await quietPage.goto('/search?text=ladder');

  await expect(quietPage.getByRole('alert')).toContainText('Try again in a minute');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with results on a narrow ${colorScheme} page should have no violation`, async ({
    quietPage,
    api,
  }) => {
    answerSearch(api);
    await quietPage.emulateMedia({ colorScheme });
    await quietPage.setViewportSize({ width: 390, height: 844 });

    await quietPage.goto('/search?text=ladder');

    await expect(quietPage.getByRole('heading', { name: 'Tool wall' })).toBeVisible();
    await expectAccessible(quietPage);
    expect(await overflow(quietPage)).toBe(0);
  });
}

if (needsServer) {
  realTest(
    'SVE-02 AK2: with a found note clicked should open the board and select it',
    async ({ signIn, baseURL }) => {
      const word = `ladder${crypto.randomUUID().slice(0, 8)}`;
      const mira = await signIn('mira');
      const original = await createBoard(mira, baseURL, 'Tool wall');
      await writeNotes(await openBoardPage(mira, original), 'Repair corner', word);
      await expect(
        objectOn(await openBoardPage(mira, original), `Note, Straw: ${word}`),
      ).toBeVisible();
      // The contents of a copy can be found at once, those of the original only a little later.
      const copied = await mira.request.post(`/api/boards/${original}/copies`, {
        data: { name: 'Second tool wall', withVoteResults: false },
        headers: { origin: baseURL ?? '', 'idempotency-key': crypto.randomUUID() },
      });
      expect(copied.status()).toBe(201);
      const page = await openPage(mira, `/search?text=${word}`);

      await page.getByRole('link', { name: word }).click();

      await expect(page.getByRole('heading', { name: 'Second tool wall' })).toBeVisible();
      await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
      await expect(objectOn(page, `Note, Straw: ${word}`)).toBeVisible();
    },
  );

  realTest(
    'SVE-02 AK2: with a found comment clicked should open the board at the thread',
    async ({ signIn, baseURL }) => {
      const word = `saturday${crypto.randomUUID().slice(0, 8)}`;
      const mira = await signIn('mira');
      const target = await createBoard(mira, baseURL, 'Opening hours');
      const written = await mira.request.post(`/api/boards/${target}/comments`, {
        data: {
          id: crypto.randomUUID(),
          comment: crypto.randomUUID(),
          anchor: { type: 'point', at: { x: -150, y: -150 } },
          body: [{ type: 'text', text: `Is ${word} fine?` }],
        },
        headers: { origin: baseURL ?? '' },
      });
      expect(written.ok()).toBe(true);
      const page = await openPage(mira, `/search?text=${word}`);

      await page.getByRole('link', { name: word }).click();

      const thread = page.getByRole('dialog', { name: /comment/i });
      await expect(thread.getByRole('log')).toContainText(word);
    },
  );
}
