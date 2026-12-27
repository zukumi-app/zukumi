import { beforeEach, expect, it, vi } from 'vitest';
import { computed, shallowRef } from 'vue';
import { useMoment } from './use-moment';

const formats = shallowRef('de-DE');
const time = new Date(2026, 11, 24, 17, 5);

beforeEach(() => {
  formats.value = 'de-DE';
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('useFormats', () => formats);
  return () => {
    vi.unstubAllGlobals();
  };
});

it.each([
  ['text', time.toISOString()],
  ['a number', time.getTime()],
])('SPR-05 AK1: with a time as %s should write it as usual in the region', (_case, at) => {
  expect(useMoment()(at)).toBe('24. Dezember 2026 um 17:05');
});

it('SPR-05 AK1: with another region chosen should follow at once', () => {
  const moment = useMoment();

  formats.value = 'en-GB';

  expect(moment(time.getTime())).toBe('24 December 2026 at 17:05');
});
