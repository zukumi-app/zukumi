import { beforeEach, expect, it, vi } from 'vitest';
import { computed } from 'vue';

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('useText', () => (key: string) => key);
  return () => {
    vi.unstubAllGlobals();
  };
});

/** The system is known from the start, so each test loads the module afresh. */
async function keysOn(userAgent: string) {
  vi.stubGlobal('navigator', { userAgent });
  const { useKeyNames } = await import('./useKeyNames');
  return useKeyNames();
}

it('ZFL-12 AK1: with a Mac should print signs that screen readers say as words', async () => {
  const { keysOf } = await keysOn('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');

  expect(keysOf('redo')).toEqual([
    { value: '⌘', role: 'img', 'aria-label': 'keys.command' },
    { value: '⇧', role: 'img', 'aria-label': 'keys.shift' },
    { value: 'Z' },
  ]);
});

it('ZFL-12 AK3: with own keys for a command should print and announce these', async () => {
  vi.doMock(import('../session/session'), () => ({
    ownKeys: computed(() => ({ note: { key: 'j', mod: true, shift: false, alt: false } })),
  }));
  const { announcedKeysOf, keysOf } = await keysOn('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');

  expect(keysOf('note')).toEqual([{ value: 'keys.control' }, { value: 'J' }]);
  expect(announcedKeysOf('note')).toBe('Control+J');
  vi.doUnmock('../session/session');
});

it('ZFL-12 AK1: with Windows should print the words of the language', async () => {
  const { keysOf } = await keysOn('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');

  expect(keysOf('redo')).toEqual([
    { value: 'keys.control' },
    { value: 'keys.shift' },
    { value: 'Z' },
  ]);
});
