import type { BoardUsage } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { warningFor } from './warning';

function usage(more: Partial<BoardUsage> = {}): BoardUsage {
  return {
    objects: { used: 100, limit: 20_000 },
    megabytes: { used: 1, limit: 500 },
    organization: 'free',
    ...more,
  };
}

it('VWC-06 AK1: with room for more should not warn', () => {
  expect(warningFor(usage({ objects: { used: 15_999, limit: 20_000 } }))).toBeNull();
});

it('VWC-06 AK1: with 80 % of the objects should warn', () => {
  const objects = { used: 16_000, limit: 20_000 };

  expect(warningFor(usage({ objects }))).toEqual({
    kind: 'objects',
    level: 'nearly_full',
    usage: objects,
  });
});

it.each([
  [399, null],
  [400, 'nearly_full'],
  [500, 'full'],
])('VWC-06 AK1: with %i of 500 megabytes on the board should call it %s', (used, level) => {
  const megabytes = { used, limit: 500 };

  expect(warningFor(usage({ megabytes }))?.level ?? null).toBe(level);
});

it('VWC-06 AK1: with something full should name it before what is only nearly full', () => {
  const warning = warningFor(
    usage({
      objects: { used: 16_000, limit: 20_000 },
      megabytes: { used: 500, limit: 500 },
    }),
  );

  expect(warning).toMatchObject({ kind: 'megabytes', level: 'full' });
});

it('VWC-06 AK1: with the organisation nearly full should warn without numbers', () => {
  expect(warningFor(usage({ organization: 'nearly_full' }))).toEqual({
    kind: 'organization',
    level: 'nearly_full',
    usage: null,
  });
});
