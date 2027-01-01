import {
  expect,
  type BrowserContext,
  type Locator,
  type Page,
  type WebSocketRoute,
} from '@playwright/test';
import type { Level } from '../../packages/model/src/settings/definition.ts';
import { preferences } from './mock-api.ts';
import { ownPreferences } from './preferences.ts';

/** Opens a board and waits until it can be used. */
export async function openBoardPage(context: BrowserContext, board: string): Promise<Page> {
  return showBoard(await context.newPage(), board);
}

/** The same on a page that has been prepared before. */
export async function showBoard(page: Page, board: string): Promise<Page> {
  await page.goto(`/boards/${board}`);
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible({ timeout: 15_000 });
  // A narrow page hides the line as long as everything is fine.
  await expect(page.getByRole('banner').getByText('Saved', { exact: true }).first()).toBeAttached();
  return page;
}

/**
 * The board shows before it is connected. Begin to wait before the page opens it. Until then others
 * change nothing here, the server refuses whoever has just lost access, and a cut only ends an attempt.
 */
export async function untilCaughtUp(page: Page): Promise<void> {
  const connection = await page.waitForEvent('websocket');
  await connection.waitForEvent('framereceived', ({ payload }) =>
    payload.toString().includes('"type":"catch_up"'),
  );
}

/** With the tools of a new account, as other tests choose looks for the same person. */
export async function openWithUsualTools(
  context: BrowserContext,
  board: string,
  level: Level = 'simple',
): Promise<Page> {
  const page = await context.newPage();
  await ownPreferences(page, { level, toolDefaults: preferences.toolDefaults });
  return showBoard(page, board);
}

/** Shows a board in the overview. A long list loads only a part and has a filter for the rest. */
export async function findInOverview(page: Page, name: string): Promise<void> {
  const filter = page.getByLabel('Search boards');
  await expect(async () => {
    if (await filter.isVisible()) await filter.fill(name);
    await expect(page.getByRole('link', { name }).first()).toBeVisible({ timeout: 500 });
  }).toPass();
}

/** The line about saving. A second one for narrow pages is hidden. */
export function statusLine(page: Page, text: string | RegExp): Locator {
  return page.getByRole('banner').getByText(text, { exact: true }).filter({ visible: true });
}

/** Opens the menu of the board and gives one of its entries. */
export async function inBoardMenu(
  page: Page,
  name: string,
  { within, menu = 'More' }: { within?: string; menu?: string } = {},
): Promise<Locator> {
  await page.getByRole('banner').getByRole('button', { name: menu, exact: true }).click();
  // Keys and numbers stand behind the name.
  const wanted = new RegExp(`^${name}`);
  if (within === undefined) return page.getByRole('menuitem', { name: wanted });
  await page.getByRole('menuitem', { name: within, exact: true }).click();
  await expect(page.getByRole('menu')).toHaveCount(2);
  return page.getByRole('menu').last().getByRole('menuitem', { name: wanted });
}

/** What applies to everybody on the board. Every change takes effect at once. */
export async function openBoardSettings(page: Page): Promise<Locator> {
  await (await inBoardMenu(page, 'Board settings', { within: 'Board' })).click();
  const settings = page.getByRole('dialog', { name: 'Board settings' });
  await expect(settings).toBeVisible();
  return settings;
}

/** The field that is open for writing. */
export function writingField(page: Page): Locator {
  return page.getByRole('textbox', {
    name: /^(Note|Text|Rectangle|Ellipse|Diamond|Hexagon|Parallelogram|Star|Connector|Frame)/,
  });
}

/** An object as screen readers find it. */
export function objectOn(page: Page, name: string | RegExp): Locator {
  return page.getByRole('group', { name });
}

/** An empty board opens a note by itself. Keys mean shortcuts only once that has been left. */
export async function leaveFirstNote(page: Page): Promise<void> {
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.press('Escape');
}

/** Writes notes one after the other on an empty board and leaves the last one. */
export async function writeNotes(page: Page, first: string, ...others: string[]): Promise<void> {
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(first);
  for (const text of others) {
    await page.keyboard.press('Tab');
    await page.keyboard.type(text);
  }
  await page.keyboard.press('Escape');
  await expect(writingField(page)).toHaveCount(0);
}

/** Enlarges a new board until one unit of it is one pixel, for tests that count in either. */
export async function showUnitsAsPixels(page: Page): Promise<void> {
  const canvas = await centerOf(page.locator('[data-area=canvas]'));
  // An empty note that was just left still has its element until then.
  await untilElementsFollow(page);
  const id = await page.locator('[data-object]').first().getAttribute('data-object');
  if (id === null) throw new Error('The object has no id');
  const object = page.locator(`[data-object="${id}"]`);
  await settledCenterOf(object);
  const before = await object.boundingBox();
  if (before === null) throw new Error('The object is not visible');
  await page.mouse.move(canvas.x, canvas.y);
  await page.keyboard.down('Control');
  // From 0.65 to exactly 1. One turn of the wheel enlarges by a third at most, so it takes two.
  const halfWay = Math.log(0.65) / 2 / 0.002;
  await page.mouse.wheel(0, halfWay);
  await page.mouse.wheel(0, halfWay);
  await page.keyboard.up('Control');
  // A narrow page names the button differently.
  await expect(page.getByRole('button', { name: /zoom 154%/i })).toBeVisible();
  // The elements follow the drawing in steps and rest in between. They lie on whole pixels.
  await expect
    .poll(async () => Math.abs(((await object.boundingBox())?.width ?? 0) - before.width / 0.65))
    .toBeLessThan(2);
}

export async function centerOf(object: Locator): Promise<{ x: number; y: number }> {
  const box = await object.boundingBox();
  if (box === null) throw new Error('The object is not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** In small steps. A submenu closes when the pointer leaps, because it cannot tell where it is going. */
export async function moveLikeAHand(page: Page, target: Locator): Promise<void> {
  const { x, y } = await centerOf(target);
  await page.mouse.move(x, y, { steps: 12 });
}

/** Draws a frame with a title. */
export async function drawFrame(
  page: Page,
  { x, y, title }: { readonly x: number; readonly y: number; readonly title: string },
  { width, height } = { width: 220, height: 140 },
): Promise<void> {
  await page.keyboard.press('f');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 3 });
  await page.mouse.move(x + width, y + height, { steps: 3 });
  await page.mouse.up();
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(title);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Frame: ${title}`)).toBeVisible();
}

/** The engine lets the elements follow this many milliseconds after a picture. Both have to stay equal. */
const elementsFollowAfter = 150;

/**
 * Waits until the elements show a picture that was drawn after the call. Two pictures and then the
 * delay, all in the page, so that a busy machine cannot turn the order around.
 */
async function untilElementsFollow(page: Page): Promise<void> {
  await page.evaluate(
    (delay) =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setTimeout(resolve, delay);
          });
        });
      }),
    elementsFollowAfter,
  );
}

/** The middle of an object as soon as neither the view nor the object moves any more. */
export async function settledCenterOf(object: Locator): Promise<{ x: number; y: number }> {
  await expect
    .poll(async () => {
      const before = await object.boundingBox();
      await untilElementsFollow(object.page());
      const now = await object.boundingBox();
      return (now?.width ?? 0) > 0 && JSON.stringify(now) === JSON.stringify(before);
    })
    .toBe(true);
  return centerOf(object);
}

export async function clickObject(page: Page, name: string | RegExp): Promise<void> {
  const { x, y } = await settledCenterOf(objectOn(page, name));
  await page.mouse.click(x, y);
}

/** From now on every number the page draws by lot is this one, so that a shuffle has a known result. */
export async function fixChance(page: Page, drawn: number): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(crypto, 'getRandomValues', {
      configurable: true,
      value: (numbers: Uint32Array) => numbers.fill(value),
    });
  }, drawn);
}

/** Waits until the middle of an object lies there. Its element follows the drawing a little later. */
export async function expectAt(object: Locator, x: number, y: number): Promise<void> {
  await expect(object).toHaveCount(1);
  await expect
    .poll(async () => {
      const center = await centerOf(object);
      return Math.hypot(center.x - x, center.y - y);
    })
    .toBeLessThan(2);
}

/** Cuts the live connection of a page, while the rest of the test goes on. */
export async function networkOf(page: Page): Promise<{ cut: () => void; restore: () => void }> {
  const open = new Set<WebSocketRoute>();
  let isCut = false;
  await page.routeWebSocket('**/live', (socket) => {
    if (isCut) {
      void socket.close();
      return;
    }
    open.add(socket);
    socket.connectToServer();
  });
  return {
    cut: () => {
      isCut = true;
      for (const socket of open) void socket.close();
      open.clear();
    },
    restore: () => {
      isCut = false;
    },
  };
}

/** Holds back what the person changes on the board, as a slow server would, until it is let go. */
export async function holdChanges(page: Page): Promise<{ letGo: () => void }> {
  const held: (() => void)[] = [];
  let isHolding = true;
  await page.routeWebSocket('**/live', (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      const send = (): void => {
        server.send(message);
      };
      if (isHolding && message.toString().includes('"transactions"')) held.push(send);
      else send();
    });
  });
  return {
    letGo: () => {
      isHolding = false;
      for (const send of held.splice(0)) send();
    },
  };
}

/** Lets somebody else delete the note while it is being written, so that its text is kept aside. */
export async function loseNote(page: Page, other: Page, text: string): Promise<void> {
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await clickObject(other, `Note, Straw: ${text}`);
  await other.keyboard.press('Delete');
  await expect(writingField(page)).toHaveCount(0);
}

/** Names of the visible controls that something else covers or that lie outside of the page. */
export async function outOfReach(area: Locator): Promise<string[]> {
  return area.evaluate((root) =>
    [...root.querySelectorAll('button, a, input')].flatMap((control) => {
      const { x, y, width, height } = control.getBoundingClientRect();
      const isShown = width > 1 && control.checkVisibility({ visibilityProperty: true });
      const found = document.elementFromPoint(x + width / 2, y + height / 2);
      const isReached = found !== null && (control.contains(found) || found.contains(control));
      const name = control.getAttribute('aria-label') ?? control.textContent.trim();
      return isShown && !isReached ? [name] : [];
    }),
  );
}

/** Turns the wheel over an area, as somebody without a keyboard would, until the target is there. */
export async function scrollTo(
  page: Page,
  area: Locator,
  target: Locator,
  distance = 400,
): Promise<void> {
  const { x, y } = await centerOf(area);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, distance);
  await expect(target).toBeInViewport({ ratio: 1 });
}

/** Goes on with Tab for as long as the focus stays there. Every stop has to say what it is. */
export async function tabThrough(
  page: Page,
  area: Locator,
  check: (stop: Locator) => Promise<void>,
): Promise<number> {
  const stop = area.locator(':focus');
  let stops = 0;
  // More than any page has, so that a circle ends as well.
  while (stops < 60 && (await stop.count()) > 0) {
    await expect(stop).toHaveAccessibleName(/\S/);
    await check(stop);
    stops += 1;
    await page.keyboard.press('Tab');
  }
  return stops;
}

/** Chooses from a menu within the open menu of an object. */
export async function chooseWithin(
  page: Page,
  submenu: 'Arrange' | 'Assigned to' | 'Connector' | 'Edit' | 'More',
  name: string,
): Promise<void> {
  await page.getByRole('menuitem', { name: submenu, exact: true }).click();
  await page.getByRole('menuitem', { name }).click();
}

/** Opens the row of figures for whatever is selected, with the keys that open its menu. */
export async function askWhoTakesCare(page: Page): Promise<void> {
  await page.keyboard.press('Shift+F10');
  await chooseWithin(page, 'Assigned to', 'Assign to …');
}

/** Names of the visible controls that are smaller than a finger or a pointer needs. */
export async function tooSmall(page: Page, least: number): Promise<string[]> {
  return page.evaluate(
    (size) =>
      [
        ...document.querySelectorAll('button, a, input, [role^="menuitem"], [role="option"]'),
      ].flatMap((control) => {
        const touched = (): Element => {
          // A switch is as large as its row, because its label switches as well.
          if (control.getAttribute('role') === 'switch')
            return control.closest('[data-slot="root"]') ?? control;
          // A link can cover the whole card it stands on.
          const covers = getComputedStyle(control, '::after').position === 'absolute';
          return (
            (covers && control instanceof HTMLElement ? control.offsetParent : null) ?? control
          );
        };
        const { width, height } = touched().getBoundingClientRect();
        const isShown = width > 1 && control.checkVisibility({ visibilityProperty: true });
        // Fractions of a pixel come from rounding.
        const isLarge = width >= size - 0.5 && height >= size - 0.5;
        const name = control.getAttribute('aria-label') ?? control.textContent.trim();
        return isShown && !isLarge ? [`${name}: ${String(width)} x ${String(height)}`] : [];
      }),
    least,
  );
}

/**
 * Pastes into the open field as if from another program, without the clipboard of the machine.
 * Firefox drops the data of a constructed clipboard event, so it is attached afterwards. Only the full
 * field reads such an event. In the plain one before it, the browser itself pastes.
 */
export async function pasteInto(page: Page, text: string, html?: string): Promise<void> {
  await page.locator('.writing-field[contenteditable="true"]').evaluate(
    (field, [plain, formatted]) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', plain);
      if (formatted !== undefined) clipboardData.setData('text/html', formatted);
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      field.dispatchEvent(event);
    },
    [text, html] as const,
  );
}

/** Writes a card, opens the list of people and puts Jonas in charge of it, who has to be there. */
export async function giveCardToJonas(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Card', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^Card/ })).toBeFocused();
  await page.keyboard.type('Buy seeds');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '2 people here, show all' }).click();
  await page.getByRole('button', { name: 'More for Jonas Perlich' }).click();
  await page.getByRole('menuitem', { name: 'Assign “Buy seeds” to this person' }).click();
}
