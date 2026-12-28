import { expect, type Page } from '@playwright/test';
import type * as queueModule from '../../../apps/web/app/connection/browser-queue.ts';
import type * as keptModule from '../../../apps/web/app/connection/kept-work.ts';
import { testWithModule } from '../module-page.ts';

declare const tested: typeof queueModule & typeof keptModule;

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const mira = id(1);
const board = id(2);

const queued = (number: number) => ({
  transaction: { id: id(100 + number), operations: [{ op: 'restore' as const, object: id(3) }] },
  base: { epoch: id(4), seq: 0 },
  createdAt: number,
  texts: [],
  conditional: true,
  own: {},
});

const test = testWithModule('app/connection/browser-queue.ts', 'app/connection/kept-work.ts');

async function put(page: Page, ...numbers: number[]): Promise<void> {
  await page.evaluate(
    async ([person, place, items]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ put: items });
    },
    [mira, board, numbers.map(queued)] as const,
  );
}

function load(page: Page, person = mira): Promise<number[]> {
  return page.evaluate(
    async ([owner, place]) => {
      const queue = await tested.openBrowserQueue(owner, place);
      return (await queue.load()).queued.map(({ createdAt }) => createdAt);
    },
    [person, board] as const,
  );
}

test('ZUS-04 AK2: with the page reloaded should find the waiting changes in their order', async ({
  openPage,
}) => {
  const page = await openPage();
  await put(page, 1, 2, 3);

  await page.reload();

  expect(await load(page)).toEqual([1, 2, 3]);
});

test('ZUS-04 AK2: with a closed tab should take over its changes', async ({ openPage }) => {
  const closed = await openPage();
  await put(closed, 1, 2);
  await closed.close();

  const page = await openPage();

  await expect.poll(() => load(page)).toEqual([1, 2]);
});

test('ZUS-05 AK2: with two closed tabs should not take the text of one for a later version of the other', async ({
  openPage,
}) => {
  const content = { type: 'doc' as const, content: [{ type: 'paragraph' as const }] };
  const texts = [{ object: id(3), field: 'text', content, basis: '1:0' }];
  const tabs = [await openPage(), await openPage()];
  for (const [index, tab] of tabs.entries()) {
    await tab.evaluate(
      async ([person, place, item]) => {
        const queue = await tested.openBrowserQueue(person, place);
        await queue.load();
        await queue.save({ put: [item] });
      },
      [mira, board, { ...queued(index + 1), texts }] as const,
    );
  }
  for (const tab of tabs) await tab.close();
  const page = await openPage();
  await expect.poll(() => page.evaluate((person) => tested.countWaiting(person), mira)).toBe(2);

  const bases = await page.evaluate(
    async ([person, place]) => {
      const queue = await tested.openBrowserQueue(person, place);
      const { queued: items } = await queue.load();
      return items.flatMap((item) => item.texts.map(({ basis }) => basis));
    },
    [mira, board] as const,
  );

  expect(new Set(bases).size).toBe(2);
});

test('ZUS-05: with a change made while the page goes away should have it after the reload', async ({
  openPage,
}) => {
  const page = await openPage();
  await page.evaluate(
    async ([person, place, first, second]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ put: [first] });
      document.addEventListener('visibilitychange', () => {
        void queue.save({ put: [second] });
      });
    },
    [mira, board, queued(1), queued(2)] as const,
  );

  await page.reload();

  expect(await load(page)).toEqual([1, 2]);
});

test('ZUS-05: with a change still being stored when the page goes away should have it after the reload', async ({
  openPage,
}) => {
  const page = await openPage();
  await page.evaluate(
    async ([person, place, item]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      globalThis.addEventListener('beforeunload', () => {
        void queue.save({ put: [item] });
      });
    },
    [mira, board, queued(1)] as const,
  );

  await page.reload();

  expect(await load(page)).toEqual([1]);
});

test('ZUS-05: with a refused text kept while the page goes away should have it after the reload', async ({
  openPage,
}) => {
  const page = await openPage();
  const content = { type: 'doc' as const, content: [{ type: 'paragraph' as const }] };
  const text = {
    id: id(7),
    object: id(3),
    field: 'text',
    content,
    cause: 'forbidden',
    at: 1,
  } as const;
  await page.evaluate(
    async ([person, place, kept]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      document.addEventListener('visibilitychange', () => {
        void queue.save({ keep: [kept] });
      });
    },
    [mira, board, text] as const,
  );

  await page.reload();

  const texts = await page.evaluate(
    async ([person, place]) =>
      (await (await tested.openBrowserQueue(person, place)).load()).texts.map(
        ({ id: kept }) => kept,
      ),
    [mira, board] as const,
  );
  expect(texts).toEqual([text.id]);
});

test('ZUS-05 AK2: with a kept text discarded while the page goes away should not have it after the reload', async ({
  openPage,
}) => {
  const page = await openPage();
  const content = { type: 'doc' as const, content: [{ type: 'paragraph' as const }] };
  const text = {
    id: id(7),
    object: id(3),
    field: 'text',
    content,
    cause: 'deleted',
    at: 1,
  } as const;
  await page.evaluate(
    async ([person, place, kept]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ keep: [kept] });
      document.addEventListener('visibilitychange', () => {
        void queue.save({ forget: [kept.id] });
      });
    },
    [mira, board, text] as const,
  );

  await page.reload();

  const texts = await page.evaluate(
    async ([person, place]) =>
      (await (await tested.openBrowserQueue(person, place)).load()).texts.length,
    [mira, board] as const,
  );
  expect(texts).toBe(0);
});

test('ZUS-04 AK2: with a change discarded while the page goes away should neither count nor send it after the reload', async ({
  openPage,
}) => {
  const page = await openPage();
  await page.evaluate(
    async ([person, place, first, second]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ put: [first, second] });
      document.addEventListener('visibilitychange', () => {
        void queue.save({ remove: [first.transaction.id] });
      });
    },
    [mira, board, queued(1), queued(2)] as const,
  );

  await page.reload();

  expect(await page.evaluate((person) => tested.countWaiting(person), mira)).toBe(1);
  expect(await load(page)).toEqual([2]);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test('ZUS-05: with the page gone while it moves its changes up should not take another one for the discarded one', async ({
  openPage,
}) => {
  const page = await openPage();
  await page.evaluate(
    async ([person, place, first, second]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ put: [first, second] });
      document.addEventListener('visibilitychange', () => {
        void queue.save({ remove: [first.transaction.id] });
      });
    },
    [mira, board, queued(1), queued(2)] as const,
  );
  await page.reload();
  const [name = '', mark = ''] = await page.evaluate(
    () => Object.entries<string>(localStorage)[0] ?? [],
  );
  expect(await load(page)).toEqual([2]);
  // As if the page had ended before it could remove the mark.
  await page.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [name, mark] as const,
  );
  await page.reload();
  const waiting = await page.evaluate((person) => tested.countWaiting(person), mira);

  const found = await load(page);

  expect(mark).toContain(id(101));
  expect(waiting).toBe(1);
  expect(found).toEqual([2]);
});

test('with a change stored while the page is only hidden should keep no second copy', async ({
  openPage,
}) => {
  const page = await openPage();

  const copies = await page.evaluate(
    async ([person, place, item]) => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      const saved = queue.save({ put: [item] });
      const during = localStorage.length;
      await saved;
      return [during, localStorage.length];
    },
    [mira, board, queued(1)] as const,
  );

  expect(copies).toEqual([1, 0]);
});

test('with a change made while the page goes away should count and forget it for its person', async ({
  openPage,
}) => {
  const page = await openPage();
  await page.evaluate(
    async ([person, place, item]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      document.addEventListener('visibilitychange', () => {
        void queue.save({ put: [item] });
      });
    },
    [mira, board, queued(1)] as const,
  );
  await page.reload();
  expect(await page.evaluate((person) => tested.countWaiting(person), mira)).toBe(1);

  await page.evaluate((person) => tested.forgetPerson(person), mira);

  expect(await page.evaluate((person) => tested.countWaiting(person), mira)).toBe(0);
  expect(await load(page)).toEqual([]);
});

test('ZUG-03 AK1, ZUS-04 AK2: with the id of the tab forgotten should still have every waiting change once', async ({
  openPage,
}) => {
  const page = await openPage();
  await page.evaluate(
    async ([person, place, first, second]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ put: [first] });
      // Signing out forgets the id, whoever the changes belong to.
      sessionStorage.removeItem('zukumi-tab');
      document.addEventListener('visibilitychange', () => {
        void queue.save({ put: [second] });
      });
    },
    [mira, board, queued(1), queued(2)] as const,
  );

  await page.reload();

  await expect.poll(() => load(page)).toEqual([1, 2]);
  expect(await page.evaluate((person) => tested.countWaiting(person), mira)).toBe(2);
});

test('ZUS-04 AK2: with the storage of the tab full should still have every waiting change after a reload', async ({
  openPage,
}) => {
  const page = await openPage();
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await page.reload();
  await put(page, 1, 2);

  await page.reload();

  await expect.poll(() => load(page)).toEqual([1, 2]);
});

test('with a tab still open should leave its changes alone', async ({ openPage }) => {
  await put(await openPage(), 1);

  const other = await openPage();

  expect(await load(other)).toEqual([]);
});

test('with a duplicated tab should give it a queue of its own', async ({ openPage }) => {
  const original = await openPage();
  await put(original, 1);
  const tab = await original.evaluate(() => sessionStorage.getItem('zukumi-tab'));
  const copy = await openPage();
  await copy.evaluate((value) => {
    sessionStorage.setItem('zukumi-tab', value ?? '');
  }, tab);

  const found = await load(copy);

  expect(found).toEqual([]);
  expect(await copy.evaluate(() => sessionStorage.getItem('zukumi-tab'))).not.toBe(tab);
});

test('with a confirmed change should remove it and put a changed one in its place', async ({
  openPage,
}) => {
  const page = await openPage();

  const left = await page.evaluate(
    async ([person, place, first, second, third]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ put: [first, second, third] });
      await queue.save({
        put: [{ ...second, conditional: false }],
        remove: [first.transaction.id],
      });
      const { queued: items } = await queue.load();
      return items.map(({ createdAt, conditional }) => [createdAt, conditional]);
    },
    [mira, board, queued(1), queued(2), queued(3)] as const,
  );

  expect(left).toEqual([
    [2, false],
    [3, true],
  ]);
});

test('ZUG-03 AK1: with a text kept in the browser should count it until the person is forgotten', async ({
  openPage,
}) => {
  const page = await openPage();
  const content = { type: 'doc' as const, content: [{ type: 'paragraph' as const }] };
  const text = {
    id: id(7),
    object: id(3),
    field: 'text',
    content,
    cause: 'too_late',
    at: 1,
  } as const;
  const counts = await page.evaluate(
    async ([person, other, place, kept]) => {
      const queue = await tested.openBrowserQueue(person, place);
      await queue.load();
      await queue.save({ keep: [kept] });
      const before = [await tested.countWaiting(person), await tested.countWaiting(other)];
      await tested.forgetPerson(person);
      return [...before, await tested.countWaiting(person)];
    },
    [mira, id(9), board, text] as const,
  );

  expect(counts).toEqual([1, 0, 0]);
});

test('with a person signed out should forget everything of this person only', async ({
  openPage,
}) => {
  const page = await openPage();
  await put(page, 1);
  expect(await page.evaluate((person) => tested.countWaiting(person), mira)).toBe(1);

  await page.evaluate((person) => tested.forgetPerson(person), id(9));
  expect(await page.evaluate((person) => tested.countWaiting(person), mira)).toBe(1);
  await page.evaluate((person) => tested.forgetPerson(person), mira);

  expect(await page.evaluate((person) => tested.countWaiting(person), mira)).toBe(0);
});
