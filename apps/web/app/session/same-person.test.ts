import { beforeEach, expect, it, vi } from 'vitest';
import { rememberPerson } from './same-person';
import { signedIn, somebody } from './test-support';

vi.mock(import('./session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

beforeEach(() => {
  signedIn.value = somebody('mira');
});

it.each([
  ['nobody else', somebody('mira'), true],
  ['somebody else', somebody('jonas'), false],
  ['nobody at all', null, false],
])('ZUG-03 AK1: with %s signed in afterwards should tell', (_case, afterwards, expected) => {
  const isSame = rememberPerson();

  signedIn.value = afterwards;

  expect(isSame()).toBe(expected);
});
