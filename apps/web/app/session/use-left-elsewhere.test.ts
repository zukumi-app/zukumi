import type { Me } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { areNotificationsOpen, openNotifications } from '../notifications/unread';
import { forgetAndClose } from './leave';
import { forgetSession } from './session';
import { signedIn, somebody } from './test-support';
import { whenPersonLeaves } from './tab-memory';
import { useLeftElsewhere } from './use-left-elsewhere';

vi.mock('./leave');
vi.mock(import('./session'), async () => {
  const { signedIn: currentMe } = await import('./test-support');
  return { currentMe, forgetSession: vi.fn<() => void>() };
});

const draft = 'zukumi-comments/pia/board';
const navigateTo = vi.fn();
const assign = vi.fn();
let kept: Map<string, string>;
let otherTab: BroadcastChannel;
let scope: EffectScope;

/** Hears what the test says in the place of another tab. */
async function leaveElsewhere(person: string): Promise<void> {
  otherTab.postMessage(person);
  await vi.waitUntil(() => !kept.has(`zukumi-comments/${person}/board`));
  await vi.dynamicImportSettled();
}

beforeEach(() => {
  kept = new Map([
    [draft, 'Who has the key?'],
    ['zukumi-comments/mira/board', 'Tomorrow'],
  ]);
  const storage = Object.fromEntries(kept);
  Object.defineProperty(storage, 'removeItem', {
    value: (key: string) => {
      kept.delete(key);
      Reflect.deleteProperty(storage, key);
    },
  });
  vi.stubGlobal('sessionStorage', storage);
  vi.stubGlobal('navigateTo', navigateTo);
  vi.stubGlobal('location', { assign });
  vi.mocked(forgetAndClose).mockImplementation(async (_person, closeBoard) => {
    await closeBoard();
    return true;
  });
  signedIn.value = somebody('pia', { role: 'member' });
  otherTab = new BroadcastChannel('zukumi-left');
  scope = effectScope();
  scope.run(useLeftElsewhere);
});

afterEach(() => {
  scope.stop();
  otherTab.close();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const others: readonly (readonly [string, Me['role'], string])[] = [
  ['somebody with an account', 'member', '/sign-in'],
  ['a guest', 'link_guest', '/join?left'],
];

it.each(others)(
  'ZUG-03 AK1: with %s signed out in another tab should forget begun comments and close the page',
  async (_case, role, page) => {
    signedIn.value = somebody('pia', { role });

    await leaveElsewhere('pia');

    await vi.waitUntil(() => vi.mocked(forgetSession).mock.calls.length > 0);
    expect([...kept.keys()]).toEqual(['zukumi-comments/mira/board']);
    expect(forgetAndClose).toHaveBeenCalledExactlyOnceWith('pia', expect.any(Function));
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith(page);
  },
);

it('ZUG-03 AK1: with somebody else in this tab should only forget what is left of the person', async () => {
  signedIn.value = somebody('mira', { role: 'member' });

  await leaveElsewhere('pia');

  expect([...kept.keys()]).toEqual(['zukumi-comments/mira/board']);
  expect(forgetAndClose).not.toHaveBeenCalled();
});

it('ZUG-03 AK1: with the next page impossible to load should start it anew', async () => {
  vi.mocked(forgetAndClose).mockRejectedValue(new Error('missing page'));

  await leaveElsewhere('pia');

  await vi.waitUntil(() => assign.mock.calls.length > 0);
  expect(assign).toHaveBeenCalledExactlyOnceWith('/sign-in');
});

it.each([
  ['somebody else in this tab should leave its memory alone', 'mira', 0],
  ['the same person in this tab should empty its memory', 'pia', 1],
])('ZUG-03 AK1: with %s', async (_case, id, times) => {
  signedIn.value = somebody(id, { role: 'member' });
  const forget = vi.fn<() => void>();
  const stop = whenPersonLeaves(forget);

  await leaveElsewhere('pia');
  stop();

  expect(forget).toHaveBeenCalledTimes(times);
});

it('ZUG-03 AK1: with the notifications open should close them before the page has changed', async () => {
  vi.mocked(forgetAndClose).mockReturnValue(Promise.withResolvers<boolean>().promise);
  openNotifications();

  await leaveElsewhere('pia');

  expect(areNotificationsOpen.value).toBe(false);
});
