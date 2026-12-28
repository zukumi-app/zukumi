import { expect, type Page } from '@playwright/test';
import type * as queueModule from '../../../apps/web/app/connection/browser-queue.ts';
import type * as keptModule from '../../../apps/web/app/connection/kept-work.ts';
import type * as picturesModule from '../../../apps/web/app/media/browser-pictures.ts';
import type * as notesModule from '../../../apps/web/app/rounds/browser-hidden-notes.ts';
import { testWithModule } from '../module-page.ts';

declare const tested: typeof queueModule &
  typeof keptModule &
  typeof picturesModule &
  typeof notesModule;

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [mira, aylin, board] = [id(1), id(2), id(3)];
const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 25);
const [old, young] = [now - 31 * day, now - 29 * day];
const content = { type: 'doc' as const, content: [{ type: 'paragraph' as const }] };

/** One of each kind that waits in a browser, kept since then. */
const kept = (number: number, since: number) => ({
  queued: {
    transaction: { id: id(number), operations: [{ op: 'restore' as const, object: id(9) }] },
    base: { epoch: id(8), seq: 0 },
    createdAt: since,
    texts: [],
    conditional: true,
    own: {},
  },
  text: {
    id: id(number),
    object: id(9),
    field: 'text',
    content,
    cause: 'deleted' as const,
    at: since,
  },
  note: {
    draft: {
      ...{ round: id(7), id: id(number), version: 1, place: { x: 0, y: 0 }, content: null },
      look: { format: 'normal' as const, scale: 1 as const, color: 'straw' as const },
    },
    ...{ wasSaved: false, names: 'shown' as const, createdAt: since, addedAs: null },
  },
  picture: {
    media: id(number),
    size: { width: 1, height: 1 },
    target: { type: 'replace' as const, object: id(9) },
    addedAt: since,
  },
});
type Kept = ReturnType<typeof kept>;

const test = testWithModule(
  'app/connection/browser-queue.ts',
  'app/connection/kept-work.ts',
  'app/media/browser-pictures.ts',
  'app/rounds/browser-hidden-notes.ts',
);

/** Leaves the work of a person behind, as a page does that is closed. */
async function leave(page: Page, person: string, ...all: Kept[]): Promise<void> {
  await page.evaluate(
    async ([owner, place, items]) => {
      const [queue, notes, pictures] = await Promise.all([
        tested.openBrowserQueue(owner, place),
        tested.openBrowserHiddenNotes(owner, place),
        tested.openBrowserPictures(owner, place),
      ]);
      await queue.load();
      await queue.save({
        put: items.map(({ queued }) => queued),
        keep: items.map(({ text }) => text),
      });
      await notes.save({ put: items.map(({ note }) => note) });
      for (const { picture } of items) {
        await pictures.save({ ...picture, blob: new Blob(['x'], { type: 'image/png' }) });
      }
      for (const storage of [queue, notes, pictures]) storage.close();
    },
    [person, board, all] as const,
  );
}

/** What an open board of the person would find, as numbers of the entries. */
async function found(page: Page, person: string): Promise<Record<string, string[]>> {
  return page.evaluate(
    async ([owner, place]) => {
      const queue = await tested.openBrowserQueue(owner, place);
      const notes = await tested.openBrowserHiddenNotes(owner, place);
      const { queued, texts } = await queue.load();
      const hidden = await notes.load();
      queue.close();
      notes.close();
      return {
        changes: queued.map(({ transaction }) => transaction.id),
        texts: texts.map((text) => text.id),
        notes: hidden.map(({ draft }) => draft.id),
      };
    },
    [person, board] as const,
  );
}

const expire = (page: Page, person = mira): Promise<readonly string[]> =>
  page.evaluate(([owner, time]) => tested.expireKeptWork(owner, time), [person, now] as const);

const copy = (page: Page, key: readonly unknown[], value: unknown): Promise<void> =>
  page.evaluate(
    ([name, text]) => {
      localStorage.setItem(name, text);
    },
    [`zukumi-leaving/${JSON.stringify(key)}`, JSON.stringify(value)] as const,
  );

test('ZUG-03: with work of somebody else in the browser should remove what is older than 30 days', async ({
  openPage,
}) => {
  const page = await openPage();
  await leave(page, aylin, kept(11, old), kept(12, young));

  const own = await expire(page);

  expect(own).toEqual([]);
  expect(await page.evaluate((person) => tested.countPictures(person), aylin)).toBe(1);
  expect(await found(page, aylin)).toEqual({
    changes: [id(12)],
    texts: [id(12)],
    notes: [id(12)],
  });
});

test('ZUS-05: with own work older than 30 days should keep all of it and name its board', async ({
  openPage,
}) => {
  const page = await openPage();
  await leave(page, mira, kept(11, old), kept(12, young));

  const own = await expire(page);

  expect(own).toEqual([board]);
  expect(await page.evaluate((person) => tested.countPictures(person), mira)).toBe(2);
  expect(await found(page, mira)).toEqual({
    changes: [id(11), id(12)],
    texts: [id(11), id(12)],
    notes: [id(11), id(12)],
  });
});

for (const [name, store, part] of [
  ['a change', 'queue', 'queued'],
  ['a text', 'texts', 'text'],
  ['a hidden note', 'hidden', 'note'],
] as const) {
  test(`ZUG-03: with ${name} that a page could only copy should judge the copy in the same way`, async ({
    openPage,
  }) => {
    const page = await openPage();
    for (const [person, number, since] of [
      [aylin, 11, old],
      [aylin, 12, young],
      [mira, 13, old],
    ] as const) {
      // Changes lie at a place in the queue of a tab.
      const place = store === 'queue' ? [id(number), 0] : [id(number)];
      await copy(page, [person, board, store, ...place], kept(number, since)[part]);
    }

    const own = await expire(page);

    expect(own).toEqual([board]);
    const left = await page.evaluate(() => Object.keys(localStorage).join(' '));
    expect(left).not.toContain(id(11));
    expect(left).toContain(id(12));
    expect(left).toContain(id(13));
  });
}

test('ZUG-03: with something of somebody else given up in the last moment should not bring it back', async ({
  openPage,
}) => {
  const page = await openPage();
  await leave(page, aylin, kept(11, young), kept(12, young));
  const tab = await page.evaluate(() => sessionStorage.getItem('zukumi-tab'));
  await copy(page, [aylin, board, 'queue', tab, 0], { removed: id(11) });
  await copy(page, [aylin, board, 'texts', id(11)], { removed: id(11) });
  await copy(page, [aylin, board, 'hidden', id(11)], { removed: 1, content: null });

  await expire(page);

  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(await found(page, aylin)).toEqual({
    changes: [id(12)],
    texts: [id(12)],
    notes: [id(12)],
  });
});

test('ZUS-05: with own work given up in the last moment should leave the mark to the board', async ({
  openPage,
}) => {
  const page = await openPage();
  await leave(page, mira, kept(11, young), kept(12, young));
  await copy(page, [mira, board, 'texts', id(11)], { removed: id(11) });

  await expire(page);

  expect(await page.evaluate(() => localStorage.length)).toBe(1);
  expect((await found(page, mira))['texts']).toEqual([id(12)]);
});

test('ZUS-05: with a tab of somebody else still open should leave its changes alone', async ({
  openPage,
}) => {
  const [open, page] = [await openPage(), await openPage()];
  await open.evaluate(
    async ([person, place, item]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ put: [item] });
    },
    [aylin, board, kept(11, old).queued] as const,
  );

  await expire(page);
  await open.close();

  await expect.poll(async () => (await found(page, aylin))['changes']).toEqual([id(11)]);
});
