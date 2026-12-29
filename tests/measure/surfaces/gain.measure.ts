import { execFileSync } from 'node:child_process';
import { cpus, loadavg } from 'node:os';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { percentile } from '../frames/acting.ts';
import { openBench } from './open-page.ts';
import type { Kind } from './page/kernels.ts';
import type { Action } from './page/measuring.ts';

const FRAMES = 200;
/** Alternating rounds, so that a machine that gets warm does not favour one of them. */
const ROUNDS = 3;
const kinds: readonly Kind[] = ['webgl2', 'webgpu'];
const actions: readonly Action[] = ['moving', 'zooming', 'dragging', 'changing'];

const cases = [
  { objects: 1000, slowdown: 1 },
  { objects: 5000, slowdown: 1 },
  { objects: 10_000, slowdown: 1 },
  { objects: 5000, slowdown: 4 },
] as const;

/** Megabytes that the process for the graphics holds. Null where the browser does not name it. */
async function graphicsMemory(browser: Browser, isChromium: boolean): Promise<number | null> {
  if (!isChromium) return null;
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  await session.detach();
  const graphics = processInfo.find(({ type }) => type === 'GPU');
  if (graphics === undefined) return null;
  const size = execFileSync('ps', ['-o', 'rss=', '-p', String(graphics.id)], { encoding: 'utf8' });
  return Number(size) / 1024;
}

const shown = (value: number | null): string => (value === null ? 'unknown' : value.toFixed(2));

/** One board, opened anew, with everything people do on it. */
async function measure(
  page: Page,
  kind: Kind,
  { objects, slowdown }: (typeof cases)[number],
  memory: () => Promise<number | null>,
): Promise<string[]> {
  await openBench(page);
  if (slowdown > 1) {
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: slowdown });
  }
  const look = { theme: 'light', paper: 'flat', zoom: 0.25 } as const;
  const first = await page.evaluate((load) => window.surfaceBench.open(load), {
    ...{ kind, objects, look },
  });
  const lines = [
    `  ${kind}, first picture: opened ${shown(first.opened)}, drawn ${shown(first.drawn)}`,
  ];
  for (const action of actions) {
    const { computing, whole } = await page.evaluate(
      ([name, frames]) => window.surfaceBench.run(name, frames),
      [action, FRAMES] as const,
    );
    expect(computing).toHaveLength(FRAMES);
    const [middle, high] = [0.5, 0.95].map((share) =>
      [computing, whole].map((values) => shown(percentile(values, share))).join(' / '),
    );
    lines.push(`  ${kind}, ${action}: p50 ${middle ?? ''}, p95 ${high ?? ''}`);
  }
  lines.push(`  ${kind}, memory of the graphics process in MB: ${shown(await memory())}`);
  await page.evaluate(() => {
    window.surfaceBench.close();
  });
  return lines;
}

for (const load of cases) {
  const name = `${String(load.objects)} objects${load.slowdown > 1 ? ', slow processor' : ''}`;
  test(`PER-10: ${name}, both ways`, async ({ page, browser, browserName }) => {
    const isChromium = browserName === 'chromium';
    await openBench(page);
    const lines: string[] = [];
    const offered: Kind[] = [];
    for (const kind of kinds) {
      const card = await page.evaluate((way) => window.surfaceBench.cardOf(way), kind);
      lines.push(`  ${kind}: ${card ?? 'not offered by this browser'}`);
      if (card !== null) offered.push(kind);
    }

    for (let round = 0; round < ROUNDS; round += 1) {
      for (const kind of offered) {
        const memory = () => graphicsMemory(browser, isChromium);
        lines.push(...(await measure(page, kind, load, memory)));
      }
    }

    process.stdout.write(
      [
        `\n${name}, ms for each picture: computing / until drawn`,
        `  ${browserName} ${browser.version()}, ${cpus()[0]?.model ?? ''}, load ${(loadavg()[0] ?? NaN).toFixed(0)}`,
        ...lines,
        '',
      ].join('\n'),
    );
  });
}
