import type { BoardObject, Id } from '@zukumi/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import type { TextToRead } from '../worker/plugin-jobs';
import { runPlugin } from '../worker/run-plugin';
import { answerTo, BROKEN, markdown, setUp, wordsIn } from './test-support';
import { readStill } from './text-readings';

vi.mock('../worker/run-plugin');

const run = vi.mocked(runPlugin, { partial: true });
const reported = vi.fn();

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

/** Long enough for one run. */
const passPause = () => vi.advanceTimersByTimeAsync(300);

it('with a text that asks for it should show its words without their signs', async () => {
  const { readings, wordsOf } = setUp(markdown('a', '# Party'));

  readings.changed(['a']);
  await passPause();

  expect(wordsOf('a')).toEqual(['Party']);
});

it('with the same words back from the server should not read them again', async () => {
  const { readings, change } = setUp(markdown('a', '# Party'));
  readings.changed(['a']);
  await passPause();

  change(markdown('a', '# Party'));
  await passPause();

  expect(run).toHaveBeenCalledOnce();
});

it('with the same words back while they are read should show them after one run', async () => {
  const { readings, change, wordsOf } = setUp(markdown('a', '# Party'));
  readings.changed(['a']);

  change(markdown('a', '# Party'));
  await passPause();
  await passPause();

  expect(run).toHaveBeenCalledOnce();
  expect(wordsOf('a')).toEqual(['Party']);
});

it('with only plain texts should start no worker', async () => {
  const { readings, shown } = setUp(boardObject('text', {}, { id: 'a', text: '# Party' }));

  readings.changed(['a']);
  await passPause();

  expect(run).not.toHaveBeenCalled();
  expect(shown).toEqual([]);
});

it('with several texts at once should start one worker for all of them', async () => {
  const { readings, wordsOf } = setUp(markdown('a', '# Party'), markdown('b', '# Garden'));

  readings.changed(['a', 'b']);
  await passPause();

  expect(run).toHaveBeenCalledOnce();
  expect([wordsOf('a'), wordsOf('b')]).toEqual([['Party'], ['Garden']]);
});

it('with a text changed during a run should never show an answer to its older words', async () => {
  const { readings, change, shown, wordsOf } = setUp(markdown('a', '# Party'));
  const { promise, resolve } = Promise.withResolvers<ReturnType<typeof answerTo>>();
  run.mockReturnValueOnce(promise);
  readings.changed(['a']);

  change(markdown('a', '# Garden'));
  resolve(answerTo([{ readAs: 'markdown', language: 'auto', text: '# Party' }]));
  await passPause();

  expect(shown.map((readingsThen) => wordsIn(readingsThen.get('a')))).not.toContainEqual(['Party']);
  expect(wordsOf('a')).toEqual(['Garden']);
});

describe('a text that somebody else goes on writing while it is read', () => {
  async function writtenBy(...texts: string[]) {
    const board = setUp(markdown('a', '# Party'));
    board.readings.changed(['a']);
    await passPause();
    const { promise, resolve } = Promise.withResolvers<ReturnType<typeof answerTo>>();
    run.mockReturnValueOnce(promise);
    for (const text of texts) board.change(markdown('a', text));
    resolve(answerTo([{ readAs: 'markdown', language: 'auto', text: texts[0] ?? '' }]));
    await vi.advanceTimersByTimeAsync(0);
    return board;
  }

  it('should not stay behind until they are done', async () => {
    const { wordsOf } = await writtenBy('# Party o', '# Party on');

    expect(wordsOf('a')).toEqual(['Party o']);
  });

  it('should say in which characters its words were found', async () => {
    const { shown } = await writtenBy('# Party o', '# Party on');

    expect(shown.at(-1)?.get('a')?.foundIn).toBe('# Party o');
  });

  it('should keep its words if they are back by then', async () => {
    const { wordsOf } = await writtenBy('# Garden', '# Party');

    expect(wordsOf('a')).toEqual(['Party']);
  });
});

it('with another language chosen for a program should read it anew', async () => {
  const text = 'pass = 1';
  const program = (language: TextToRead['language']): BoardObject =>
    boardObject('text', { readAs: 'code', language }, { id: 'a', text });
  const { readings, change } = setUp(program('auto'));
  readings.changed(['a']);
  await passPause();

  change(program('python'));
  await passPause();

  expect(run.mock.calls.map(([, { content }]) => content)).toEqual([
    [{ readAs: 'code', language: 'auto', text }],
    [{ readAs: 'code', language: 'python', text }],
  ]);
});

it('with another form chosen during a run should never show the answer for the form before', async () => {
  const code = boardObject('text', { readAs: 'code' }, { id: 'a', text: '# Party' });
  const { readings, change, shown, wordsOf } = setUp(code);
  readings.changed(['a']);
  await passPause();
  const { promise, resolve } = Promise.withResolvers<ReturnType<typeof answerTo>>();
  run.mockReturnValueOnce(promise);
  change(markdown('a', '# Party'));
  await passPause();

  change({ ...code, texts: markdown('a', '# Party 2').texts });
  resolve(answerTo([{ readAs: 'markdown', language: 'auto', text: '# Party' }]));
  await passPause();

  expect(shown.map((then) => wordsIn(then.get('a')))).not.toContainEqual(['Party']);
  expect(wordsOf('a')).toEqual(['# Party 2']);
});

it('with a text that is gone or plain again should forget its words', async () => {
  const { readings, change, remove, shown } = setUp(markdown('a', '# A'), markdown('b', '# B'));
  readings.changed(['a', 'b']);
  await passPause();

  remove('a');
  change(boardObject('text', {}, { id: 'b', text: '# B' }));

  expect(shown.at(-1)).toEqual(new Map());
});

it('with the plugin switched off should show the characters, whatever is still on its way', async () => {
  const { readings, switchOn, shown } = setUp(markdown('a', '# Party'), markdown('b', '# Garden'));
  readings.changed(['a']);
  await passPause();
  readings.changed(['b']);

  switchOn();
  await passPause();

  expect(shown.at(-1)).toEqual(new Map());
});

it('with the plugin switched on again should read the texts anew', async () => {
  const { readings, switchOn, wordsOf } = setUp(markdown('a', '# Party'));
  readings.changed(['a']);
  await passPause();
  switchOn();

  switchOn('markdown');
  await passPause();

  expect(wordsOf('a')).toEqual(['Party']);
});

it('without the page any more should show nothing', async () => {
  const { readings, shown } = setUp(markdown('a', '# Party'));

  readings.changed(['a']);
  readings.close();
  await passPause();

  expect(shown).toEqual([]);
});

describe('a text that no plugin can read', () => {
  it('should show its characters and leave the other texts alone', async () => {
    const { readings, wordsOf } = setUp(markdown('a', BROKEN), markdown('b', '# Garden'));

    readings.changed(['a', 'b']);
    await passPause();

    expect([wordsOf('a'), wordsOf('b')]).toEqual([undefined, ['Garden']]);
  });

  it('should be reported once and without its words', async () => {
    const { readings, change } = setUp(markdown('a', BROKEN));
    readings.changed(['a']);
    await passPause();

    change(markdown('a', BROKEN));
    await passPause();

    expect(run).toHaveBeenCalledOnce();
    expect(reported.mock.calls).toEqual([[new Error('A plugin could not read a text')]]);
  });

  it('should not take the others along if the worker breaks down over it', async () => {
    run.mockImplementationOnce((...[, , options]) => {
      options?.onProgress?.(1 / 3);
      return Promise.reject(new Error('The worker broke down'));
    });
    const texts = [markdown('a', '# Party'), markdown('b', '# Cake'), markdown('c', '# Garden')];
    const { readings, wordsOf } = setUp(...texts);

    readings.changed(['a', 'b', 'c']);
    await passPause();

    expect(['a', 'b', 'c'].map(wordsOf)).toEqual([['Party'], undefined, ['Garden']]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(reported).toHaveBeenCalledOnce();
  });

  it.each([
    ['breaks down', () => Promise.reject(new Error('The worker broke down'))],
    ['answers nothing at all', () => Promise.resolve({ items: [] })],
  ])('with a worker that %s should be read again once it has changed', async (_, answer) => {
    run.mockImplementationOnce(answer);
    const { readings, change, wordsOf } = setUp(markdown('a', '# Party'));
    readings.changed(['a']);
    await passPause();
    const before = wordsOf('a');

    change(markdown('a', '# Garden'));
    await passPause();

    expect([before, wordsOf('a')]).toEqual([undefined, ['Garden']]);
    expect(reported).toHaveBeenCalledOnce();
  });
});

describe('a board that stands still', () => {
  const readIn = async (...objects: BoardObject[]) => {
    const readings = await readStill(viewOf(...objects), () => true);
    return [...readings].map(([id, reading]) => [id, wordsIn(reading)]);
  };

  it('should be read in one run, without what no plugin can read', async () => {
    const texts = [markdown('a', '# Party'), markdown('b', BROKEN), markdown('c', '# Garden')];

    expect(await readIn(...texts)).toEqual([
      ['a', ['Party']],
      ['c', ['Garden']],
    ]);
    expect(run).toHaveBeenCalledOnce();
  });

  it('with an empty list that claims to be endless should read nothing and go on', async () => {
    // A copy of such a list would take minutes.
    const content = new Array<string>(4_294_967_295);
    run.mockResolvedValue({ content, items: [] });

    expect(await readIn(markdown('a', '# Party'))).toEqual([]);
  });

  it('with only plain texts should start no worker', async () => {
    expect(await readIn(boardObject('text', {}, { id: 'a', text: '# Party' }))).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('a text in which the person writes', () => {
  async function writingIn(id: Id, ...objects: BoardObject[]) {
    const board = setUp(...objects);
    board.readings.changed([id]);
    await passPause();
    board.person.writesIn = id;
    return {
      ...board,
      leave: () => {
        board.person.writesIn = null;
        board.readings.left(id);
      },
    };
  }

  it('should wait until they are done', async () => {
    const { change, leave, wordsOf } = await writingIn('a', markdown('a', '# Party'));
    change(markdown('a', '# Garden'));
    await passPause();
    const during = run.mock.calls.length;

    leave();
    await passPause();

    expect(during).toBe(1);
    expect(wordsOf('a')).toEqual(['Garden']);
  });

  it('should not turn into its older words when they are done', async () => {
    const { change, leave, shown } = await writingIn('a', markdown('a', '# Party'));
    change(markdown('a', '# Garden'));

    leave();

    expect(shown.at(-1)?.get('a')?.isOutdated).toBe(true);
  });

  it('should show its page again if they take their change back while it is read', async () => {
    const { change, leave, wordsOf } = await writingIn('a', markdown('a', '# Party'));
    change(markdown('a', '# Garden'));
    leave();

    change(markdown('a', '# Party'));
    await passPause();

    expect(wordsOf('a')).toEqual(['Party']);
  });

  it('should show its page at once if they have changed nothing', async () => {
    const { leave, wordsOf } = await writingIn('a', markdown('a', '# Party'));

    leave();
    await passPause();

    expect(run).toHaveBeenCalledOnce();
    expect(wordsOf('a')).toEqual(['Party']);
  });
});

it('with a program changed back while it is read should still know its language', async () => {
  const program = (text: string) => boardObject('text', { readAs: 'code' }, { id: 'a', text });
  const { change, person, readings, shown } = setUp(program('select 1'));
  readings.changed(['a']);
  await passPause();
  person.writesIn = 'a';
  change(program('{ "a": 1 }'));
  person.writesIn = null;
  readings.left('a');

  change(program('select 1'));
  await passPause();

  expect(shown.at(-1)?.get('a')).toMatchObject({ language: 'sql', isOutdated: false });
});
