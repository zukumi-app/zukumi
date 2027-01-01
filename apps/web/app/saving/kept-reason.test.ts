import { expect, it } from 'vitest';
import { keptReason } from './kept-reason';

it.each([
  ['a note deleted by someone else', 'deleted', 'saving.cause.deleted'],
  ['no right to edit', 'forbidden', 'saving.cause.forbidden'],
  ['a text or board that is too large', 'limit_reached', 'saving.cause.limit_reached'],
  ['a protected object', 'protected', 'saving.cause.protected'],
  ['a round with hidden notes', 'locked_by_round', 'saving.cause.locked_by_round'],
  ['a hidden note long after the reveal', 'too_late', 'saving.cause.too_late'],
  ['a text the server cannot read', 'invalid', 'saving.cause.technical'],
  ['a missing earlier part of the text', 'text_base_missing', 'saving.cause.technical'],
] as const)('ZUS-05 AK2: with %s should name that as the reason', (_case, cause, key) => {
  expect(keptReason({ cause })).toBe(key);
});

it('WRK-04 AK15: with a text that was to appear without a name should say that it would show one now', () => {
  expect(keptReason({ cause: 'deleted', wasUnnamed: true })).toBe('saving.cause.unnamed');
});
