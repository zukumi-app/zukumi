import { expect, type Page } from '@playwright/test';
import { testWithModule } from '../module-page.ts';
import type * as expiringModule from '../../../apps/web/app/rounds/expiring-hidden-notes.ts';
import type * as notesModule from '../../../apps/web/app/rounds/browser-hidden-notes.ts';

declare const tested: typeof notesModule & typeof expiringModule;

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [mira, jonas, board] = [id(1), id(2), id(3)];

/** A version of the only note. */
const note = (version: number) => ({
  draft: {
    ...{ round: id(4), id: id(5), version, place: { x: 0, y: 0 }, content: null },
    look: { format: 'normal' as const, scale: 1 as const, color: 'straw' as const },
  },
  ...{ wasSaved: false, names: 'anonymous' as const, createdAt: 1, addedAs: null },
});

const test = testWithModule(
  'app/rounds/browser-hidden-notes.ts',
  'app/rounds/expiring-hidden-notes.ts',
);

/** Saves one version after the page has begun to go away. */
async function saveWhileLeaving(page: Page, version: number): Promise<void> {
  await page.evaluate(
    async ([person, place, item]) => {
      const storage = await tested.openBrowserHiddenNotes(person, place);
      await storage.load();
      document.addEventListener('visibilitychange', () => {
        void storage.save({ put: [item] });
      });
    },
    [mira, board, note(version)] as const,
  );
  await page.reload();
}

function load(page: Page, person = mira): Promise<number[]> {
  return page.evaluate(
    async ([owner, place]) => {
      const storage = await tested.openBrowserHiddenNotes(owner, place);
      return (await storage.load()).map(({ draft }) => draft.version);
    },
    [person, board] as const,
  );
}

const copies = (page: Page) => page.evaluate(() => localStorage.length);

test('WRK-04 AK7: with a hidden note written while the page goes away should have it after the reload', async ({
  openPage,
}) => {
  const page = await openPage();
  await saveWhileLeaving(page, 1);

  const found = await load(page);

  expect(found).toEqual([1]);
  expect(await copies(page)).toBe(0);
});

test('WRK-05 AK2: with a hidden note written while the page goes away should give it to nobody else', async ({
  openPage,
}) => {
  const page = await openPage();
  await saveWhileLeaving(page, 1);

  const found = await load(page, jonas);

  expect(found).toEqual([]);
  expect(await load(page)).toEqual([1]);
});

test('WRK-04 AK7: with a newer version stored meanwhile should keep it instead of the copy', async ({
  openPage,
}) => {
  const page = await openPage();
  const copied = await page.evaluate(
    async ([person, place, older, newer]) => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      const storage = await tested.openBrowserHiddenNotes(person, place);
      const saved = storage.save({ put: [older] });
      const [name] = Object.keys(localStorage);
      const copy = localStorage.getItem(name ?? '');
      await saved;
      await storage.save({ put: [newer] });
      localStorage.setItem(name ?? '', copy ?? '');
      return copy !== null;
    },
    [mira, board, note(1), note(2)] as const,
  );

  const found = await load(page);

  expect(copied).toBe(true);
  expect(found).toEqual([2]);
});

test('WRK-05 AK2: with the note confirmed or its person signed out should leave no copy', async ({
  openPage,
}) => {
  const page = await openPage();
  await saveWhileLeaving(page, 1);
  const waiting = await page.evaluate((person) => tested.countHiddenNotes(person), mira);
  await load(page);
  await saveWhileLeaving(page, 2);

  await page.evaluate((person) => tested.forgetHiddenNotes(person), mira);

  expect(waiting).toBe(1);
  expect(await copies(page)).toBe(0);
  expect(await load(page)).toEqual([]);
});

test('WRK-05 AK2: with a note taken over by the server should remove its copy as well', async ({
  openPage,
}) => {
  const page = await openPage();

  const left = await page.evaluate(
    async ([person, place, item]) => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
      const storage = await tested.openBrowserHiddenNotes(person, place);
      void storage.save({ put: [item] });
      const during = localStorage.length;
      await storage.save({ remove: [item.draft.id] });
      return [during, localStorage.length, (await storage.load()).length];
    },
    [mira, board, note(1)] as const,
  );

  expect(left).toEqual([1, 0, 0]);
});

/** Saves the versions, then gives the note up while the page goes away. */
async function removeWhileLeaving(page: Page, version: number): Promise<void> {
  await page.evaluate(
    async ([person, place, item]) => {
      const storage = await tested.openBrowserHiddenNotes(person, place);
      await storage.load();
      await storage.save({ put: [item] });
      document.addEventListener('visibilitychange', () => {
        void storage.save({ remove: [item.draft.id] });
      });
    },
    [mira, board, note(version)] as const,
  );
  await page.reload();
}

test('WRK-04 AK7: with a hidden note given up while the page goes away should neither count nor offer it again', async ({
  openPage,
}) => {
  const page = await openPage();
  await removeWhileLeaving(page, 1);

  const waiting = await page.evaluate((person) => tested.countHiddenNotes(person), mira);

  expect(waiting).toBe(0);
  expect(await load(page)).toEqual([]);
  expect(await copies(page)).toBe(0);
});

test('WRK-04 AK7: with a newer version from another tab should not take it for the one given up', async ({
  openPage,
}) => {
  const [page, other] = [await openPage(), await openPage()];
  await removeWhileLeaving(page, 1);
  await other.evaluate(
    async ([person, place, item]) => {
      const storage = await tested.openBrowserHiddenNotes(person, place);
      await storage.save({ put: [item] });
    },
    [mira, board, note(2)] as const,
  );

  const waiting = await page.evaluate((person) => tested.countHiddenNotes(person), mira);

  expect(waiting).toBe(1);
  expect(await load(page)).toEqual([2]);
});
