import { beforeEach, expect, it, vi } from 'vitest';
import { rememberPerson } from './same-person';

const me = vi.hoisted((): { value: { person: { id: string } } | null } => ({ value: null }));
vi.mock('./session', () => ({ currentMe: me }));

beforeEach(() => {
  me.value = { person: { id: 'mira' } };
});

it.each([
  ['nobody else', { person: { id: 'mira' } }, true],
  ['somebody else', { person: { id: 'jonas' } }, false],
  ['nobody at all', null, false],
])('ZUG-03 AK1: with %s signed in afterwards should tell', (_case, afterwards, expected) => {
  const isSame = rememberPerson();

  me.value = afterwards;

  expect(isSame()).toBe(expected);
});
