import { expect, it } from 'vitest';
import { closeMySpace, firstSearch, isMySpaceOpen, openMySpace } from './my-space';

it('PER-01 AK1: with words to look for should open at the setting and forget them the next time', () => {
  openMySpace('shortcuts');
  const [wasOpen, words] = [isMySpaceOpen.value, firstSearch.value];

  closeMySpace();
  const isStillOpen = isMySpaceOpen.value;
  openMySpace();

  expect([wasOpen, words]).toEqual([true, 'shortcuts']);
  expect(isStillOpen).toBe(false);
  expect([isMySpaceOpen.value, firstSearch.value]).toEqual([true, '']);
});
