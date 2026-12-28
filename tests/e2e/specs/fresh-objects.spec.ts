import { expect, type Page } from '@playwright/test';
import {
  chooseWithin,
  clickObject,
  holdChanges,
  inBoardMenu,
  networkOf,
  objectOn,
  showBoard,
  writeNotes,
} from '../board-page.ts';
import { selectOption } from '../fixtures.ts';
import { createBoard, test, type DemoKey } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { answerOf } from '../answers.ts';
import { isRecord, isText, listOf } from '../../../scripts/json.ts';

type SignIn = (person: DemoKey) => Promise<ReturnType<Page['context']>>;

const hint = (page: Page) =>
  page.getByText('This will go ahead as soon as your changes are saved.');
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selected objects' });

/** What the server answers to requests that change something at the given addresses. */
function answersTo(page: Page, address: RegExp): string[] {
  const answers: string[] = [];
  page.on('response', (response) => {
    const method = response.request().method();
    if (method === 'GET' || !address.test(response.url())) return;
    answers.push(`${method} ${String(response.status())}`);
  });
  return answers;
}

async function chooseInMenu(page: Page, name: RegExp | string, entry: string): Promise<void> {
  await page.keyboard.press('Escape');
  await objectOn(page, name).focus();
  await page.keyboard.press('Shift+F10');
  await chooseWithin(page, 'More', entry);
}

async function frameNote(page: Page): Promise<void> {
  await clickObject(page, /Soup/);
  await page.keyboard.press('Shift+F10');
  await chooseWithin(page, 'Arrange', 'Frame around selection');
  await page.keyboard.type('Later');
  await page.keyboard.press('Escape');
}

const isTemplate = (value: unknown): value is { readonly id: string; readonly name: string } =>
  isRecord(value) && isText(value['id']) && isText(value['name']);

/** Nobody else shall find the templates of these tests, which are all named after their board. */
async function deleteTemplates(page: Page): Promise<void> {
  const answer = await page.request.get('/api/own-templates');
  const { items } = await answerOf(answer, isRecord);
  if (!listOf(isTemplate)(items)) throw new Error('There is no list of templates');
  const headers = { origin: new URL(page.url()).origin };
  for (const { id, name } of items) {
    if (name === 'Fresh') await page.request.delete(`/api/own-templates/${id}`, { headers });
  }
}

interface Case {
  readonly what: string;
  readonly address: RegExp;
  readonly act: (page: Page) => Promise<void>;
  /** What tells that it has worked. */
  readonly done: (page: Page) => Promise<void>;
}

const cases: readonly Case[] = [
  {
    what: 'NOT-08 AK1: with a reaction to',
    address: /\/reactions\//,
    act: async (page) => {
      await clickObject(page, /Soup/);
      await bar(page).getByRole('button', { name: 'React' }).click();
      await page.getByRole('button', { name: 'Heart' }).click();
    },
    done: async (page) => {
      await expect(page.locator('[data-area=canvas]').getByText('❤️ 1')).toBeVisible();
    },
  },
  {
    what: 'WRK-07 AK2: with a vote for',
    address: /\/choices\//,
    act: async (page) => {
      await clickObject(page, /Soup/);
      await page
        .getByRole('toolbar', { name: 'Vote' })
        .getByRole('button', { name: 'Give a vote' })
        .click();
    },
    done: async (page) => {
      await expect(objectOn(page, /Soup.*, 1 vote from you$/)).toBeVisible();
    },
  },
  {
    what: 'ZUS-11 AK1: with a report of',
    address: /\/reports$/,
    act: async (page) => {
      await chooseInMenu(page, /Soup/, 'Report content …');
      await page.getByRole('dialog').getByRole('button', { name: 'Report', exact: true }).click();
    },
    done: async (page) => {
      await expect(page.getByRole('dialog')).toHaveCount(0);
    },
  },
  {
    what: 'WRK-13 AK1: with the contents hidden of',
    address: /\/hide$/,
    act: async (page) => {
      await frameNote(page);
      await chooseInMenu(page, 'Frame: Later', 'Hide from others …');
      await page.getByRole('dialog').getByRole('button', { name: 'Hide', exact: true }).click();
    },
    done: async (page) => {
      await expect(page.getByRole('button', { name: /^Hidden from others: / })).toBeVisible();
    },
  },
  {
    what: 'BRD-06 AK3: with a template made of',
    address: /\/own-templates$/,
    act: async (page) => {
      await frameNote(page);
      await (await inBoardMenu(page, 'Save as template', { within: 'Export and files' })).click();
      await selectOption(page, 'Content', 'Later');
      await page.getByRole('button', { name: 'Save template' }).click();
    },
    done: async (page) => {
      await expect(page.getByText(/^Template .* saved\.$/)).toBeVisible();
      await deleteTemplates(page);
    },
  },
  {
    what: 'WRK-04 AK1: with a round in',
    address: /\/rounds$/,
    act: async (page) => {
      await frameNote(page);
      await page.getByRole('button', { name: 'Workshop', exact: true }).click();
      await page.getByRole('button', { name: 'Start Incognito' }).click();
      const dialog = page.getByRole('dialog', { name: 'Incognito', exact: true });
      await dialog.getByRole('button', { name: 'More settings' }).click();
      await selectOption(page, 'Area', 'Later');
      await dialog.getByRole('button', { name: 'Start', exact: true }).click();
    },
    done: async (page) => {
      await expect(page.getByRole('region', { name: 'Workshop' })).toContainText('Incognito');
    },
  },
];

/** Everything that is made out of the whole board. */
const wholes: readonly Case[] = [
  {
    what: 'SVE-03 AK1: with a version of',
    address: /\/versions$/,
    act: async (page) => {
      await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
      const list = page.getByRole('complementary', { name: 'Versions' });
      await list.getByRole('textbox').fill('Milestone');
      await list.getByRole('button', { name: 'Save version' }).click();
    },
    done: async (page) => {
      await expect(page.getByText('Version “Milestone” saved.')).toBeVisible();
    },
  },
  {
    what: 'BRD-04 AK1: with a copy of',
    address: /\/copies$/,
    act: async (page) => {
      await (await inBoardMenu(page, 'Duplicate', { within: 'Board' })).click();
      await page.getByRole('button', { name: 'Create copy' }).click();
    },
    done: async (page) => {
      await page.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Copy of Fresh' })).toBeAttached();
      await expect(objectOn(page, /Soup/)).toBeAttached();
    },
  },
  {
    what: 'BRD-06 AK3: with a template made of',
    address: /\/own-templates$/,
    act: async (page) => {
      await (await inBoardMenu(page, 'Save as template', { within: 'Export and files' })).click();
      await page.getByRole('button', { name: 'Save template' }).click();
    },
    done: async (page) => {
      await expect(page.getByText(/^Template .* saved\.$/)).toBeVisible();
      await deleteTemplates(page);
    },
  },
];

async function openVote(signIn: SignIn, baseURL: string | undefined) {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Fresh');
  const response = await mira.request.post(`/api/boards/${board}/votes`, {
    data: {
      question: 'What comes first?',
      perPerson: 3,
      perObject: 1,
      guestsMayVote: false,
      frame: null,
      durationMs: null,
      endsAt: null,
    },
    headers: { origin: baseURL ?? '' },
  });
  expect(response.status()).toBe(201);
  return { board, page: await mira.newPage(), mira };
}

if (needsServer) {
  for (const { what, address, act, done } of cases) {
    test(`${what} an object that is not saved yet should wait until it is`, async ({
      signIn,
      baseURL,
    }) => {
      const isVote = what.includes('vote');
      const mira = await signIn('mira');
      const { board, page } = isVote
        ? await openVote(signIn, baseURL)
        : { board: await createBoard(mira, baseURL, 'Fresh'), page: await mira.newPage() };
      const changes = await holdChanges(page);
      await showBoard(page, board);
      const answers = answersTo(page, address);
      await writeNotes(page, 'Soup');

      await act(page);

      await expect(hint(page)).toBeVisible();
      expect(answers).toEqual([]);
      changes.letGo();
      await done(page);
      await expect(hint(page)).toHaveCount(0);
      await expect.poll(() => answers).toEqual([expect.stringMatching(/ 20\d$/)]);
    });
  }

  for (const { what, address, act, done } of wholes) {
    test(`${what} a board with changes that are not saved yet should wait for them`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      const changes = await holdChanges(page);
      await showBoard(page, await createBoard(mira, baseURL, 'Fresh'));
      const answers = answersTo(page, address);
      await writeNotes(page, 'Soup');

      await act(page);

      await expect(hint(page)).toBeVisible();
      expect(answers).toEqual([]);
      changes.letGo();
      await done(page);
      await expect.poll(() => answers).toEqual([expect.stringMatching(/ 20\d$/)]);
    });
  }

  test('SVE-03 AK1, ZUS-04 AK1: with the connection lost should save no version without the last changes, but say so', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Fresh'));
    const answers = answersTo(page, /\/versions$/);
    await writeNotes(page, 'Soup');
    await expect(page.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
    const list = page.getByRole('complementary', { name: 'Versions' });
    await list.getByRole('textbox').fill('Milestone');
    network.cut();
    await clickObject(page, /Soup/);
    await page.keyboard.press('ArrowRight');

    await list.getByRole('button', { name: 'Save version' }).click();

    await expect(page.getByText(/^There is no connection to the server/)).toBeVisible();
    expect(answers).toEqual([]);
  });

  test('WRK-11 AK2: with speaker notes for a frame that is not saved yet should save them later and say nothing wrong', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const changes = await holdChanges(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Fresh'));
    const answers = answersTo(page, /\/presenter-notes\//);
    await writeNotes(page, 'Soup');
    await frameNote(page);
    await page.getByRole('button', { name: 'Workshop', exact: true }).click();
    await page.getByRole('button', { name: 'Speaker notes' }).click();

    await page.getByRole('textbox', { name: 'Notes for this slide' }).fill('Greet everybody');

    await expect.poll(() => answers).toEqual(['PUT 404']);
    await expect(page.getByText(/does not exist/)).toHaveCount(0);
    changes.letGo();
    await expect.poll(() => answers.at(-1), { timeout: 10_000 }).toBe('PUT 204');
  });

  test('WRK-13 AK1, ZUS-04 AK1: with the connection lost should not hide a new frame later, but say so at once', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    const network = await networkOf(page);
    await showBoard(page, await createBoard(mira, baseURL, 'Fresh'));
    await writeNotes(page, 'Soup');
    await expect(page.getByRole('banner').getByText('Saved', { exact: true })).toBeVisible();
    network.cut();
    await frameNote(page);

    await chooseInMenu(page, 'Frame: Later', 'Hide from others …');
    await page.getByRole('dialog').getByRole('button', { name: 'Hide', exact: true }).click();

    await expect(page.getByText(/^There is no connection to the server/)).toBeVisible();
  });
}
