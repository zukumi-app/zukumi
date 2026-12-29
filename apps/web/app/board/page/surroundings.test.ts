import type { BoardDetails } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, effectScope, nextTick, shallowRef, watch } from 'vue';
import { ApiError } from '~/api/request';
import type { SessionState } from '~/connection/session-contract';
import { dismissTopic } from '~/notice/notices';
import { boardDetailsOf, meOf, signedIn } from '~/session/test-support';
import { usePageAccess } from './surroundings';

vi.mock('~/notice/notices');
vi.mock(import('~/session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

let scope = effectScope();

beforeEach(() => {
  scope = effectScope();
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('watch', watch);
  return () => {
    scope.stop();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  };
});

function open(found: BoardDetails | null) {
  const board = shallowRef(found);
  const problem = shallowRef<unknown>(null);
  const session = shallowRef<SessionState | null>(null);
  const access = scope.run(() => usePageAccess({ opened: { board, problem, session } }));
  if (access === undefined) throw new Error('The page is gone');
  return { problem, ...access };
}

it.each([
  ['an account and the board gone', 'member', 'not_found', true],
  ['an account signed out', 'member', 'signed_out', false],
  ['a guest and the board gone', 'link_guest', 'not_found', true],
  ['a guest whose session is over', 'link_guest', 'signed_out', true],
  ['a guest without a connection', 'link_guest', 'offline', false],
] as const)(
  'with %s should tell whether the access has ended',
  async (_case, role, code, isLost) => {
    signedIn.value = meOf({ role });
    const { problem, hasLostAccess } = open(boardDetailsOf());

    problem.value = new ApiError(code);
    await nextTick();

    expect(hasLostAccess.value).toBe(isLost);
    expect(vi.mocked(dismissTopic).mock.calls).toEqual(
      isLost && role === 'link_guest' ? [['session']] : [],
    );
  },
);

it.each(['not_found', 'signed_out'] as const)(
  'ZUG-04 AK3: with a guest told %s before the board was there should tell that the access has ended',
  (code) => {
    signedIn.value = meOf({ role: 'link_guest' });
    const { problem, hasLostAccess } = open(null);

    problem.value = new ApiError(code);

    expect(hasLostAccess.value).toBe(true);
  },
);

it('with a board that was never there should call it missing instead of ended', () => {
  signedIn.value = meOf();
  const { problem, hasLostAccess, isMissing } = open(null);

  problem.value = new ApiError('not_found');

  expect([hasLostAccess.value, isMissing.value]).toEqual([false, true]);
});
