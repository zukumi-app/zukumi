import { expect, type Locator, type Page } from '@playwright/test';
import { leaveFirstNote, objectOn } from '../board-page.ts';

export const sides = ['bottom', 'left', 'right', 'top'] as const;

export const widths = [1440, 1240, 1000, 820, 390];

/** Names of floating parts that touch each other or leave the window. */
export async function collisions(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const parts = [...document.querySelectorAll('[data-area]')]
      .filter((part) => !['canvas', 'header'].includes(part.getAttribute('data-area') ?? ''))
      .map((part) => ({ name: part.getAttribute('data-area'), box: part.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0);
    const outside = parts.filter(
      ({ box }) =>
        box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight,
    );
    const touching = parts.flatMap((a, index) =>
      parts
        .slice(index + 1)
        .filter(
          (b) =>
            a.box.left < b.box.right &&
            b.box.left < a.box.right &&
            a.box.top < b.box.bottom &&
            b.box.top < a.box.bottom,
        )
        .map((b) => `${String(a.name)} and ${String(b.name)}`),
    );
    return [...outside.map(({ name }) => `${String(name)} outside`), ...touching];
  });
}

export const tools = (page: Page): Locator => page.getByRole('toolbar', { name: 'Tools' });

/** Runs the page from right to left with its English texts, also after it sets its direction again. */
export async function turnAround(page: Page): Promise<void> {
  await page.evaluate(() => {
    const root = document.documentElement;
    const turn = (): void => {
      if (root.dir !== 'rtl') root.dir = 'rtl';
    };
    new MutationObserver(turn).observe(root, { attributeFilter: ['dir'] });
    turn();
  });
}

/** Fills an empty board with notes from a list. */
export async function insertIdeas(page: Page, count: number): Promise<void> {
  await leaveFirstNote(page);
  await page.getByRole('button', { name: 'Notes from a list' }).click();
  const panel = page.getByRole('dialog', { name: 'Notes from a list' });
  await panel
    .getByRole('textbox')
    .fill(Array.from({ length: count }, (_, index) => `Idea ${String(index)}`).join('\n'));
  await panel.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(objectOn(page, /Idea/)).toHaveCount(count);
  await page.keyboard.press('Escape');
}

type Side = (typeof sides)[number];

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

/** Where everything opens that belongs to a toolbar at this side. */
export const opposite = { bottom: 'top', left: 'right', right: 'left', top: 'bottom' } as const;

export async function boxOf(part: Locator): Promise<Box> {
  const box = await part.boundingBox();
  if (box === null) throw new Error('Something is not shown');
  return box;
}

/** On which side of a part another one lies. `null` if they touch. */
export function sideOf(part: Box, other: Box): Side | null {
  if (other.y + other.height <= part.y) return 'top';
  if (other.y >= part.y + part.height) return 'bottom';
  if (other.x + other.width <= part.x) return 'left';
  return other.x >= part.x + part.width ? 'right' : null;
}

/** The edge of the canvas the toolbar stands at. */
export async function edgeOf(page: Page): Promise<Side> {
  const [bar, canvas] = [await boxOf(tools(page)), await boxOf(page.locator('[data-area=canvas]'))];
  const distances = {
    bottom: canvas.y + canvas.height - bar.y - bar.height,
    left: bar.x - canvas.x,
    right: canvas.x + canvas.width - bar.x - bar.width,
    top: bar.y - canvas.y,
  };
  const isUpright = bar.height > bar.width;
  const [first, second] = isUpright ? (['left', 'right'] as const) : (['top', 'bottom'] as const);
  return distances[first] < distances[second] ? first : second;
}

/** Keeps from the page how large the canvas is, until `tellSize` is called. */
export async function withholdSize(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const waiting: (() => void)[] = [];
    let isKnown = false;
    const Observer = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class extends Observer {
      constructor(changed: ResizeObserverCallback) {
        super((entries, observer) => {
          const tell = (): void => {
            changed(entries, observer);
          };
          if (isKnown) tell();
          else waiting.push(tell);
        });
      }
    };
    const canvas = '[data-area=canvas]';
    // Called for the element it belongs to, further below.
    const measured = Reflect.get(Element.prototype, 'getBoundingClientRect');
    Element.prototype.getBoundingClientRect = function (): DOMRect {
      if (!isKnown && this.matches(canvas)) return new DOMRect();
      return measured.call(this);
    };
    const tellSize = (): void => {
      isKnown = true;
      for (const tell of waiting) tell();
    };
    Object.assign(globalThis, { tellSize });
  });
}

/** Notes from the start which way the toolbar lies whenever something on the page changes. */
export async function recordToolbar(page: Page): Promise<() => Promise<Set<string | null>>> {
  await page.addInitScript(() => {
    globalThis.seenDirections = [];
    new MutationObserver(() => {
      const bar = document.querySelector('[data-area=toolbar]');
      if (bar !== null) globalThis.seenDirections.push(bar.getAttribute('aria-orientation'));
    }).observe(document, { attributes: true, childList: true, subtree: true });
  });
  return async () => new Set(await page.evaluate(() => globalThis.seenDirections));
}
