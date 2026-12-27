import { afterEach, expect, it, vi } from 'vitest';
import { useMoment } from './use-moment';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ['de', '3.12.2026, 14:05'],
  ['en-GB', '3 Dec 2026, 14:05'],
])('SPR-05 AK1: with the formats of %s should write day and time as "%s"', (formats, expected) => {
  vi.stubGlobal('useFormats', () => ({ value: formats }));
  // Without a time zone, so that it means the same time of day everywhere.
  const momentOf = useMoment();

  expect(momentOf('2026-12-03T14:05:00')).toMatch(new RegExp(`^0?${expected}$`));
});
