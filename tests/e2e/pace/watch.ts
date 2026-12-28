import type { BrowserContext, Page, Request } from '@playwright/test';
import type { Asked, Step } from './steps.ts';

/** All times are milliseconds since 1970, so that the page and the test speak of the same moment. */
type Report =
  | { readonly type: 'input' | 'reaction'; readonly at: number }
  | { readonly type: 'block'; readonly from: number; readonly to: number };

declare global {
  var paceReport: (report: Report) => Promise<void>;
  /** From now on the next visible change counts, even if nobody has clicked. */
  var paceExpect: () => void;
  /** Whether the picture of the board before the next key is known. */
  var paceKnowsPicture: boolean;
}

/** Runs in every page before anything else and therefore has to be complete in itself. */
function observe(): void {
  if (globalThis.top !== globalThis.self) return;
  const report = (what: Report): void => void globalThis.paceReport(what);
  let isWaiting = true;
  globalThis.paceExpect = () => {
    isWaiting = true;
  };

  const heard = ({ timeStamp }: Event): void => {
    isWaiting = true;
    report({ type: 'input', at: performance.timeOrigin + timeStamp });
  };
  addEventListener('pointerdown', heard, { capture: true });
  addEventListener('keydown', heard, { capture: true });

  const isInWindow = ({ width, height, top, left, bottom, right }: DOMRect): boolean => {
    // Texts for screen readers alone are one pixel large.
    if (width <= 2 || height <= 2) return false;
    return bottom > 0 && right > 0 && top < innerHeight && left < innerWidth;
  };
  const isSeen = (node: Node | null): boolean => {
    const element = node instanceof Element ? node : (node?.parentElement ?? null);
    if (element?.checkVisibility({ visibilityProperty: true }) !== true) return false;
    return isInWindow(element.getBoundingClientRect());
  };
  const isVisible = ({ type, target, addedNodes, removedNodes }: MutationRecord): boolean =>
    type === 'childList'
      ? [...addedNodes].some(isSeen) || (removedNodes.length > 0 && isSeen(target))
      : isSeen(target);
  // People see neither names for screen readers nor that a button is locked.
  const looks = ['class', 'style', 'hidden', 'open', 'data-state', 'src'];
  const everything = { subtree: true, childList: true, characterData: true, attributes: true };
  new MutationObserver((changes) => {
    if (!isWaiting || !changes.some(isVisible)) return;
    isWaiting = false;
    // Seen is what the next picture shows.
    requestAnimationFrame(() => {
      setTimeout(() => {
        report({ type: 'reaction', at: performance.timeOrigin + performance.now() });
      });
    });
  }).observe(document, { ...everything, attributeFilter: looks });
}

/** The same for moments in which the page stands still. */
function observeBlocks(): void {
  if (globalThis.top !== globalThis.self) return;
  const now = (): number => performance.timeOrigin + performance.now();
  const beat = 10;
  let last = now();
  setInterval(() => {
    const current = now();
    if (current - last > 5 * beat)
      void globalThis.paceReport({ type: 'block', from: last + beat, to: current });
    last = current;
  }, beat);
}

/** Tells of the first picture after the next key that looks different from the last one before it. */
function observePicture(): void {
  globalThis.paceKnowsPicture = false;
  const { prototype } = WebGL2RenderingContext;
  const draw = Reflect.get(prototype, 'drawArraysInstanced');
  let before = new Uint8Array();
  let hasPressed = false;
  let isDue = false;
  const stop = (): void => {
    prototype.drawArraysInstanced = draw;
  };

  const look = (gl: WebGL2RenderingContext): void => {
    isDue = false;
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
    const now = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, now);
    if (!hasPressed) {
      before = now;
      globalThis.paceKnowsPicture = true;
      return;
    }
    if (now.length === before.length && now.every((value, index) => value === before[index]))
      return;
    stop();
    setTimeout(() => {
      const at = performance.timeOrigin + performance.now();
      void globalThis.paceReport({ type: 'reaction', at });
    });
  };
  prototype.drawArraysInstanced = function (...parameters) {
    draw.apply(this, parameters);
    if (isDue) return;
    isDue = true;
    // Once everything is drawn, and before the browser empties the canvas.
    queueMicrotask(() => {
      look(this);
    });
  };

  const press = ({ key }: KeyboardEvent): void => {
    if (key === 'Control' || key === 'Meta') return;
    removeEventListener('keydown', press, { capture: true });
    hasPressed = true;
    // Looking takes time that other ways must not pay for.
    setTimeout(stop, 1_000);
  };
  addEventListener('keydown', press, { capture: true });
}

/** Two pictures later everything the key has caused is on the screen. */
export function drawn(page: Page): Promise<unknown> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      }),
  );
}

/**
 * For a key that changes only the canvas. Without it, the first reaction would be the texts for
 * screen readers, which follow the picture later on purpose. The board has to be at rest.
 */
export async function expectPicture(page: Page): Promise<void> {
  const size = page.viewportSize();
  if (size === null) throw new Error('The page has no fixed size');
  // The board only draws what has changed. Another size and back gives a picture to compare with.
  await page.setViewportSize({ ...size, height: size.height - 1 });
  await drawn(page);
  await page.evaluate(observePicture);
  await page.setViewportSize(size);
  await page.waitForFunction(() => globalThis.paceKnowsPicture);
  await drawn(page);
}

/** What goes on after a way is done and gets a line of its own. */
export interface Aftermath {
  readonly way: string;
  readonly wait: () => Promise<unknown>;
  /** Ends with the last answer instead of the end of waiting. */
  readonly untilLastAnswer?: boolean;
}

export interface MeasuredWay {
  readonly act: () => Promise<unknown>;
  readonly done: () => Promise<unknown>;
  readonly after?: Aftermath | undefined;
}

export interface Watch {
  /** Does something and measures until it is done. Tells whether it was done in time. */
  readonly measure: (way: string, round: number, steps: MeasuredWay) => Promise<boolean>;
}

type Answered = Asked & { readonly at: number };
interface Running {
  readonly request: Request;
  readonly answer: Promise<Answered>;
}

const giveUpAfter = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

const succeeds = (what: Promise<unknown>): Promise<boolean> =>
  what.then(
    () => true,
    () => false,
  );

/** What the browser asks the server for. */
class Requests {
  running: Running[] = [];
  readonly #started = new Map<Request, number>();
  readonly #ended = new Map<Request, PromiseWithResolvers<number>>();

  constructor(context: BrowserContext, origin: string) {
    context.on('request', (request) => {
      if (!request.url().startsWith(origin)) return;
      this.#started.set(request, Date.now());
      const end = Promise.withResolvers<number>();
      this.#ended.set(request, end);
      this.running.push({
        request,
        answer: end.promise.then((at) => this.#describe(request, at)),
      });
    });
    const finish = (request: Request): void => {
      this.#ended.get(request)?.resolve(Date.now());
    };
    context.on('requestfinished', finish);
    context.on('requestfailed', finish);
  }

  /** How they went, counted from the moment of the click. */
  answers(all: readonly Running[], clicked: number): Promise<Asked[]> {
    return Promise.all(
      all.map(({ request, answer }) =>
        Promise.race([
          answer.then(({ at, ...one }) => ({ ...one, endedMs: Math.round(at - clicked) })),
          giveUpAfter(2_000).then(() => this.#openStill(request, clicked)),
        ]),
      ),
    );
  }

  /** The browser has not handed over the end of the answer until now, even if the server is done. */
  #openStill(request: Request, clicked: number): Asked {
    const from = this.#started.get(request) ?? Date.now();
    return {
      method: request.method(),
      path: new URL(request.url()).pathname,
      status: null,
      browserMs: Date.now() - from,
      queuedMs: 0,
      endedMs: Date.now() - clicked,
      id: request.existingResponse()?.headers()['x-request-id'] ?? null,
    };
  }

  async #describe(request: Request, at: number): Promise<Answered> {
    const from = this.#started.get(request) ?? at;
    const { requestStart, responseEnd } = request.timing();
    const response = await request.response().catch(() => null);
    return {
      method: request.method(),
      path: new URL(request.url()).pathname,
      status: response?.status() ?? null,
      browserMs: Math.round(Math.max(responseEnd, at - from)),
      queuedMs: Math.round(Math.max(requestStart, 0)),
      endedMs: 0,
      at,
      id: response?.headers()['x-request-id'] ?? null,
    };
  }
}

/** The longest time in which the page stood still. */
function blockedIn(reports: readonly Report[], since: number, until: number): number {
  const blocks = reports.map((report) =>
    report.type === 'block' && report.to > since && report.from < until
      ? report.to - Math.max(report.from, since)
      : 0,
  );
  return Math.round(Math.max(0, ...blocks));
}

/** From the click, or from the beginning without one, until something changed. */
function reactionIn(
  reports: readonly Report[],
  begun: number,
): { readonly from: number; readonly firstMs: number | null } {
  const start = reports.find(({ type }) => type === 'input');
  const from = start?.type === 'input' ? start.at : begun;
  const first = reports.find((report) => report.type === 'reaction' && report.at >= from);
  return { from, firstMs: first?.type === 'reaction' ? Math.round(first.at - from) : null };
}

/** From now on the next change counts on every page. */
async function expectChange(context: BrowserContext): Promise<void> {
  await Promise.all(
    context.pages().map((page) =>
      page
        .evaluate(() => {
          globalThis.paceExpect();
        })
        .catch(() => undefined),
    ),
  );
}

export async function watch(
  context: BrowserContext,
  origin: string,
  steps: Step[],
): Promise<Watch> {
  let reports: Report[] = [];
  await context.exposeBinding('paceReport', (_source, report: Report) => {
    reports.push(report);
  });
  await context.addInitScript(observe);
  await context.addInitScript(observeBlocks);
  const requests = new Requests(context, origin);

  return {
    measure: async (way, round, { act, done, after }) => {
      reports = [];
      requests.running = [];
      await expectChange(context);
      const begun = Date.now();
      await act();
      const isDone = await succeeds(done());
      const end = Date.now();
      const count = requests.running.length;
      const isOver = after !== undefined && (await succeeds(after.wait()));
      const over = Date.now();
      const all = [...requests.running];
      // The page tells a little later, and a block ends only with the next beat.
      await giveUpAfter(300);
      const { from, firstMs } = reactionIn(reports, begun);
      const asked = await requests.answers(all, from);
      steps.push({
        ...{ way, round, firstMs, doneMs: isDone ? Math.round(end - from) : null },
        ...{ blockMs: blockedIn(reports, from, end), asked: asked.slice(0, count) },
      });
      if (after === undefined) return isDone;
      const last = Math.max(end - from, ...asked.map(({ endedMs }) => endedMs));
      const until = after.untilLastAnswer === true ? last : over - from;
      steps.push({
        ...{ way: after.way, round, firstMs: null, doneMs: isOver ? Math.round(until) : null },
        ...{ blockMs: blockedIn(reports, end, over), asked: asked.slice(count) },
      });
      return isDone;
    },
  };
}
