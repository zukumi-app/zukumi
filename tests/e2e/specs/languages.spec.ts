import { expect, type Page } from '@playwright/test';
import { inBoardMenu, objectOn, openBoardPage, writeNotes, writingField } from '../board-page.ts';
import { overflow, test } from '../fixtures.ts';
import {
  accessList,
  board,
  organization,
  persons,
  preferences,
  type MockApi,
} from '../mock-api.ts';
import { cutOff, speak, untranslated } from '../language.ts';
import { createBoard, test as realTest } from '../real-server.ts';
import { needsServer } from '../stack.ts';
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

/** The person has chosen German before, on another device. */
function preferGerman(api: MockApi): void {
  api.boards(board(1)).on('GET /api/me', () => ({
    body: {
      person: persons.mira,
      role: 'owner',
      board: null,
      sessionExpiresAt: new Date(Date.now() + 43_200_000).toISOString(),
      organization,
      preferences: { ...preferences, language: 'de' },
    },
  }));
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

test.describe('with a German browser', () => {
  test.use({ locale: 'de-DE' });

  test('SPR-02 AK5: with German active should load no other table and show no other language', async ({
    quietPage,
    api,
  }) => {
    api.signedOut();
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
  'an empty overview': async (page, api) => {
    api.boards();
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Start a board' })).toBeVisible();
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
    await expect(page.getByRole('button', { name: 'Give access' })).toBeVisible();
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

/** Opens something on a board. A narrow page has its list among the tools. */
const onBoard: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  'the list': async (page) => {
    await page
      .getByRole('button', { name: 'List', exact: true })
      .filter({ visible: true })
      .first()
      .click();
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
