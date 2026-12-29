import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetHabits, forgetTabData } from './tab-data';

function storageWith(...keys: string[]): Record<string, unknown> {
  const storage: Record<string, unknown> = Object.fromEntries(keys.map((key) => [key, 'kept']));
  Object.defineProperty(storage, 'removeItem', {
    value: (key: string) => Reflect.deleteProperty(storage, key),
  });
  return storage;
}

const unsent = 'zukumi-leaving/["mira","board","queue","tab",0]';
let device: Record<string, unknown>;
let tab: Record<string, unknown>;

beforeEach(() => {
  device = storageWith(
    'zukumi-palette',
    'zukumi-export',
    'zukumi-print',
    'zukumi-more-used',
    'zukumi-seen-vote',
    'added-next-year',
    'zukumi-palette/mira',
    'zukumi-palette/pia',
    'zukumi-scheme',
    unsent,
  );
  tab = storageWith(
    'zukumi-tab',
    'zukumi-invitation',
    'zukumi-comments/pia/board',
    'zukumi-comments/mira/board',
  );
  vi.stubGlobal('localStorage', device);
  vi.stubGlobal('sessionStorage', tab);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('ZUG-03 AK1: with habits kept on the device should leave only the colour scheme, unsent work and those of others', () => {
  forgetHabits('mira');

  expect(Object.keys(device)).toEqual(['zukumi-palette/pia', 'zukumi-scheme', unsent]);
});

it('ZUG-03 AK1: with something in the tab that names nobody should remove it', () => {
  forgetHabits('mira');

  expect(Object.keys(tab)).toEqual(['zukumi-comments/pia/board', 'zukumi-comments/mira/board']);
});

it('ZUG-03 AK1: with texts of two people in the tab should remove only those of the named one', () => {
  forgetTabData('pia');

  expect(Object.keys(tab)).toEqual([
    'zukumi-tab',
    'zukumi-invitation',
    'zukumi-comments/mira/board',
  ]);
});
