import { expect, type Page } from '@playwright/test';
import { objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { holdCodeBack } from '../first-field.ts';
import { createBoard, test } from '../real-server.ts';

const search = 'boardSearch.replaced';
const insert = 'insert.linkTo';

async function whileLoading(
  page: Page,
  marker: string,
  open: () => Promise<void>,
  type: () => Promise<void>,
): Promise<void> {
  const held = Promise.withResolvers<string>();
  const release = Promise.withResolvers<undefined>();
  await page.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    if ((await response.text()).includes(marker)) {
      held.resolve(route.request().url());
      await release.promise;
    }
    await route.fulfill({ response });
  });

  try {
    await open();
    const url = await held.promise;
    const waiting = page.getByRole('textbox', { name: 'Loading', exact: true });
    await expect(waiting).toBeFocused();
    await type();
    const loaded = page.waitForResponse(url);
    release.resolve(undefined);
    await loaded;
  } finally {
    release.resolve(undefined);
  }
}

const openers = [
  {
    part: 'the search',
    marker: search,
    open: (page: Page) => page.keyboard.press('ControlOrMeta+f'),
    field: (page: Page) => page.getByRole('searchbox', { name: 'Search this board' }),
  },
  {
    part: 'the panel for more objects',
    marker: insert,
    open: (page: Page) => page.getByRole('button', { name: 'Insert more' }).click(),
    field: (page: Page) => page.getByRole('group', { name: 'Insert more' }).getByRole('searchbox'),
  },
  {
    part: 'a comment',
    marker: 'comments.copyLink',
    open: (page: Page) => page.keyboard.press('c'),
    field: (page: Page) => page.getByRole('textbox', { name: 'Write a comment' }),
  },
] as const;

for (const { part, marker, open, field } of openers) {
  test(`Q-08: with ${part} still loading should keep what is typed`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    // Without spare time nothing is there before somebody asks for it.
    await mira.addInitScript(() => {
      globalThis.requestIdleCallback = () => 0;
    });
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slow parts'));
    await writeNotes(page, 'One');

    await whileLoading(
      page,
      marker,
      () => open(page),
      () => page.keyboard.type('note'),
    );

    await expect(field(page)).toHaveValue('note');
    await expect(field(page)).toBeFocused();
    await expect(objectOn(page, /^Note/)).toHaveCount(1);
  });
}

test('ZUS-07 AK1, Q-08: with a comment begun before the code for comments is there should keep what is typed from the board', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const code = await holdCodeBack(mira, 'comments.nameHidden');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slow comments'));
  await writeNotes(page, 'One');
  await code.isWanted;

  await page.keyboard.press('c');
  await page.keyboard.type('Who has the key?');

  await expect(page.getByRole('dialog')).toHaveCount(0);
  code.release();
  const field = page.getByRole('textbox', { name: 'Write a comment' });
  await expect(field).toHaveValue('Who has the key?');
  await expect(field).toBeFocused();
  await expect(objectOn(page, /^Note/)).toHaveCount(1);
});

test('Q-08: with a correction while search loads should keep the corrected word', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  await mira.addInitScript(() => {
    globalThis.requestIdleCallback = () => 0;
  });
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Correction'));
  await writeNotes(page, 'One');

  await whileLoading(
    page,
    search,
    () => page.keyboard.press('ControlOrMeta+f'),
    async () => {
      await page.keyboard.type('notw');
      await page.keyboard.press('Backspace');
      await page.keyboard.type('e');
      await expect(page.getByRole('textbox', { name: 'Loading' })).toHaveValue('note');
    },
  );

  const field = page.getByRole('searchbox', { name: 'Search this board' });
  await expect(field).toHaveValue('note');
  await expect(field).toBeFocused();
});

test('Q-08: with a kanban board from the panel still loading should keep its name', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  await mira.addInitScript(() => {
    globalThis.requestIdleCallback = () => 0;
  });
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Slow kanban'));
  await writeNotes(page, 'One');

  await whileLoading(
    page,
    insert,
    () => page.getByRole('button', { name: 'Insert more' }).click(),
    async () => {
      await page.keyboard.type('kanban');
      await page.keyboard.press('Enter');
    },
  );
  await expect(page.getByRole('textbox', { name: /^Kanban board/ })).toBeFocused();
  await page.keyboard.type('Ideas');
  await page.keyboard.press('Escape');

  await expect(objectOn(page, /Ideas/)).toHaveCount(1);
  await expect(objectOn(page, /^Note/)).toHaveCount(1);
});

test('Q-08: with escape while a part loads should close it as soon as it is there', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  await mira.addInitScript(() => {
    globalThis.requestIdleCallback = () => 0;
  });
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Given up'));
  await writeNotes(page, 'One');

  await whileLoading(
    page,
    search,
    () => page.keyboard.press('ControlOrMeta+f'),
    () => page.keyboard.press('Escape'),
  );

  // The key goes to the board again, so the panel has come and gone.
  await expect(async () => {
    await page.keyboard.press('t');
    await expect(
      page.getByRole('button', { name: 'Text', exact: true, pressed: true }),
    ).toBeVisible({ timeout: 200 });
  }).toPass();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
});

test('Q-08, PER-02 AK3: with the shapes opened by key before they can show should still lead there', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  await mira.addInitScript(() => {
    globalThis.requestIdleCallback = () => 0;
  });
  const { promise: isWanted, resolve: letThemCome } = Promise.withResolvers<undefined>();
  const held: string[] = [];
  await mira.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    // The lines of a diamond come with the icons for later.
    if (body.includes('M12.2 5.7L10 3.5')) {
      held.push(route.request().url());
      await isWanted;
    }
    await route.fulfill({ response, body });
  });
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Late shapes'));
  await writeNotes(page, 'One');
  await expect.poll(() => held).not.toEqual([]);

  const loaded = page.waitForResponse('**/_nuxt/*.js');
  await page.getByRole('button', { name: 'Shape', exact: true }).press('Enter');
  await loaded;
  letThemCome(undefined);

  const shapes = page.getByRole('group', { name: 'Choose a shape' });
  await expect(shapes.locator('[aria-pressed=true]')).toBeFocused();
});
