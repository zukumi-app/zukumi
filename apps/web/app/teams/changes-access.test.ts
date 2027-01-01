import type { PlacePreview } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { changesAccess } from './changes-access';

const unchanged: PlacePreview = {
  memberDefault: null,
  gain: [],
  lose: [],
  gainCount: 0,
  loseCount: 0,
};
const shift = { before: 'edit' as const, after: 'full' as const, people: [], count: 1 };

it.each<[string, PlacePreview, boolean]>([
  ['nothing told about rights', unchanged, false],
  ['all rights the same', { ...unchanged, shifts: [] }, false],
  ['somebody who gains access', { ...unchanged, gainCount: 1 }, true],
  ['somebody who loses access', { ...unchanged, loseCount: 1 }, true],
  ['only another right for somebody', { ...unchanged, shifts: [shift] }, true],
])('BRD-04 AK2: with %s should say whether access changes', (_case, preview, expected) => {
  expect(changesAccess(preview)).toBe(expected);
});
