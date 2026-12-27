import { expect, it } from 'vitest';
import { guestJoinSchema, shareLinkCreateSchema } from './sharing.ts';

const join = { token: 'secret', name: 'Robin', language: 'en' } as const;

it('ZUG-06 AK1: with spaces around the name of a guest should remove them', () => {
  expect(guestJoinSchema.parse({ ...join, name: '  Robin Falk ' }).name).toBe('Robin Falk');
});

it.each([
  ['60 characters', 'x'.repeat(60)],
  ['letters of another script', 'Žofie 山田'],
  ['a joined emoji', '👩‍🚀'],
])('with a name of %s should accept the guest', (_case, name) => {
  expect(guestJoinSchema.parse({ ...join, name }).name).toBe(name);
});

it.each([
  ['nothing', '   '],
  ['61 characters', 'x'.repeat(61)],
  ['only invisible characters', '\u200B\u200D'],
  ['a letter that looks empty', '\u3164'],
  ['a symbol that looks empty', '\u2800\u2800'],
  ['a line break', 'Robin\nFalk'],
  ['half a surrogate pair', 'a\ud800b'],
  ['a character that reverses the text', 'Robin\u202E'],
  ['a character that isolates the text', 'Robin\u2067'],
  ['a mark that sets the direction', 'Robin\u200F'],
  ['an Arabic mark that sets the direction', 'Robin\u061C'],
])('ZUG-06 AK3: with a name of %s should refuse the guest', (_case, name) => {
  expect(guestJoinSchema.safeParse({ ...join, name }).success).toBe(false);
});

it.each([
  ['view', true],
  ['comment', true],
  ['edit', true],
  ['full', false],
  ['none', false],
])('ZUG-04: with a link for the right %s should answer %s', (right, expected) => {
  const link = { right, expiresAt: '2030-01-01T00:00:00.000Z' };

  expect(shareLinkCreateSchema.safeParse(link).success).toBe(expected);
});

it('ZUG-04: with a link without an end should refuse it', () => {
  expect(shareLinkCreateSchema.safeParse({ right: 'view' }).success).toBe(false);
});
