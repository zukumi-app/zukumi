import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { viewOf } from '../board/test-support';
import { runPlugin } from '../worker/run-plugin';
import { answerTo, markdown, setUp, wordsIn } from './test-support';
import { readStill } from './text-readings';

vi.mock('../worker/run-plugin');

const run = vi.mocked(runPlugin, { partial: true });
const reported = vi.fn();

/** Of these, ten fill one run. */
const textsWith = (word: string) =>
  Array.from({ length: 50 }, (_, index) =>
    markdown(`text-${String(index)}`, `# ${`${word} `.repeat(1_600)}`),
  );
const texts = textsWith('Party');
const ids = texts.map(({ id }) => id);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('reportError', reported);
  run.mockImplementation((_, { content }) => Promise.resolve(answerTo(content)));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** Long enough for all runs. */
const passAll = () => vi.advanceTimersByTimeAsync(20_000);

/** The first text of a run keeps the plugin busy for good. */
function busy(...[, , options]: Parameters<typeof runPlugin>) {
  options?.onProgress?.(0);
  return new Promise<never>((_, reject) => {
    options?.signal?.addEventListener('abort', () => {
      reject(new DOMException('Nobody waits any more', 'AbortError'));
    });
  });
}

/** The browser counts by a clock of its own, which stands still for a test. */
function countTime() {
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((time) => {
    const limit = new AbortController();
    setTimeout(() => {
      limit.abort();
    }, time);
    return limit.signal;
  });
}

/** Stands for a device on which a run is over before a plugin has read so many characters. */
function slowDevice(...[, { content }]: Parameters<typeof runPlugin>) {
  const characters = content.reduce((sum, { text }) => sum + text.length, 0);
  return characters > 200_000
    ? Promise.reject(new DOMException('Too slow', 'TimeoutError'))
    : Promise.resolve(answerTo(content));
}

describe('more texts than one run has time for', () => {
  it('should all be shown', async () => {
    run.mockImplementation(slowDevice);
    const { readings, shown } = setUp(...texts);

    readings.changed(ids);
    await passAll();

    expect(shown.at(-1)?.size).toBe(texts.length);
    expect(reported).not.toHaveBeenCalled();
  });

  it('should all be read on a board that stands still', async () => {
    run.mockImplementation(slowDevice);

    const readings = await readStill(viewOf(...texts), () => true);

    expect(readings.size).toBe(texts.length);
  });

  it('with one changed before its run begins should never show its older words', async () => {
    const { readings, change, shown, wordsOf } = setUp(markdown('last', '# Party'));
    readings.changed(['last']);
    await passAll();
    change(...texts, markdown('last', '# Garden'));

    change(markdown('last', '# Cake'));
    await passAll();

    expect(shown.map((then) => wordsIn(then.get('last')))).not.toContainEqual(['Garden']);
    expect(wordsOf('last')).toEqual(['Cake']);
  });

  it('with all of a run gone before it begins should start no worker for it', async () => {
    const { readings, remove } = setUp(...texts);
    readings.changed(ids);

    remove(...ids.slice(10));
    await passAll();

    expect(run).toHaveBeenCalledOnce();
  });
});

describe('a run that takes too long', () => {
  beforeEach(countTime);

  it('should be the last one for now and leave the characters of the texts behind it', async () => {
    const { readings, change, shown } = setUp(...texts);
    readings.changed(ids);
    await passAll();
    run.mockClear();
    run.mockImplementationOnce(busy);

    change(...textsWith('Lamps'));
    await passAll();

    // Those that it had taken along get another one without the text that has kept it busy.
    expect(run).toHaveBeenCalledTimes(2);
    expect([...(shown.at(-1)?.keys() ?? [])]).toEqual(ids.slice(1, 10));
    expect(reported).toHaveBeenCalledOnce();
  });

  it('should be the last one on a board that stands still, too', async () => {
    run.mockImplementationOnce(busy);

    const reading = readStill(viewOf(...texts), () => true);
    await passAll();

    expect([...(await reading).keys()]).toEqual(ids.slice(1, 10));
    expect(run).toHaveBeenCalledTimes(2);
  });
});
