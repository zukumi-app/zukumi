import { runIn } from '~/board/test-support';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope, type Ref } from 'vue';
import type { CommentPorts } from './board-comments';
import { useLaterComments } from './later-comments';

const useBoardComments = vi.hoisted(() => vi.fn());
vi.mock(import('./board-comments'), () => ({ useBoardComments }));
vi.mock(import('../loading/use-ask-again'), () => ({ useAskAgain: () => () => Promise.resolve() }));

const begin = vi.fn();
let scope: EffectScope;
let session: Ref<CommentPorts['session']['value']>;
let later: ReturnType<typeof useLaterComments>;

beforeEach(() => {
  vi.stubGlobal('useNuxtApp', () => ({
    runWithContext: (run: () => void) => {
      run();
    },
  }));
  useBoardComments.mockReturnValue({ begin });
  session = shallowRef(null);
  scope = effectScope();
  later = runIn(scope, () =>
    useLaterComments('board', {
      session,
      right: shallowRef('edit'),
      handle: shallowRef(null),
      isIncognito: shallowRef(false),
    }),
  );
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function openBoard(): Promise<void> {
  session.value = { connection: { type: 'live' }, people: [] };
  await vi.dynamicImportSettled();
  await nextTick();
}

it('Q-08: with the board still opening should not load the comments yet', async () => {
  await vi.dynamicImportSettled();

  expect(useBoardComments).not.toHaveBeenCalled();
  expect(later.comments.value).toBeNull();
});

it('ZUS-07 AK1: with something done before the comments are there should do it afterwards, in order', async () => {
  const done: string[] = [];
  later.whenThere(() => {
    done.push('first');
  });
  later.whenThere((comments) => {
    comments.begin({ type: 'point', at: { x: 1, y: 2 } });
    done.push('second');
  });
  expect(done).toEqual([]);

  await openBoard();

  expect(done).toEqual(['first', 'second']);
  expect(begin).toHaveBeenCalledExactlyOnceWith({ type: 'point', at: { x: 1, y: 2 } });
});

it('with the page left meanwhile should not start them any more', async () => {
  session.value = { connection: { type: 'live' }, people: [] };
  await nextTick();
  scope.stop();

  await vi.dynamicImportSettled();

  expect(useBoardComments).not.toHaveBeenCalled();
});
