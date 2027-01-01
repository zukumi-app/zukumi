import { expect, type Page } from '@playwright/test';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { pseudoLocalize } from '../../../apps/web/i18n/pseudo-locale.ts';
import { cutOff, speak } from '../language.ts';
import { moving } from '../moving.ts';
import {
  accessList,
  board,
  detailsOf,
  persons,
  personalPlace,
  problem,
  team,
  teamPlace,
  MockApi,
} from '../mock-api.ts';
import { expectMark } from '../team-mark.ts';

test.use({ asksForCard: true });

const { mira, jonas, aylin } = persons;

/** What is left of a page 1280 px wide when the browser enlarges it. */
const zooms = [
  { zoom: '200 %', width: 640, height: 400 },
  { zoom: '400 %', width: 320, height: 256 },
] as const;

/** The same text in the artificial language. */
function longer(text: string): string {
  const { text: long } = pseudoLocalize({ text });
  if (typeof long !== 'string') throw new Error('The artificial language has no such text');
  return long;
}

/** What the page has sent there. */
const sentTo = (api: MockApi, method: string, path: RegExp) =>
  api.requests
    .filter((request) => request.method === method && path.test(request.path))
    .map(({ body }) => body);

function answerOrganization(api: MockApi): void {
  const people = [
    { person: aylin, role: 'member' },
    { person: jonas, role: 'admin' },
    { person: mira, role: 'owner' },
  ];
  api
    .on('GET /api/organization/accounts', () => ({
      body: {
        items: people.map((each) => ({
          ...each,
          email: 'somebody@example.org',
          state: each.person === aylin ? 'blocked' : 'active',
          deletionAt: null,
        })),
        next: null,
      },
    }))
    .on('GET /api/organization/accounts/*/belongings', () => ({
      body: {
        teams: [],
        personalBoards: 2,
        sharedBoards: [],
        boardsUsedByOthers: 1,
        linksOnOtherBoards: 0,
      },
    }));
}

/** What the server would answer on all of these pages. */
function answerAll(api: MockApi): void {
  api
    .boards(board(1, { name: 'Tool wall' }), board(2))
    .on('GET /api/trash', () => ({
      body: {
        items: [
          {
            id: board(3)['id'],
            name: 'Old plan',
            place: personalPlace(mira),
            trashedAt: '2026-12-20T10:00:00.000Z',
            deletionAt: '2027-01-19T10:00:00.000Z',
            isErasing: false,
          },
        ],
        next: null,
      },
    }))
    .on('GET /api/boards/*/access', () => ({
      body: accessList({ person: persons.jonas, right: 'edit' }),
    }))
    .on('POST /api/boards/*/invitations', () => ({ body: { person: aylin, right: 'edit' } }))
    .on('GET /api/boards/*', () => ({ body: detailsOf(board(1, { name: 'Tool wall' })) }))
    .on('PATCH /api/boards/*', ({ body }) => ({ body: detailsOf(board(1, body)) }))
    .on('GET /api/teams', () => ({ body: { teams: [team] } }))
    .on('GET /api/teams/*', () => ({ body: team }))
    .on('GET /api/teams/*/projects', () => ({ body: { projects: [] } }));
  answerOrganization(api);
}

async function openMenu(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'More actions for Tool wall' }).first().click();
  await expect(page.getByRole('menu')).toBeVisible();
}

async function openFromMenu(page: Page, entry: string): Promise<void> {
  await openMenu(page);
  await page.getByRole('menuitem', { name: entry }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

async function openSharing(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Share Tool wall' }).first().click();
  await page.getByLabel('Add a person').click();
  await page.getByRole('option', { name: 'Aylin Torun' }).click();
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
}

async function openPersonMenu(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /settings/ }).click();
  await expect(page.getByRole('button', { name: 'My settings' })).toBeVisible();
}

/** With every setting there is. */
async function openSettings(page: Page): Promise<void> {
  await openPersonMenu(page);
  await page.getByRole('button', { name: 'My settings' }).click();
  await page.getByRole('radio', { name: 'Expert' }).click();
  await expect(page.getByRole('switch').first()).toBeVisible();
}

const views: Readonly<Record<string, (page: Page, api: MockApi) => Promise<void>>> = {
  'the sign-in page': async (page, api) => {
    api.signedOut();
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Mira Sandhoff' })).toBeVisible();
  },
  'the overview': async (page) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Tool wall' })).toBeVisible();
  },
  'the overview after a failure': async (page, api) => {
    api.on('GET /api/boards', () => problem(503, 'unavailable'));
    await page.goto('/');
    await expect(page.getByRole('alert')).toBeVisible();
  },
  'the menu of a board': openMenu,
  'the dialog for renaming': (page) => openFromMenu(page, 'Rename'),
  'the dialog for copying': (page) => openFromMenu(page, 'Duplicate'),
  'the dialog for sharing': openSharing,
  'the person menu': openPersonMenu,
  'the settings': openSettings,
  'the privacy notice': async (page) => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
  },
  'a team without boards': async (page) => {
    await page.goto(`/teams/${team.id}`);
    await expect(page.getByRole('heading', { name: team.name, level: 1 })).toBeVisible();
  },
  'the trash': async (page) => {
    await page.goto('/trash');
    await expect(page.getByText('Old plan')).toBeVisible();
  },
  'an empty search': async (page) => {
    await page.goto('/search');
    await expect(page.getByRole('searchbox')).toBeVisible();
  },
  'the help': async (page) => {
    await page.goto('/help');
    await expect(page.getByRole('heading', { name: 'Write notes' })).toBeVisible();
  },
  'an account': async (page) => {
    await page.goto('/administration');
    await page.getByRole('button', { name: 'Aylin Torun' }).click();
    await expect(page.getByRole('dialog', { name: 'Aylin Torun' })).toBeVisible();
  },
  'the window after signing in again': async (page) => {
    // The test itself has opened this window, so the page may not close it.
    await page.addInitScript(() => {
      globalThis.close = () => undefined;
    });
    await page.goto('/signed-in');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  },
};

/** Checked for violations nowhere else. */
const unchecked = [
  'the overview after a failure',
  'the dialog for renaming',
  'the dialog for copying',
  'an account',
  'the window after signing in again',
];

for (const [name, open] of Object.entries(views)) {
  test(`SPR-06 AK1: with longer texts on ${name} should show all of them`, async ({
    quietPage,
    api,
  }) => {
    answerAll(api);
    await quietPage.setViewportSize({ width: 390, height: 844 });
    await open(quietPage, api);

    await speak(quietPage, 'qps');

    expect(await cutOff(quietPage.locator('body'))).toEqual([]);
    expect(await overflow(quietPage)).toBe(0);
  });

  test(`SPR-06 AK3: with a script from right to left on ${name} should not overflow`, async ({
    quietPage,
    api,
  }) => {
    answerAll(api);
    await quietPage.setViewportSize({ width: 390, height: 844 });
    await open(quietPage, api);

    await quietPage.evaluate(() => {
      document.documentElement.dir = 'rtl';
    });

    expect(await overflow(quietPage)).toBe(0);
  });

  test(`BAR-06 AK3: with 400 % zoom on ${name} should not have to scroll sideways`, async ({
    quietPage,
    api,
  }) => {
    answerAll(api);
    await open(quietPage, api);

    await quietPage.setViewportSize({ width: 320, height: 256 });

    expect(await overflow(quietPage)).toBe(0);
  });

  test(`BAR-07 AK2: with less motion wanted should have nothing on ${name} that glides or blinks`, async ({
    quietPage,
    api,
  }) => {
    answerAll(api);
    await quietPage.emulateMedia({ reducedMotion: 'reduce' });

    await open(quietPage, api);

    expect(await moving(quietPage)).toEqual([]);
  });
}

for (const name of unchecked) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1: with ${name} in the ${colorScheme} scheme should have no violation`, async ({
      quietPage,
      api,
    }) => {
      answerAll(api);
      await quietPage.emulateMedia({ colorScheme });

      await views[name]?.(quietPage, api);

      await expectAccessible(quietPage);
    });
  }
}

test('SPR-04 AK2: with a board named in German should keep its name in an English interface', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1, { name: 'Unbenanntes Board' }));

  await quietPage.goto('/');

  await expect(quietPage.getByRole('button', { name: 'New board' })).toBeVisible();
  await expect(quietPage.getByRole('link', { name: 'Unbenanntes Board' })).toBeVisible();
});

test('BAR-06 AK2: with a team should show its sign and its name in the overview', async ({
  quietPage,
  api,
}) => {
  answerAll(api);
  api.boards(board(1, { place: teamPlace() }));

  await quietPage.goto('/');

  const link = quietPage.getByRole('link', { name: team.name, exact: true });
  await expect(link).toBeVisible();
  await expectMark(link, team.color, team.sign);
  const card = quietPage.getByRole('article').first();
  await expect(card).toContainText(team.name);
  await expectMark(card, team.color, team.sign);
});

test('BAR-06 AK2: with a team found should show its sign and its name', async ({
  quietPage,
  api,
}) => {
  api.on('GET /api/search', () => ({
    body: {
      boards: [
        { board: board(1, { name: 'Repair', place: teamPlace() }), hits: [], hasMoreHits: false },
      ],
      teams: [team],
      projects: [],
      next: null,
    },
  }));

  await quietPage.goto('/search?text=repair');

  const boards = quietPage.getByRole('region', { name: 'Boards', exact: true });
  await expect(boards).toContainText(team.name);
  await expectMark(boards, team.color, team.sign);
  const teams = quietPage.getByRole('region', { name: 'Teams and projects' });
  await expect(teams).toContainText(team.name);
  await expectMark(teams, team.color, team.sign);
});

test('BAR-06 AK2: with a blocked account should say so in words', async ({ quietPage, api }) => {
  answerAll(api);

  await quietPage.goto('/administration');

  await expect(quietPage.getByRole('button', { name: aylin.name })).toContainText('Blocked');
  await expect(quietPage.getByRole('button', { name: jonas.name })).toContainText('Active');
});

for (const path of ['/trash', '/search', '/help', '/administration'] as const) {
  test(`BRD-01: with ${path} open should lead back to the overview`, async ({ quietPage, api }) => {
    answerAll(api);
    await quietPage.goto(path);

    await quietPage.getByRole('link', { name: 'To the overview' }).click();

    await expect(quietPage).toHaveURL('/');
    await expect(quietPage.getByRole('link', { name: 'Tool wall' }).first()).toBeVisible();
  });
}

for (const { zoom, width, height } of zooms) {
  test(`BAR-06 AK3: with ${zoom} zoom should rename a board from the overview`, async ({
    quietPage,
    api,
  }) => {
    answerAll(api);
    await quietPage.setViewportSize({ width, height });
    await openFromMenu(quietPage, 'Rename');

    await quietPage.getByLabel('Name of the board').fill('Ladders');
    await quietPage.getByRole('button', { name: 'Rename', exact: true }).click();

    await expect(quietPage.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => sentTo(api, 'PATCH', /boards/)).toMatchObject([{ name: 'Ladders' }]);
    await expect(quietPage.getByRole('link', { name: 'Ladders' }).first()).toBeVisible();
  });

  test(`BAR-06 AK3: with ${zoom} zoom should share a board`, async ({ quietPage, api }) => {
    answerAll(api);
    await quietPage.setViewportSize({ width, height });
    await openSharing(quietPage);

    await quietPage.getByRole('button', { name: 'Add', exact: true }).click();

    await expect(
      quietPage.getByRole('button', { name: 'Copy address of the board' }),
    ).toBeVisible();
    expect(sentTo(api, 'POST', /invitations/)).toEqual([{ person: aylin.id, right: 'edit' }]);
    await quietPage.getByRole('button', { name: 'Close' }).click();
    await expect(quietPage.getByRole('dialog')).toHaveCount(0);
  });

  test(`BAR-06 AK3: with ${zoom} zoom should change the first and the last setting`, async ({
    quietPage,
    api,
  }) => {
    answerAll(api);
    await quietPage.setViewportSize({ width, height });
    await openSettings(quietPage);
    const last = quietPage.getByRole('switch').last();
    const before = await last.getAttribute('aria-checked');

    await last.click();

    await expect(last).toHaveAttribute('aria-checked', String(before !== 'true'));
    expect(sentTo(api, 'PATCH', /preferences/)).toHaveLength(2);
    await quietPage.getByRole('button', { name: 'Close' }).click();
    await expect(quietPage.getByRole('dialog')).toHaveCount(0);
  });
}

test('SPR-06 AK1: with longer texts in a notice should show all of it', async ({
  quietPage,
  api,
}) => {
  answerAll(api);
  await quietPage.setViewportSize({ width: 390, height: 844 });
  await openSharing(quietPage);
  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(quietPage.getByRole('button', { name: 'Copy address of the board' })).toBeVisible();
  await speak(quietPage, 'qps');

  await quietPage.getByRole('button', { name: longer('Copy address of the board') }).click();

  // Which of the two depends on whether the browser lets the page copy.
  const notice = quietPage
    .getByText(longer('Address of the board copied.'))
    .or(quietPage.getByText(longer('Copy the address yourself: ')));
  await expect(notice).toBeVisible();
  expect(await cutOff(quietPage.locator('body'))).toEqual([]);
  expect(await overflow(quietPage)).toBe(0);
});

test.describe('without a page to open', () => {
  test.use({ expected: [[/^\[NUXT_E1005\]$/], { scope: 'test' }] });

  for (const [name, path, status] of [
    ['an unknown address', '/nowhere', 200],
    ['a failed start', '/', 503],
  ] as const) {
    test(`SPR-06 AK1, AK3: with longer texts and either direction on the page for ${name} should show all of it`, async ({
      page,
    }) => {
      const api = await new MockApi(page).start();
      if (status === 503) api.on('GET /api/me', () => problem(status, 'unavailable'));
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      await speak(page, 'qps');

      expect(await cutOff(page.locator('body'))).toEqual([]);
      expect(await overflow(page)).toBe(0);
      await page.evaluate(() => {
        document.documentElement.dir = 'rtl';
      });
      expect(await overflow(page)).toBe(0);
    });
  }
});

test.describe('with German chosen on this device', () => {
  test('SPR-07 AK3: with German active should show the help in German', async ({
    quietPage,
    api,
    context,
    baseURL,
  }) => {
    api.signedOut();
    await context.addCookies([{ name: 'zukumi-language', value: 'de', url: baseURL ?? '' }]);

    await quietPage.goto('/help');

    await expect(quietPage.getByRole('heading', { name: 'Hilfe', level: 1 })).toBeVisible();
    await expect(quietPage.getByRole('heading', { name: 'Notizen schreiben' })).toBeVisible();
    await expect(quietPage.getByText('Write notes')).toHaveCount(0);
  });
});
