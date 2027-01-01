import { expect, type Page } from '@playwright/test';
import { inBoardMenu, objectOn, openBoardPage, writeNotes, writingField } from '../board-page.ts';
import { overflow, test } from '../fixtures.ts';
import {
  accessList,
  board,
  organization,
  persons,
  preferences,
  problem,
  MockApi,
} from '../mock-api.ts';
import { cutOff, speak, untranslated } from '../language.ts';
import { createBoard, test as realTest } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { phoneView } from '../support/narrow.ts';
import { textIn } from '../answers.ts';

declare global {
  var shownTexts: string[];
}

/** Names of people, boards, organisations and languages stay as they are in every language. */
const content =
  /Zukumi|Sandhoff|Perlich|Torun|Winkelried|Brandstetter|Tool wall|Tool library|English|Deutsch|^qps$/;
const widths = [1440, 390] as const;

/** Keeps every text the page has ever shown, however short the moment was. */
async function recordTexts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    globalThis.shownTexts = [];
    new MutationObserver(() => {
      const text = document.querySelector('body')?.innerText ?? '';
      if (shownTexts.at(-1) !== text) shownTexts.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

/** The person has chosen German before, on another device, or the language named. */
function preferGerman(api: MockApi, isSignedIn: () => boolean = () => true, language = 'de'): void {
  const me = {
    person: persons.mira,
    role: 'owner',
    board: null,
    sessionExpiresAt: new Date(Date.now() + 43_200_000).toISOString(),
    organization,
    preferences: { ...preferences, language },
  };
  api
    .boards(board(1))
    .on('GET /api/me', () => (isSignedIn() ? { body: me } : problem(401, 'signed_out')));
}

test('SPR-02 AK5: with German chosen on another device should never show English first', async ({
  quietPage,
  api,
}) => {
  preferGerman(api);
  await recordTexts(quietPage);

  await quietPage.goto('/');

  await expect(quietPage.getByRole('button', { name: 'Neues Board' })).toBeVisible();
  const shown = await quietPage.evaluate(() => shownTexts);
  expect(shown.join('\n')).toContain('Neues Board');
  expect(shown.join('\n')).not.toMatch(/New board|Continue/);
});

test.describe('without a page to open', () => {
  test.use({ expected: [[/^\[NUXT_E1005\]$/], { scope: 'test' }] });

  test('SPR-06 AK3: with Arabic on the page for errors should run from right to left', async ({
    page,
  }) => {
    const api = await new MockApi(page).start();
    preferGerman(api, () => true, 'ar');

    await page.goto('/nowhere');

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

/** Withholds the help in English until it is let go. Answers whether the page has got it by then. */
async function withholdEnglishHelp(page: Page): Promise<() => Promise<void>> {
  const held = Promise.withResolvers<undefined>();
  const arrived = Promise.withResolvers<undefined>();
  await page.route('**/_nuxt/**/*.js', async (route) => {
    const response = await route.fetch();
    if ((await response.text()).includes('Write notes')) {
      await held.promise;
      await route.fulfill({ response });
      arrived.resolve(undefined);
    } else await route.fulfill({ response });
  });
  return async () => {
    held.resolve(undefined);
    await arrived.promise;
    await page.waitForLoadState('networkidle');
  };
}

test('SPR-07 AK3: with the help in the former language arriving last should stay in the chosen one', async ({
  quietPage,
  api,
}) => {
  preferGerman(api);
  const letGo = await withholdEnglishHelp(quietPage);
  await quietPage.goto('/help', { waitUntil: 'commit' });
  await expect(quietPage.getByRole('heading', { name: 'Notizen schreiben' })).toBeVisible();

  await letGo();

  await expect(quietPage.getByRole('heading', { name: 'Notizen schreiben' })).toBeVisible();
  await expect(quietPage.getByRole('heading', { name: 'Write notes' })).toHaveCount(0);
});

test('SPR-02 AK5: with German at the account should never show the overview in the language of the sign-in page', async ({
  quietPage,
  api,
}) => {
  let isSignedIn = false;
  preferGerman(api, () => isSignedIn);
  api.on('POST /auth/demo', () => {
    isSignedIn = true;
    return { body: { redirectTo: '/' } };
  });
  await recordTexts(quietPage);
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Mira Sandhoff' }).click();

  await expect(quietPage.getByRole('button', { name: 'Neues Board' })).toBeVisible();
  const shown = await quietPage.evaluate(() => shownTexts);
  expect(shown.join('\n')).toContain('Who would you like to be?');
  expect(shown.join('\n')).not.toMatch(/New board|What is on your mind/);
  await expect(quietPage.locator('html')).toHaveAttribute('lang', 'de');
});

test.describe('with German chosen on this device', () => {
  test('SPR-02 AK5: with German active should load no other table and show no other language', async ({
    quietPage,
    api,
    context,
    baseURL,
  }) => {
    api.signedOut();
    await context.addCookies([{ name: 'zukumi-language', value: 'de', url: baseURL ?? '' }]);
    await recordTexts(quietPage);
    const scripts: Promise<string>[] = [];
    quietPage.on('response', (response) => {
      if (response.request().resourceType() === 'script') scripts.push(response.text());
    });

    await quietPage.goto('/', { waitUntil: 'networkidle' });

    const loaded = (await Promise.all(scripts)).join('\n');
    expect(loaded).toContain('Als wen möchten Sie sich anmelden?');
    expect(loaded).not.toContain('Who would you like to be?');
    const shown = await quietPage.evaluate(() => shownTexts);
    expect(shown.join('\n')).not.toContain('Who would you like to be?');
  });
});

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
  'an overview with a choice': async (page) => {
    await page.goto('/?show=shared&sort=visited');
    await expect(page.getByRole('heading', { name: 'Shared with me' })).toBeVisible();
  },
  'an empty overview': async (page, api) => {
    api.boards();
    await page.goto('/');
    await expect(page.getByRole('textbox', { name: 'What is on your mind?' })).toBeVisible();
  },
  'the person menu': async (page) => {
    await page.goto('/');
    await page.getByRole('button', { name: /settings/ }).click();
    await expect(page.getByText('Switch person')).toBeVisible();
  },
  'the dialog for sharing': async (page) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Share Tool wall' }).click();
    await page.getByLabel('Add a person').click();
    await page.getByRole('option', { name: 'Aylin Torun' }).click();
    await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
  },
  'the privacy notice': async (page) => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  },
};

for (const [name, open] of Object.entries(views)) {
  for (const width of widths) {
    test(`SPR-06 AK1, AK2: with longer texts on ${name} at ${String(width)} px should show all of them`, async ({
      quietPage,
      api,
    }) => {
      api
        .boards(board(1, { name: 'Tool wall', present: [persons.jonas] }))
        .on('GET /api/boards/*/access', () => ({
          body: accessList({ person: persons.jonas, right: 'edit' }),
        }));
      await quietPage.setViewportSize({ width, height: 844 });
      await open(quietPage, api);

      await speak(quietPage, 'qps');

      const body = quietPage.locator('body');
      expect(await cutOff(body)).toEqual([]);
      expect(await untranslated(body, content)).toEqual([]);
      expect(await overflow(quietPage)).toBe(0);
    });
  }
}

/** Opens something on a board. A narrow page has its list in the menu of the board. */
const onBoard: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  'the list': async (page) => {
    const button = page.getByRole('button', { name: 'List', exact: true });
    await ((await button.isVisible()) ? button : await inBoardMenu(page, 'Open as list')).click();
    await expect(page.getByRole('complementary', { name: 'List' })).toBeVisible();
  },
  'the menu of the board': async (page) => {
    await expect(await inBoardMenu(page, 'Details', { within: 'Board' })).toBeVisible();
  },
  'the settings of the board': async (page) => {
    await (await inBoardMenu(page, 'Board settings', { within: 'Board' })).click();
    const settings = page.getByRole('dialog', { name: 'Board settings' });
    await expect(settings.getByRole('switch')).toHaveCount(2);
    await expect(settings.getByRole('switch', { name: 'Assigning' })).toBeVisible();
    await expect(settings.getByRole('switch', { name: 'Record who creates' })).toBeVisible();
  },
  'the list of shortcuts': async (page) => {
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Shortcuts' })).toBeVisible();
  },
};

if (needsServer) {
  for (const width of widths) {
    for (const [name, open] of Object.entries(onBoard)) {
      realTest(
        `SPR-06 AK1: with longer texts in ${name} at ${String(width)} px should show all of them`,
        async ({ signIn, baseURL }) => {
          const mira = await signIn('mira');
          const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
          await writeNotes(page, 'One');
          await page.setViewportSize({ width, height: 844 });
          await open(page);

          await speak(page, 'qps');

          expect(await cutOff(page.locator('body'))).toEqual([]);
          expect(await overflow(page)).toBe(0);
        },
      );
    }

    realTest(
      `SPR-06 AK1: with longer texts on a board at ${String(width)} px should show all of them`,
      async ({ signIn, baseURL }) => {
        const mira = await signIn('mira');
        const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
        await writeNotes(page, 'One');
        await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
        await page.setViewportSize({ width, height: 844 });

        await speak(page, 'qps');

        expect(await cutOff(page.locator('body'))).toEqual([]);
        expect(await overflow(page)).toBe(0);
      },
    );
  }

  realTest(
    'SPR-06 AK1: with longer texts in the choices for the view of a phone should keep all of them on the page',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
      await page.setViewportSize({ width: 390, height: 844 });
      await phoneView(page).click();

      await speak(page, 'qps');

      const menu = page.getByRole('menu');
      await expect
        .poll(async () => {
          const { x = -1, width = 0 } = (await menu.boundingBox()) ?? {};
          return x >= 0 && x + width <= 390;
        })
        .toBe(true);
      expect(await cutOff(menu)).toEqual([]);
    },
  );

  realTest(
    'SPR-03 AK3: with a German board in an English interface should mark the text as German',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const response = await mira.request.post('/api/boards', {
        data: { name: 'Sprache', language: 'de' },
        headers: { origin: baseURL ?? '', 'idempotency-key': crypto.randomUUID() },
      });
      const id = await textIn(response, 'id');
      const page = await openBoardPage(mira, id);

      await expect(writingField(page)).toBeFocused();

      await page.keyboard.type('Straßenbahn');

      await expect(page.getByRole('textbox', { name: /^Note/ })).toHaveAttribute('lang', 'de');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await page.keyboard.press('Escape');
      const language = await objectOn(page, /Straßenbahn/).evaluate((object) =>
        object.closest('[lang]')?.getAttribute('lang'),
      );
      expect(language).toBe('de');
    },
  );
}
