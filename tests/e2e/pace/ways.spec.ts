import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, type BrowserContext } from '@playwright/test';
import { isNumber, isText } from '../../../scripts/json.ts';
import { messageIn } from '../answers.ts';
import { test } from '../real-server.ts';
import { address, project } from '../stack.ts';
import { boardWays } from './board-ways.ts';
import { fillOverview, prepareBoards, type Boards } from './boards.ts';
import { fillCache, keptIn, untilFree, wanted } from './full-cache.ts';
import { describeWays, expectedWays, judge, type TimedStep } from './limits.ts';
import { patience, Run } from './run.ts';
import { sessionWays } from './session-ways.ts';
import type { Step } from './steps.ts';
import { workOnBoard } from './work-ways.ts';

// Outside of the results, which every run empties. Filling a profile takes longer than measuring.
const folder =
  process.env['ZUKUMI_PACE'] ?? resolve(import.meta.dirname, '../../../node_modules/.pace');
const rounds = Number(process.env['ZUKUMI_PACE_ROUNDS'] ?? 5);
/** All ways, or only `session` for signing in and out. */
const part = process.env['ZUKUMI_PACE_PART'] ?? 'all';

/** How long the servers took for each request, by its id. */
function serverTimes(since: string): Map<string, number> {
  const times = new Map<string, number>();
  for (const instance of [1, 2]) {
    const name = `${project}-server-${String(instance)}`;
    const log = execFileSync('docker', ['logs', '--since', since, name], {
      maxBuffer: 512 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const line of log.toString().split('\n')) {
      if (!line.includes('"requestId"')) continue;
      const { requestId, durationMs } = messageIn(line);
      if (isText(requestId) && isNumber(durationMs)) times.set(requestId, durationMs);
    }
  }
  return times;
}

async function save(
  name: string,
  steps: readonly Step[],
  times: ReadonlyMap<string, number>,
): Promise<readonly TimedStep[]> {
  const complete = steps.map((step) => ({
    ...step,
    asked: step.asked.map((one) => ({
      ...one,
      serverMs: one.id === null ? null : (times.get(one.id) ?? null),
    })),
  }));
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, `${name}.json`), JSON.stringify(complete, null, 1));
  return complete;
}

function namesFor(run: string): Boards {
  // First by name, so that they are on the first page of the overview however many boards there are.
  return { small: `A small ${run}`, large: `A large ${run}`, pictured: `A pictured ${run}` };
}

async function signInOnPage(run: Run, round: number): Promise<void> {
  await run.page.goto('/sign-in');
  const mira = run.page.getByRole('button', { name: 'Mira Sandhoff' });
  await mira.waitFor(patience);
  const isIn = await run.measure('Sign in', round, {
    act: () => mira.click(),
    done: () => run.overview('Mira Sandhoff'),
  });
  if (isIn) return;
  await run.startAgain();
  await run.signInAs('mira');
  await run.overview('Mira Sandhoff');
}

async function goAllWays(run: Run, round: number, guestBoard: string): Promise<void> {
  await signInOnPage(run, round);
  if (part === 'all') {
    await boardWays(run, round);
    await workOnBoard(run, round);
    await run.page.goto('/');
    await run.overview('Mira Sandhoff');
  }
  await sessionWays(run, round, guestBoard);
}

/** The profile has to be as full as that of somebody who has used the browser for years. */
async function checkCache(profile: string, browser: string): Promise<void> {
  const kept = await keptIn(profile);
  test.info().annotations.push({ type: 'cache', description: JSON.stringify(kept) });
  process.stdout.write(`cache of ${browser}: ${JSON.stringify(kept)}\n`);
  expect(kept.files).toBeGreaterThanOrEqual(wanted.files);
  expect(kept.bytes).toBeGreaterThanOrEqual(wanted.bytes);
}

/** Tells what was measured and holds it against the limits. */
async function judgeRun(
  profile: string,
  browserName: string,
  measured: readonly TimedStep[],
): Promise<void> {
  process.stdout.write(`load at the end: ${loadavg().join(' ')}\n`);
  process.stdout.write(`${browserName}: ${describeWays(measured)}\n`);
  const left = await keptIn(profile);
  process.stdout.write(`cache of ${browserName} at the end: ${JSON.stringify(left)}\n`);
  expect(left.files).toBeGreaterThanOrEqual(wanted.files);
  expect(judge(measured, expectedWays(part, rounds))).toEqual([]);
}

test('Q-05: with a full cache every way through the application should stay quick', async ({
  playwright,
  browserName,
  launchOptions,
  signIn,
  watched,
}) => {
  const id = crypto.randomUUID().slice(0, 6);
  const since = new Date().toISOString();
  const names = namesFor(id);
  const helper = await signIn('mira');
  await fillOverview(helper, address, 100);
  const guestBoard = await prepareBoards(helper, address, names);

  const profile = join(folder, `profile-${browserName}`);
  const open = async (): Promise<BrowserContext> => {
    await untilFree(profile);
    const context = await playwright[browserName].launchPersistentContext(profile, {
      ...launchOptions,
      baseURL: address,
      locale: 'en-GB',
      acceptDownloads: true,
      args: browserName === 'chromium' ? ['--disk-cache-size=2000000000'] : [],
      firefoxUserPrefs: {
        ...launchOptions.firefoxUserPrefs,
        'browser.cache.disk.enable': true,
      },
    });
    watched.watch(context);
    return context;
  };
  await fillCache(profile, open);
  await checkCache(profile, browserName);

  const steps: Step[] = [];
  const run = await Run.begin({ id, names, helper, steps, open });

  process.stdout.write(`load at the start: ${loadavg().join(' ')}\n`);
  let measured: readonly TimedStep[];
  try {
    for (let round = 1; round <= rounds; round += 1) {
      await goAllWays(run, round, guestBoard);
      process.stdout.write(`round ${String(round)} of ${browserName} done\n`);
    }
  } finally {
    measured = await save(browserName, steps, serverTimes(since));
    await run.page
      .screenshot({ path: join(folder, `end-${browserName}.png`) })
      .catch(() => undefined);
    await run.context.close();
  }
  await judgeRun(profile, browserName, measured);
});
