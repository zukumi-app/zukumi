import { afterEach, expect, it, vi } from 'vitest';
import { addressFrom, openAddress } from './address';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ['https://example.org/a?b=c', 'https://example.org/a?b=c'],
  [' example.org ', 'https://example.org'],
  ['example.org:8080/a', 'https://example.org:8080/a'],
  ['mira@example.org', 'mailto:mira@example.org'],
  ['mailto:mira@example.org', 'mailto:mira@example.org'],
])('OBJ-01 AK3: with "%s" should lead to a complete address', (typed, address) => {
  expect(addressFrom(typed)).toBe(address);
});

it.each([
  '',
  'agenda',
  'two words.org',
  'javascript:alert(1)',
  'ftp://example.org',
  'https://a@b.org',
])('OBJ-01 AK7: with "%s" should offer no link', (typed) => {
  expect(addressFrom(typed)).toBeNull();
});

it('OBJ-01 AK7: with a link opened should keep the board out of reach and refuse what could run', () => {
  const open = vi.fn();
  vi.stubGlobal('window', { open });

  openAddress('https://example.org');
  openAddress('javascript:alert(1)');
  openAddress(null);

  expect(open.mock.calls).toEqual([['https://example.org', '_blank', 'noopener,noreferrer']]);
});
