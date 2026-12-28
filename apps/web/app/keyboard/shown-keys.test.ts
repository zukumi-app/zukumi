import { expect, it } from 'vitest';
import { announcedKeys, shownKeys, systemKey } from './shown-shortcuts';

it.each([
  ['Mod', '⌘', 'Control'],
  ['Shift', '⇧', 'Shift'],
  ['Alt', '⌥', 'Alt'],
  ['ArrowUp', '↑', '↑'],
  ['ArrowDown', '↓', '↓'],
  ['ArrowLeft', '←', '←'],
  ['ArrowRight', '→', '→'],
  ['z', 'z', 'z'],
])('ZFL-12 AK3: with %s should show %s on a Mac and %s elsewhere', (key, onMac, elsewhere) => {
  expect([systemKey(key, true), systemKey(key, false)]).toEqual([onMac, elsewhere]);
});

it.each([
  { isMac: true, keys: 'Meta+Shift+Z' },
  { isMac: false, keys: 'Control+Shift+Z' },
])('ZFL-12 AK3: with isMac: $isMac should tell screen readers $keys', ({ isMac, keys }) => {
  expect(announcedKeys('redo', {}, isMac)).toBe(keys);
});

it('ZFL-12 AK3: with a command without keys should show and announce none', () => {
  expect(shownKeys('several', {}, true)).toEqual([]);
  expect(announcedKeys('several', {}, true)).toBeUndefined();
});
