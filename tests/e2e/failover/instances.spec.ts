import { expect, type Page, type WebSocket } from '@playwright/test';
import { clickObject, objectOn, showBoard, statusLine, writeNotes } from '../board-page.ts';
import { createBoard, openPage, test } from '../real-server.ts';
import { killInstance, reviveInstances } from '../stack.ts';
import { messageIn } from '../answers.ts';

const instances = [1, 2] as const;
/** Q-13 of the quality requirements. */
const longestLoss = 5_000;

/** Kills the instance that serves the page. Nobody knows which one it is until the line is dead. */
async function killInstanceBehind(socket: WebSocket): Promise<void> {
  for (const instance of instances) {
    const closed = socket.isClosed() || socket.waitForEvent('close', { timeout: 4_000 });
    killInstance(instance);
    const isLost = await Promise.resolve(closed).then(
      () => true,
      () => false,
    );
    if (isLost) return;
    reviveInstances();
  }
  throw new Error('The connection has survived both instances');
}

/** When the server greets a new connection of the page. */
function nextGreeting(page: Page): Promise<number> {
  return new Promise((resolve) => {
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        const { type } = messageIn(payload);
        if (type === 'welcome') resolve(performance.now());
      });
    });
  });
}

test.afterEach(() => {
  reviveInstances();
});

test('ZUS-05 AK3: with the instance of a browser gone should go on with the other one and lose nothing', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await mira.newPage();
  const connected = page.waitForEvent('websocket');
  const board = await createBoard(mira, baseURL, 'Failover');
  await showBoard(page, board);
  await writeNotes(page, 'One', 'Two');
  await expect(statusLine(page, 'Saved')).toBeVisible();
  const socket = await connected;
  let lostAt = Number.NaN;
  socket.on('close', () => {
    lostAt = performance.now();
  });
  const greeting = nextGreeting(page);

  await killInstanceBehind(socket);
  await clickObject(page, 'Note, Straw: One');
  await page.keyboard.press('Delete');

  const loss = (await greeting) - lostAt;
  test.info().annotations.push({ type: 'loss', description: `${loss.toFixed(0)} ms` });
  expect(loss).toBeLessThanOrEqual(longestLoss);
  await expect(statusLine(page, 'Saved')).toBeVisible();
  const fresh = await openPage(mira, `/boards/${board}`);
  await expect(objectOn(fresh, 'Note, Straw: Two')).toBeVisible();
  await expect(objectOn(fresh, 'Note, Straw: One')).toHaveCount(0);
});
