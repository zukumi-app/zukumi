import { cpus, loadavg } from 'node:os';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { connect, type Database } from '../../../apps/server/src/database/database.ts';
import { pairsOf } from '../../../packages/model/src/index.ts';
import { quiet } from '../engine/playground.ts';
import { dragObject, measure, type Summary, turnWheel } from '../frames/acting.ts';
import { referenceGoal, worstOf } from '../frames/goals.ts';
import { type Measured, record } from '../record.ts';
import { largeBoard, type MeasuredBoard, referenceObjects, smallBoard } from './boards.ts';
import { hasSettled, observeOpening, observeSurroundings } from './opening.ts';
import { address } from './stack.ts';

/** The reference network of the quality requirements. */
const network = { latency: 40, bytesPerSecond: 20_000_000 / 8 };
const rounds = Number(process.env['MEASURED_ROUNDS'] ?? '3');

interface Visit {
  readonly notes: number;
  readonly usable: number;
  readonly drawn: number;
  readonly documentLoaded: number;
  readonly documentTransfer: number;
  readonly documentKilobytes: number;
}

let database: Database;

test.beforeAll(() => {
  database = connect(process.env['MEASURED_DATABASE'] ?? '');
});

test.afterAll(async () => {
  await database.destroy();
});

/** Opens the board, measures until the page is quiet and proves that it can be used. */
async function visit(page: Page, board: string, slowdown: number): Promise<Visit> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Network.enable');
  await devtools.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: network.latency,
    downloadThroughput: network.bytesPerSecond,
    uploadThroughput: network.bytesPerSecond,
  });
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: slowdown });
  await page.addInitScript(observeOpening);
  await page.addInitScript(observeSurroundings);
  const viewSaved = page.waitForResponse((response) => response.url().endsWith('/visit'));

  await page.goto(`/boards/${board}`);
  await page
    .waitForFunction(hasSettled, undefined, { polling: 100, timeout: 90_000 })
    .catch(async (cause: unknown) => {
      const state = await page.evaluate(() => ({ ...window.opening, now: performance.now() }));
      throw new Error(`The board has not settled: ${JSON.stringify(state)}`, { cause });
    });

  const measured = await page.evaluate(() => {
    const { notesAt, toolbarAt, liveAt, drawnAt, busyUntil } = window.opening;
    const transfer = performance
      .getEntriesByType('resource')
      .find(({ name }) => name.endsWith('/document'));
    if (!(transfer instanceof PerformanceResourceTiming)) throw new Error('No document was loaded');
    return {
      notes: notesAt ?? NaN,
      usable: Math.max(notesAt ?? NaN, toolbarAt ?? NaN, liveAt ?? NaN, busyUntil),
      drawn: drawnAt,
      documentLoaded: transfer.responseEnd,
      documentTransfer: transfer.responseEnd - transfer.requestStart,
      documentKilobytes: transfer.encodedBodySize / 1000,
    };
  });
  await viewSaved;
  await page.locator('[data-object]').first().click({ force: true });
  await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
  return measured;
}

async function signIn(context: BrowserContext): Promise<void> {
  const response = await context.request.post('/auth/demo', {
    data: { person: 'mira' },
    headers: { origin: address },
  });
  expect(response.status()).toBe(200);
}

function rendererOf(page: Page): Promise<string> {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const names = gl?.getExtension('WEBGL_debug_renderer_info');
    return names !== null && names !== undefined
      ? String(gl?.getParameter(names.UNMASKED_RENDERER_WEBGL))
      : 'unknown';
  });
}

function describeVisits(title: string, visits: readonly Visit[]): string {
  const line = (name: string, key: keyof Visit): string => {
    const sorted = visits.map((one) => one[key]).toSorted((a, b) => a - b);
    const middle = sorted[Math.floor(sorted.length / 2)] ?? NaN;
    return `    ${name}: ${middle.toFixed(0)} (${(sorted[0] ?? NaN).toFixed(0)} to ${(sorted.at(-1) ?? NaN).toFixed(0)})`;
  };
  return [
    `  ${title}, median (range) in ms`,
    line('document loaded', 'documentLoaded'),
    line('document on its way', 'documentTransfer'),
    line('document, kB', 'documentKilobytes'),
    line('first notes visible', 'notes'),
    line('usable', 'usable'),
    line('all texts drawn', 'drawn'),
  ].join('\n');
}

interface Goals {
  readonly text: string;
  /** What each visit may take, in milliseconds. */
  readonly first: Partial<Record<keyof Visit, number>>;
  readonly second: Partial<Record<keyof Visit, number>>;
}

const smallGoals: Goals = {
  text: 'usable after 3 s, on later visits after 1.5 s',
  first: { usable: 3000 },
  second: { usable: 1500 },
};
const largeGoals: Goals = {
  text: 'first objects after 3 s, usable after 6 s',
  first: { notes: 3000, usable: 6000 },
  second: {},
};

function recordVisit(
  { requirement, subject }: MeasuredBoard,
  slowdown: number,
  goals: Goals,
  visits: { readonly first: Visit; readonly second: Visit },
): void {
  const values = (['first', 'second'] as const).flatMap((which) =>
    pairsOf(goals[which]).map(([key, limit = null]): Measured => ({
      ...{ requirement, unit: 'ms', limit, key: `${key}, ${which} visit` },
      subject: slowdown === 1 ? subject : `${subject}, processor ${String(slowdown)} times slower`,
      value: visits[which][key],
    })),
  );
  record(...values);
}

/** Starts without any stored file, unlike the second visit. */
async function visitTwice<T>(
  browser: Browser,
  board: string,
  slowdown: number,
  finish: (page: Page) => Promise<T>,
): Promise<{ first: Visit; second: Visit; finished: T }> {
  await database.deleteFrom('board_visit').execute();
  const context = await browser.newContext();
  await signIn(context);
  const firstPage = await context.newPage();
  const first = await visit(firstPage, board, slowdown);
  await firstPage.close();
  const page = await context.newPage();
  const second = await visit(page, board, slowdown);
  const finished = await finish(page);
  await context.close();
  return { first, second, finished };
}

async function create(browser: Browser, { create: fill }: MeasuredBoard): Promise<string> {
  const context = await browser.newContext();
  await signIn(context);
  const board = await fill(database, context.request);
  await context.close();
  return board;
}

function describeMachine(browser: Browser, renderer: string, loadBefore: number): string[] {
  const load = [loadBefore, loadavg()[0] ?? NaN].map((value) => value.toFixed(0)).join(' to ');
  return [
    `  ${cpus()[0]?.model ?? ''}, ${String(cpus().length)} cores, load ${load}`,
    `  Chromium ${browser.version()}, ${renderer}`,
    `  image ${process.env['MEASURED_IMAGE'] ?? ''}`,
  ];
}

// The slowdown only hints at weaker machines, it does not replace the reference device.
for (const [measured, goals] of [
  [smallBoard, smallGoals],
  [largeBoard, largeGoals],
] as const) {
  for (const slowdown of [1, 4]) {
    const title = `${measured.requirement}: ${measured.subject}, processor slowed down ${String(slowdown)} times`;
    test(title, async ({ browser }) => {
      const loadBefore = loadavg()[0] ?? NaN;
      const board = await create(browser, measured);
      const first: Visit[] = [];
      const second: Visit[] = [];
      let renderer = '';

      for (let round = 0; round < rounds; round += 1) {
        const visits = await visitTwice(browser, board, slowdown, rendererOf);
        first.push(visits.first);
        second.push(visits.second);
        renderer = visits.finished;
        recordVisit(measured, slowdown, goals, visits);
      }

      process.stdout.write(
        [
          `\n${title}`,
          `  goal on the reference device: ${goals.text}`,
          ...describeMachine(browser, renderer, loadBefore),
          describeVisits('first visit', first),
          describeVisits('second visit', second),
          '',
        ].join('\n'),
      );
    });
  }
}

/** The same as on the board of the engine alone, but with everything the application adds. */
async function work(page: Page): Promise<Summary[]> {
  const results: Summary[] = [];
  for (const [name, act] of [
    ['moving the view', () => turnWheel(page, 2, 1.5)],
    ['dragging one object', () => dragObject(page, null)],
    ['zooming in', () => turnWheel(page, 0, -8, true)],
  ] as const) {
    await quiet(page);
    results.push(await measure(page, name, act, referenceGoal.slow));
  }
  return results;
}

test(`${referenceObjects.requirement}: ${referenceObjects.subject}`, async ({
  browser,
  headless,
}) => {
  const loadBefore = loadavg()[0] ?? NaN;
  const { subject } = referenceObjects;
  const board = await create(browser, referenceObjects);
  const first: Visit[] = [];
  const second: Visit[] = [];
  const lines: string[] = [];
  let renderer = '';
  const workAndLook = async (page: Page): ReturnType<typeof work> => {
    renderer = await rendererOf(page);
    return work(page);
  };

  for (let round = 0; round < rounds; round += 1) {
    const visits = await visitTwice(browser, board, 1, workAndLook);
    first.push(visits.first);
    second.push(visits.second);
    record(
      ...worstOf(visits.finished, referenceGoal, subject, !headless),
      {
        ...{ requirement: '', subject, key: 'notes, first visit', unit: 'ms', limit: null },
        value: visits.first.notes,
      },
      {
        ...{ requirement: '', subject, key: 'usable, first visit', unit: 'ms', limit: null },
        value: visits.first.usable,
      },
    );
    lines.push(
      ...visits.finished.map(
        ({ name, computing95, slowShare }) =>
          `    ${name}: computing p95 ${computing95.toFixed(1)} ms, ${(100 * slowShare).toFixed(1)} % slow`,
      ),
    );
  }

  process.stdout.write(
    [
      `\n${subject}, ${headless ? 'without a window' : 'with a window'}`,
      ...describeMachine(browser, renderer, loadBefore),
      describeVisits('first visit', first),
      describeVisits('second visit', second),
      '  at work, one line per round and action',
      ...lines,
      '',
    ].join('\n'),
  );
});
