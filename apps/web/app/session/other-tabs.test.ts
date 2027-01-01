import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('ZUG-03 AK1: with somebody signed out here should tell the other tabs and not this one', async () => {
  const { onLeftElsewhere, tellOtherTabs } = await import('./other-tabs');
  const [here, there] = [vi.fn<() => void>(), vi.fn()];
  const stop = onLeftElsewhere(here);
  const otherTab = new BroadcastChannel('zukumi-left');
  otherTab.addEventListener('message', ({ data }) => {
    there(data);
  });

  tellOtherTabs('pia');

  await vi.waitUntil(() => there.mock.calls.length > 0);
  stop();
  otherTab.close();
  expect(there).toHaveBeenCalledExactlyOnceWith('pia');
  expect(here).not.toHaveBeenCalled();
});

it('ZUG-03 AK1: with a browser that refuses to connect tabs should go on without', async () => {
  function forbid(): never {
    throw new DOMException('Forbidden', 'SecurityError');
  }
  const refuse = vi.fn(forbid);
  vi.stubGlobal('BroadcastChannel', refuse);
  const { onLeftElsewhere, tellOtherTabs } = await import('./other-tabs');

  const act = (): void => {
    onLeftElsewhere(vi.fn<() => void>())();
    tellOtherTabs('pia');
  };

  expect(act).not.toThrow();
  expect(refuse).toHaveBeenCalled();
});

it('ZUG-03 AK1: with a message that names nobody should wait for one that does', async () => {
  const { onLeftElsewhere } = await import('./other-tabs');
  const listener = vi.fn<() => void>();
  const stop = onLeftElsewhere(listener);
  const otherTab = new BroadcastChannel('zukumi-left');

  otherTab.postMessage({ person: 'mira' });
  otherTab.postMessage('pia');

  await vi.waitUntil(() => listener.mock.calls.length > 0);
  stop();
  otherTab.close();
  expect(listener).toHaveBeenCalledExactlyOnceWith('pia');
});
