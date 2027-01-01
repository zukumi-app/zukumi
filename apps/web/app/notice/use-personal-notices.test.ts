import { beforeEach, expect, it, vi } from 'vitest';
import { signedIn, somebody } from '../session/test-support';
import { dismissNotice, notices } from './notices';
import { usePersonalNotices } from './use-personal-notices';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const texts = (): string[] => notices.value.map(({ text }) => text);

/** An answer to a request that arrives when the test says so. */
function decision() {
  const answer = Promise.withResolvers<undefined>();
  const { tell, attempt } = usePersonalNotices((error) => `Failed: ${String(error)}`);
  const deciding = attempt(async () => {
    await answer.promise;
    tell('Jonas may view Plan');
  });
  return { answer, deciding };
}

beforeEach(() => {
  signedIn.value = somebody('mira');
  return () => {
    for (const { id } of notices.value) dismissNotice(id);
  };
});

it('ZUG-13 AK2: with the answer there should say how it ended', async () => {
  const { answer, deciding } = decision();

  answer.resolve(undefined);
  await deciding;

  expect(texts()).toEqual(['Jonas may view Plan']);
});

it('with a failure should say what went wrong', async () => {
  const { answer, deciding } = decision();

  answer.reject('offline');
  await deciding;

  expect(texts()).toEqual(['Failed: offline']);
});

it.each([
  ['nobody', 'resolve', null],
  ['nobody', 'reject', null],
  ['somebody else', 'resolve', somebody('jonas')],
  ['somebody else', 'reject', somebody('jonas')],
] as const)(
  'ZUG-03 AK1: with %s signed in by then should tell nothing (%s)',
  async (_case, end, next) => {
    const { answer, deciding } = decision();
    signedIn.value = next;

    answer[end](undefined);
    await deciding;

    expect(texts()).toEqual([]);
  },
);
