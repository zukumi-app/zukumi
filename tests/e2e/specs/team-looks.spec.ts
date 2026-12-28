import {
  expect,
  type APIResponse,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { moreSignPaths } from '../../../apps/web/app/teams/more-signs.ts';
import { showBoard } from '../board-page.ts';
import { expectAccessible, overflow, test as mocked } from '../fixtures.ts';
import { speak } from '../language.ts';
import { board, problem, team, teamPlace, MockApi } from '../mock-api.ts';
import { openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { without } from '../../../packages/model/src/typed-object.ts';

const logo = '00000000-0000-4000-8000-000000000500';
const withLogo = { ...team, logo };

/** An invented picture, made in the browser: wide, with another colour at both ends. */
async function chooseLogo(page: Page): Promise<void> {
  const bytes = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(600, 200);
    const context = canvas.getContext('2d');
    if (context !== null) {
      context.fillStyle = '#b5412b';
      context.fillRect(0, 0, 600, 200);
      context.fillStyle = '#2f7d4f';
      context.fillRect(200, 0, 200, 200);
    }
    return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
  });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^(Upload|Choose another) logo$/ }).click();
  await (
    await chooser
  ).setFiles({
    ...{ name: 'logo.png', mimeType: 'image/png' },
    buffer: Buffer.from(bytes),
  });
}

function answerTeam(api: MockApi, look: object): MockApi {
  const seen = without({ ...team, ...look }, 'role');
  return api
    .boards(board(1, { name: 'Price list', place: { ...teamPlace(), team: seen } }))
    .on('GET /api/teams', () => ({ body: { teams: [{ ...team, ...look }] } }))
    .on('GET /api/teams/*', () => ({ body: { ...team, ...look } }))
    .on('GET /api/teams/*/projects', () => ({ body: { projects: [] } }));
}

const markIn = (place: Locator): Locator => place.locator('.mark').first();

async function openForm(page: Page): Promise<Locator> {
  await page.goto(`/teams/${team.id}`);
  await page.getByRole('button', { name: 'Edit team' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

mocked(
  'ZUG-07 AK5: with a new team and nothing chosen should start with its initials',
  async ({ quietPage, api }) => {
    answerTeam(api, {}).on('POST /api/teams', () => ({ status: 201, body: team }));
    await quietPage.goto('/');
    await quietPage.getByRole('button', { name: 'New team' }).click();
    await quietPage.getByLabel('Name').fill('Repair corner');
    await expect(markIn(quietPage.getByRole('dialog'))).toHaveText('RC');

    await quietPage.getByRole('button', { name: 'Create team' }).click();

    await expect
      .poll(() => api.requests.find(({ method }) => method === 'POST')?.body['icon'])
      .toBe('letters');
  },
);

mocked(
  'ZUG-07 AK5: with one of the further signs chosen should draw and save it',
  async ({ quietPage, api }) => {
    answerTeam(api, {}).on('PATCH /api/teams/*', () => ({ body: { ...team, icon: 'sprout' } }));
    const dialog = await openForm(quietPage);

    await dialog.getByRole('button', { name: 'Sprout' }).click();
    await dialog.getByRole('button', { name: 'Save team' }).click();

    const heading = quietPage.getByRole('main').locator('.mark').first();
    await expect(quietPage.getByRole('dialog')).toHaveCount(0);
    await expect(heading.locator('path')).toHaveAttribute('d', moreSignPaths.sprout);
    expect(api.requests.find(({ method }) => method === 'PATCH')?.body).toMatchObject({
      sign: 'leaf',
      icon: 'sprout',
    });
  },
);

mocked(
  'ZUG-07 AK5, BAR-04 AK2: with the keyboard should make colours and signs one stop each',
  async ({ quietPage, api }) => {
    answerTeam(api, {});
    const dialog = await openForm(quietPage);
    await dialog.getByRole('button', { name: 'Upload logo' }).focus();
    await quietPage.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Berry' })).toBeFocused();
    await quietPage.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Leaf' })).toBeFocused();

    await quietPage.keyboard.press('ArrowRight');
    await quietPage.keyboard.press('Enter');

    await expect(dialog.getByRole('button', { name: 'Moon' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await quietPage.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Save team' })).toBeFocused();
  },
);

mocked('ZUG-07 AK6: with a logo that does not load should show the sign', async ({ page }) => {
  // Without the watch over the log of the browser, as the missing picture is an error there.
  answerTeam(await new MockApi(page).start(), { logo });

  await page.goto('/');

  const mark = markIn(page.getByRole('article'));
  await expect(mark.locator('path')).toBeVisible();
  await expect(mark.locator('img')).toHaveCount(0);
});

mocked(
  'ZUG-07 AK6: with a logo refused for a new team should say so and not create a second team',
  async ({ quietPage, api }) => {
    let attempts = 0;
    answerTeam(api, {})
      .on('POST /api/teams', () => ({ status: 201, body: team }))
      .on('PATCH /api/teams/*', () => ({ body: team }))
      .on('PUT /api/teams/*/logo', () => {
        attempts += 1;
        return attempts === 1 ? problem(503, 'unavailable') : { body: team };
      });
    await quietPage.goto('/');
    await quietPage.getByRole('button', { name: 'New team' }).click();
    await quietPage.getByLabel('Name').fill('Repair corner');
    await chooseLogo(quietPage);
    await expect(quietPage.getByRole('button', { name: 'Remove logo' })).toBeVisible();
    await quietPage.getByRole('button', { name: 'Create team' }).click();
    await expect(quietPage.getByRole('dialog').getByRole('alert')).toBeVisible();

    await quietPage.getByRole('button', { name: 'Create team' }).click();

    await expect(quietPage).toHaveURL(`/teams/${team.id}`);
    const sent = api.requests.filter(({ method }) => method !== 'GET').map(({ method }) => method);
    expect(sent).toEqual(['POST', 'PUT', 'PATCH', 'PUT']);
  },
);

mocked(
  'ZUG-07 AK2: with a logo still being prepared should save the team with it',
  async ({ quietPage, api }) => {
    answerTeam(api, {})
      .on('PATCH /api/teams/*', () => ({ body: team }))
      .on('PUT /api/teams/*/logo', () => ({ body: team }));
    const dialog = await openForm(quietPage);
    const released = Promise.withResolvers<undefined>();
    await quietPage.route('**/_nuxt/*.js', async (route) => {
      await released.promise;
      await route.fallback();
    });
    await chooseLogo(quietPage);

    await dialog.getByRole('button', { name: 'Save team' }).click();
    released.resolve(undefined);

    await expect(dialog).toHaveCount(0);
    const sent = api.requests.filter(({ method }) => method !== 'GET').map(({ method }) => method);
    expect(sent).toEqual(['PATCH', 'PUT']);
  },
);

for (const colorScheme of ['light', 'dark'] as const) {
  mocked(
    `BAR-08 AK1: with the form of a team at 320 px in the ${colorScheme} scheme should have no violation`,
    async ({ quietPage, api }) => {
      await quietPage.setViewportSize({ width: 320, height: 640 });
      await quietPage.emulateMedia({ colorScheme });
      answerTeam(api, { icon: 'letters' });
      await openForm(quietPage);

      await expectAccessible(quietPage);

      expect(await overflow(quietPage)).toBe(0);
    },
  );
}

mocked(
  'SPR-06 AK1: with longer texts in the form of a team at 320 px should not overflow',
  async ({ quietPage, api }) => {
    await quietPage.setViewportSize({ width: 320, height: 640 });
    answerTeam(api, {});
    await quietPage.goto(`/teams/${team.id}`);
    await expect(quietPage.getByRole('button', { name: 'Edit team' })).toBeVisible();
    await speak(quietPage, 'qps');

    await quietPage.getByRole('button', { name: /^Édît téåm/ }).click();

    await expect(quietPage.getByRole('dialog')).toBeVisible();
    expect(await overflow(quietPage)).toBe(0);
  },
);

/** The number of something new. The tests of the server check the form of its answers. */
async function idIn(answer: APIResponse): Promise<string> {
  const body: unknown = await answer.json();
  if (typeof body !== 'object' || body === null || !('id' in body)) throw new Error('No id');
  return String(body.id);
}

async function createTeamWithBoards(
  owner: BrowserContext,
  baseURL: string | undefined,
  name: string,
): Promise<{ team: string; board: string }> {
  const headers = { origin: baseURL ?? '' };
  const created = await owner.request.post('/api/teams', {
    data: { name, color: 'berry', sign: 'leaf' },
    headers,
  });
  const id = await idIn(created);
  const added = await owner.request.post('/api/boards', {
    data: {
      name: `${name} plan`,
      language: 'en',
      place: { type: 'team', team: id, project: null },
    },
    headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
  });
  return { team: id, board: await idIn(added) };
}

/** The picture has arrived, in the size the server has made. */
async function expectLogo(place: Locator): Promise<void> {
  const picture = place.locator('.mark img').first();
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(128);
  const box = await picture.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(19.5);
}

if (needsServer) {
  test('ZUG-07 AK2, AK6: with a logo uploaded should show the same one in every place', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const name = `Garden ${crypto.randomUUID().slice(0, 8)}`;
    const { team: id, board: plan } = await createTeamWithBoards(mira, baseURL, name);
    const page = await openPage(mira, `/teams/${id}`);
    await page.getByRole('button', { name: 'Edit team' }).click();
    await chooseLogo(page);
    await expect(page.getByRole('button', { name: 'Remove logo' })).toBeVisible();

    await page.getByRole('button', { name: 'Save team' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectLogo(page.getByRole('main'));
    await expectLogo(page.getByRole('link', { name, exact: true }));
    await expectLogo(page.getByRole('article').filter({ hasText: name }));
    await page.getByRole('button', { name: `Share ${name} plan` }).click();
    await expectLogo(page.getByRole('dialog'));
    await page.goto(`/search?text=${encodeURIComponent(name)}`);
    await expectLogo(page.getByRole('link', { name, exact: true }));
    await page.goto('/administration/audit');
    await expectLogo(page.getByRole('listitem').filter({ hasText: name }).first());
    await showBoard(page, plan);
    await expectLogo(page.getByRole('banner'));
  });

  test('ZUG-07 AK6: with the logo removed should show the sign again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const name = `Garden ${crypto.randomUUID().slice(0, 8)}`;
    const { team: id } = await createTeamWithBoards(mira, baseURL, name);
    const page = await openPage(mira, `/teams/${id}`);
    await page.getByRole('button', { name: 'Edit team' }).click();
    await chooseLogo(page);
    await expect(page.getByRole('button', { name: 'Remove logo' })).toBeVisible();
    await page.getByRole('button', { name: 'Save team' }).click();
    await expectLogo(page.getByRole('main'));
    await page.getByRole('button', { name: 'Edit team' }).click();
    await page.getByRole('button', { name: 'Remove logo' }).click();

    await page.getByRole('button', { name: 'Save team' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Beside them, other teams of the person may have a logo.
    const places = [page.getByRole('link', { name, exact: true }), page.getByRole('article')];
    for (const place of places) await expect(place.locator('.mark img')).toHaveCount(0);
    await expect(markIn(page.getByRole('article')).locator('path')).toBeVisible();
  });
}

mocked('ZUG-07 AK2: with a logo should say nothing more to those who listen', async ({ page }) => {
  answerTeam(await new MockApi(page).start(), withLogo);

  await page.goto('/');

  await expect(page.getByRole('link', { name: team.name, exact: true })).toBeVisible();
  await expect(page.getByRole('img')).toHaveCount(0);
});
