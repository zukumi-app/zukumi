import { expect, it } from 'vitest';
import { closeMySpace, firstPlace, isMySpaceOpen, openMySpace } from './my-space';

it('PER-01 AK1: with a place to go to should open there and forget it the next time', () => {
  openMySpace('shortcuts');
  const [wasOpen, place] = [isMySpaceOpen.value, firstPlace.value];

  closeMySpace();
  const isStillOpen = isMySpaceOpen.value;
  openMySpace();

  expect([wasOpen, place]).toEqual([true, 'shortcuts']);
  expect(isStillOpen).toBe(false);
  expect([isMySpaceOpen.value, firstPlace.value]).toEqual([true, null]);
});
