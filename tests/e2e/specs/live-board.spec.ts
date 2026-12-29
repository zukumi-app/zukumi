import { expect, type BrowserContext, type Page } from '@playwright/test';
import type * as openBoardModule from '../../../apps/web/app/connection/test-support/live-board.ts';
import { networkOf } from '../board-page.ts';
import { bundleModule } from '../bundle.ts';
import { openModulePage } from '../module-page.ts';
import { createBoard, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

declare const tested: typeof openBoardModule;

type Session = Awaited<ReturnType<typeof tested.openBoard>>;
declare global {
  var session: Session;
}

/** Page of a signed-in person that offers the module under test. */
async function pageOf(context: BrowserContext): Promise<Page> {
  return openModulePage(context, await bundleModule('app/connection/test-support/live-board.ts'));
}

async function open(page: Page, board: string): Promise<void> {
  await page.evaluate(
    async ([place, person]) => {
      const ignore = () => undefined;
      globalThis.session = await tested.openBoard(
        {
          ...{ board: place, person, right: 'edit' },
          clock: { at: (local) => local },
          loadDocument: () => tested.loadDocument(place, new AbortController().signal),
          askAgain: () => Promise.reject(new Error('Nobody expects a missing part')),
        },
        {
          loaded: ignore,
          changed: ignore,
          stepped: ignore,
          stateChanged: ignore,
          othersChanged: ignore,
          boardChanged: ignore,
          rejected: ignore,
          pictureMissing: ignore,
          workshopMessage: ignore,
          talkMessage: ignore,
          hidden: ignore,
          addedOpenly: ignore,
          placed: ignore,
          revealed: ignore,
          unnamed: ignore,
          storageFailed: ignore,
        },
      );
    },
    [board, await idOf(page.context())] as const,
  );
  await expect.poll(() => connection(page)).toBe('live');
}

const connection = (page: Page) => page.evaluate(() => session.state.connection.type);
const status = (page: Page) => page.evaluate(() => session.state.status);
const placeOf = (page: Page, id: string) =>
  page.evaluate((object) => session.view.get(object)?.props.x, id);

function createNote(page: Page, x: number): Promise<string> {
  return page.evaluate((left) => {
    const object = crypto.randomUUID();
    const props = {
      x: left,
      y: 0,
      order: 'V00000',
      format: 'normal' as const,
      scale: 1,
      color: 'straw' as const,
    };
    session.perform({ operations: [{ op: 'create', object, kind: 'note', props }] });
    return object;
  }, x);
}

if (needsServer) {
  test('ZUS-01 AK1: with two people on the real servers should show changes to each other', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await pageOf(await signIn('mira'));
    const aylin = await pageOf(await signIn('aylin'));
    const board = await createBoard(mira.context(), baseURL, 'Live test', aylin.context());
    await Promise.all([open(mira, board), open(aylin, board)]);

    const first = await createNote(mira, 40);
    const second = await createNote(aylin, 300);

    await expect.poll(() => placeOf(aylin, first)).toBe(40);
    await expect.poll(() => placeOf(mira, second)).toBe(300);
    await expect.poll(() => status(mira)).toBe('saved');
  });

  test('ZUS-04 AK3: with the network gone for a while should save the changes afterwards', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await pageOf(await signIn('mira'));
    const aylin = await pageOf(await signIn('aylin'));
    const network = await networkOf(mira);
    const board = await createBoard(mira.context(), baseURL, 'Live test', aylin.context());
    await Promise.all([open(mira, board), open(aylin, board)]);
    network.cut();
    await expect.poll(() => connection(mira)).not.toBe('live');

    const note = await createNote(mira, 70);
    expect(await placeOf(mira, note)).toBe(70);
    expect(await placeOf(aylin, note)).toBeUndefined();
    network.restore();

    await expect.poll(() => placeOf(aylin, note)).toBe(70);
    await expect.poll(() => status(mira)).toBe('saved');
  });

  test('ZUG-10 AK3: with the access taken away should end within two seconds', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await pageOf(await signIn('mira'));
    const aylin = await pageOf(await signIn('aylin'));
    const board = await createBoard(mira.context(), baseURL, 'Live test', aylin.context());
    await open(aylin, board);

    await mira.evaluate(
      ([place, person]) => fetch(`/api/boards/${place}/access/${person}`, { method: 'DELETE' }),
      [board, await idOf(aylin.context())] as const,
    );

    await expect.poll(() => connection(aylin), { timeout: 2000 }).toBe('ended');
  });
}
