import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { forgetAndClose } from './leave';
import { currentMe, forgetSession } from './session';
import { useLeftElsewhere } from './use-left-elsewhere';

vi.mock('./leave');
vi.mock('./session', async () => {
  const { shallowRef } = await import('vue');
  return { currentMe: shallowRef(null), forgetSession: vi.fn() };
});

const signedIn = currentMe as unknown as {
  value: { person: { id: string }; role: string } | null;
};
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
  signedIn.value = { person: { id: 'pia' }, role: 'member' };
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

it.each([
  ['somebody with an account', 'member', '/sign-in'],
  ['a guest', 'link_guest', '/join?left'],
])(
  'ZUG-03 AK1: with %s signed out in another tab should forget begun comments and close the page',
  async (_case, role, page) => {
    signedIn.value = { person: { id: 'pia' }, role };

    await leaveElsewhere('pia');

    await vi.waitUntil(() => vi.mocked(forgetSession).mock.calls.length > 0);
    expect([...kept.keys()]).toEqual(['zukumi-comments/mira/board']);
    expect(forgetAndClose).toHaveBeenCalledExactlyOnceWith('pia', expect.any(Function));
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith(page);
  },
);

it('ZUG-03 AK1: with somebody else in this tab should only forget what is left of the person', async () => {
  signedIn.value = { person: { id: 'mira' }, role: 'member' };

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
