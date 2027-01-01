import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { boardObject, FakeEngine, runIn, viewOf } from '../board/test-support';
import { useLaterFigures } from './later-figures';

vi.mock(import('../board/engine-parts'), () => ({ loadEngineParts: () => Promise.resolve() }));
vi.mock(import('../loading/use-ask-again'), () => ({ useAskAgain: () => () => Promise.resolve() }));

const perform = vi.fn<() => void>();
const note = boardObject('note');
let scope: EffectScope;
let later: ReturnType<typeof useLaterFigures>;

beforeEach(() => {
  vi.stubGlobal('useNuxtApp', () => ({
    runWithContext: (run: () => void) => {
      run();
    },
  }));
  const engine = new FakeEngine({ onIntent: vi.fn<() => void>(), onState: vi.fn<() => void>() });
  const session = { view: viewOf(note), isHidden: () => false };
  scope = effectScope();
  later = runIn(scope, () =>
    useLaterFigures({
      board: () => ({ engine, session, preview: vi.fn<() => void>(), perform }),
      host: shallowRef(null),
      mayEdit: () => true,
      assigning: () => 'on',
      chosen: () => [note],
      isFixed: () => false,
    }),
  );
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('WRK-09 AK6: with somebody chosen before the code is there should put them in charge once it is', async () => {
  later.whenThere((figures) => {
    figures.assign('mira', [note.id]);
  });
  expect(perform).not.toHaveBeenCalled();

  await later.start();

  expect(perform).toHaveBeenCalledExactlyOnceWith(
    [{ op: 'set', object: note.id, props: { 'assignees/mira': { rank: 'V00000' } } }],
    [note.id],
    [],
  );
});
