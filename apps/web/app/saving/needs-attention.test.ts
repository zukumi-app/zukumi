import { expect, it } from 'vitest';
import type { SessionState } from '../connection/session-contract';
import { needsAttention } from './needs-attention';

const calm: SessionState = {
  connection: { type: 'live' },
  status: 'saved',
  waitingObjects: 0,
  unreadable: 0,
  right: 'edit',
  people: [],
  keptTexts: [],
  overruled: [],
  undecided: [],
  lateNotes: [],
};
const something = [{}] as unknown;

it('ZUS-05 AK2: with everything saved should not ask for attention', () => {
  expect(needsAttention(calm)).toBe(false);
  expect(needsAttention({ ...calm, status: 'offline', waitingObjects: 3 })).toBe(false);
});

it.each(['keptTexts', 'overruled', 'undecided', 'lateNotes'] as const)(
  'ZUS-05 AK2: with something in %s should ask the person',
  (list) => {
    expect(needsAttention({ ...calm, [list]: something })).toBe(true);
  },
);
