import type { EngineSettings } from '@zukumi/engine';
import type { BoardObject, Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope, nextTick, onScopeDispose, shallowRef, watch } from 'vue';
import { meOf, signedIn } from '~/session/test-support';
import { runPlugin } from '~/worker/run-plugin';
import { boardObject, runIn } from '../test-support';
import { useBoardReadings } from './readings';

vi.mock('~/worker/run-plugin');
vi.mock('~/session/session', async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const run = vi.mocked(runPlugin);
/** The answer to a heading with five letters. */
const heading = JSON.stringify([{ type: 'heading', level: 1, words: [{ start: 2, end: 7 }] }]);
let scope: EffectScope;

beforeEach(() => {
  scope = effectScope();
  signedIn.value = meOf({ plugins: ['markdown'] });
  vi.useFakeTimers();
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('watch', watch);
  vi.stubGlobal('onScopeDispose', onScopeDispose);
  run.mockImplementation((_, { content }) =>
    Promise.resolve({ content: content.map(() => heading), items: [] }),
  );
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const markdown = (text: string) => boardObject('text', { readAs: 'markdown' }, { id: 'a', text });

function setUp(object: BoardObject) {
  const board = new Map([[object.id, object]]);
  const update = vi.fn<(settings: Partial<EngineSettings>) => void>();
  const written = shallowRef<Id | null>(null);
  const ids = vi.fn(() => board.keys());
  const session = { view: { get: (id: Id) => board.get(id), ids } };
  const readings = runIn(scope, () =>
    useBoardReadings({
      desk: { engine: { update }, session },
      contents: { askAgain: () => Promise.resolve() },
      writing: { writing: { object: written } },
    }),
  );
  /** What people see in place of the characters. */
  const shown = () => update.mock.lastCall?.[0].readings?.get('a')?.parts;
  return { board, ids, readings, shown, update, written };
}

/** Long enough for two runs. */
async function pass(): Promise<void> {
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(1_000);
}

it('with a text whose signs have a meaning should tell the board what they mean', async () => {
  const { readings, shown } = setUp(markdown('# Party'));

  readings.begin();
  await pass();

  expect(shown()).toMatchObject([{ level: 1, paragraphs: [{ text: 'Party' }] }]);
});

it('with a board without such a text should start nothing', async () => {
  const { readings, update } = setUp(boardObject('text', {}, { id: 'a', text: '# Party' }));

  readings.begin();
  await pass();

  expect(update).toHaveBeenLastCalledWith({ readings: new Map() });
  expect(run).not.toHaveBeenCalled();
});

it('with the plugin switched off should show the characters from the start without going through the board', async () => {
  signedIn.value = meOf({ plugins: [] });
  const { ids, readings, update } = setUp(markdown('# Party'));

  readings.begin();
  await pass();

  expect(readings.atStart).toEqual({ readings: new Map() });
  expect(ids).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it('with the plugin switched off before the board is there should show the characters at once', async () => {
  const { readings, update } = setUp(markdown('# Party'));
  signedIn.value = meOf({ plugins: [] });

  readings.begin();
  await vi.advanceTimersByTimeAsync(0);

  expect(readings.atStart).toEqual({});
  expect(update).toHaveBeenCalledWith({ readings: new Map() });
});

it('with the plugin switched on later should read the texts that are there', async () => {
  signedIn.value = meOf({ plugins: [] });
  const { readings, shown } = setUp(markdown('# Party'));
  readings.begin();
  await pass();

  signedIn.value = meOf({ plugins: ['markdown'] });
  await nextTick();
  await pass();

  expect(shown()).toMatchObject([{ paragraphs: [{ text: 'Party' }] }]);
});

it('with an answer that takes long should let the board show the characters meanwhile', async () => {
  run.mockReturnValue(Promise.withResolvers<never>().promise);
  const { readings, update } = setUp(markdown('# Party'));

  readings.begin();
  await pass();

  expect(update.mock.calls).toEqual([[{ readings: new Map() }]]);
});

it('with a text that the person leaves should read it anew', async () => {
  const { board, readings, shown, written } = setUp(markdown('# Party'));
  readings.begin();
  await pass();
  written.value = 'a';
  await nextTick();
  board.set('a', markdown('# Other'));
  readings.follow(['a']);

  written.value = null;
  await nextTick();
  await pass();

  expect(shown()).toMatchObject([{ paragraphs: [{ text: 'Other' }] }]);
});

it('with a program should name the language its plugin has found, until the text is none', async () => {
  signedIn.value = meOf({ plugins: ['code'] });
  const lines = [[{ start: 0, end: 8 }]];
  const program = JSON.stringify([{ type: 'code', label: [], lines, language: 'sql' }]);
  run.mockResolvedValue({ content: [program], items: [] });
  const written = (readAs: 'code' | 'text') =>
    boardObject('text', { readAs }, { id: 'a', text: 'select 1' });
  const { board, readings } = setUp(written('code'));
  readings.begin();
  const before = readings.languageOf('a');
  await pass();
  const found = readings.languageOf('a');

  board.set('a', written('text'));
  readings.follow(['a']);
  await pass();

  expect([before, found, readings.languageOf('a')]).toEqual([null, 'sql', null]);
});
