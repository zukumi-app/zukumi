import { expect, it } from 'vitest';
import { rejectionReason } from './rejection-reason';

it.each([
  ['no right to edit', 'forbidden', 'saving.rejected.forbidden'],
  ['a board that is full', 'limit_reached', 'saving.rejected.limit_reached'],
  ['a protected object', 'protected', 'saving.rejected.protected'],
  ['a round with hidden notes', 'locked_by_round', 'saving.rejected.locked_by_round'],
  ['a change the server cannot read', 'invalid', 'saving.rejected.other'],
] as const)('ZUS-05 AK2: with %s should name that as the reason', (_case, reason, key) => {
  expect(rejectionReason(reason)).toBe(key);
});
