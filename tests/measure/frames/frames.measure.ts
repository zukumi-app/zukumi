import { cpus, loadavg } from 'node:os';
import { expect, type Page, test } from '@playwright/test';
import { connectedHub, crowdedBoard } from '../../../packages/engine/dev/reference.ts';
import { openPlayground, quiet } from '../engine/playground.ts';
import { record } from '../record.ts';
import { type Action, actions, dragObject, perform, type Summary, turnWheel } from './acting.ts';
import { largeGoal, missedBy, referenceGoal, worstOf, type Goal } from './goals.ts';

/** Only shown for comparison. The requirements limit how long it takes in the whole application. */
const OPENING = 'opening the board';

const drawing: Action = {
  name: 'drawing with the pen',
  prepare: (page) =>
    page.evaluate(() => {
      const { engine } = window.playground;
      engine.camera.jumpTo({ center: engine.camera.view.center, zoom: 1 });
      engine.setTool('stroke', false);
    }),
  act: (page) => dragObject(page, null),
};

/** Curves are cut into finer pieces when the size on the screen has doubled, all of them at once. */
const crossing: Action = {
  name: 'zooming past a step of detail',
  prepare: (page) =>
    page.evaluate(() => {
      const { camera } = window.playground.engine;
      camera.jumpTo({ center: camera.view.center, zoom: 0.45 });
    }),
  act: (page) => turnWheel(page, 0, -1, true),
};

/** From the loaded document to the last text and the last way around obstacles. */
const opening = (load: Measurement['load']): Action => ({
  name: OPENING,
  prepare: (page) =>
    page.evaluate(() => {
      window.playground.loadObjects([]);
    }),
  act: async (page) => {
    await load(page);
    await page.evaluate(() => {
      window.playground.engine.camera.show('all');
    });
    await quiet(page);
  },
});

const crowded = crowdedBoard();
const crowdedHub = crowded.objects.findIndex(({ id }) => id === crowded.hub);

const onConnectors: readonly Action[] = [
  { name: 'dragging a shape with 50 connectors', act: (page) => dragObject(page, connectedHub) },
  ...actions.filter(({ name }) => name === 'dragging everything' || name === 'moving the view'),
];

interface Measurement {
  readonly title: string;
  readonly goal: Goal;
  readonly load: (page: Page) => Promise<void>;
  readonly does: readonly Action[];
}

const reference = (count: number, notePaper: 'flat' | 'raised') => (page: Page) =>
  page.evaluate(
    ([objects, paper]) => {
      window.playground.engine.update({ notePaper: paper });
      window.playground.loadReference(objects);
    },
    [count, notePaper] as const,
  );

const measurements: readonly Measurement[] = [
  {
    title: 'reference board, 5,000 objects of all kinds',
    goal: referenceGoal,
    load: reference(5000, 'flat'),
    does: [...actions, crossing, drawing],
  },
  {
    title: 'the same with 50 connectors at one shape',
    goal: referenceGoal,
    load: async (page) => {
      await page.evaluate(() => window.playground.loadCrowded());
    },
    does: [
      {
        name: 'dragging a shape with 50 connectors',
        act: (page) => dragObject(page, crowdedHub),
      },
    ],
  },
  {
    title: 'NOT-14 AK6, the same with raised notes',
    goal: referenceGoal,
    load: reference(5000, 'raised'),
    does: [...actions, crossing, drawing],
  },
  {
    title: 'large board, 10,000 objects of all kinds',
    goal: largeGoal,
    load: reference(10_000, 'flat'),
    does: [...actions, crossing, drawing],
  },
  {
    title: 'OBJ-04 AK1, 500 connectors around obstacles',
    goal: referenceGoal,
    load: (page) =>
      page.evaluate(() => {
        window.playground.loadConnected();
      }),
    does: onConnectors,
  },
];

function verdictOn(missed: readonly string[]): string {
  return missed.length === 0 ? 'met' : `MISSED: ${missed.join(', ')}`;
}

function tableOf(results: readonly Summary[], goal: Goal, hasWindow: boolean): string[] {
  const head = ['', 'frames', 'pictures', 'median', 'p95', 'most', 'apart p95', 'slow', 'goal'];
  const rows = results.map((result) => {
    const missed = result.name === OPENING ? [] : missedBy(result, goal, hasWindow);
    return [
      result.name,
      String(result.frames),
      String(result.pictures),
      result.computingMedian.toFixed(1),
      result.computing95.toFixed(1),
      result.computingMost.toFixed(1),
      result.interval95.toFixed(1),
      `${(100 * result.slowShare).toFixed(1)} %`,
      result.name === OPENING ? 'none' : verdictOn(missed),
    ];
  });
  return [head, ...rows].map(([name = '', ...values]) =>
    ['  ', name.padEnd(38), ...values.map((value) => value.padStart(11))].join(''),
  );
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

for (const { title, goal, load, does } of measurements) {
  test(`${goal.requirement}: ${title}`, async ({ page, browser, browserName, headless }) => {
    const loadBefore = loadavg()[0] ?? NaN;
    await openPlayground(page, 'bare&count=30');

    const results = await perform(page, [opening(load), ...does], goal.slow);

    const loads = [loadBefore, loadavg()[0] ?? NaN].map((value) => value.toFixed(0)).join(' to ');
    process.stdout.write(
      [
        `\n${goal.requirement}, ${title}`,
        `  goal: computing p95 at most ${String(goal.computing95)} ms, at most 5 % of the pictures above ${String(goal.slow)} ms, longest ${String(goal.intervalMost)} ms`,
        `  ${browserName} ${browser.version()}, ${headless ? 'without a window' : 'with a window'}, ${await rendererOf(page)}`,
        `  ${cpus()[0]?.model ?? ''}, ${String(cpus().length)} cores, load ${loads}`,
        '  times in ms, computing first',
        ...tableOf(results, goal, !headless),
        '',
      ].join('\n'),
    );
    const counting = results.filter(({ name }) => name !== OPENING);
    record(...worstOf(counting, goal, title, !headless));
    const missed = counting.filter((result) => missedBy(result, goal, !headless).length > 0);
    expect(missed.map(({ name }) => name)).toEqual([]);
  });
}
