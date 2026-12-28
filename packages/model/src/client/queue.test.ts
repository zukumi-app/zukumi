import { expect, it } from 'vitest';
import { first, setX } from '../test-support/board-client.ts';
import { epoch, testId, transaction } from '../test-support/factories.ts';
import { needsDecision, type QueuedTransaction } from './queue.ts';

const day = 24 * 60 * 60 * 1000;

it.each<[string, number, string, boolean]>([
  ['seven days old', 7 * day, epoch, false],
  ['older than seven days', 7 * day + 1, epoch, true],
  ['from a different epoch', 0, testId(0xf), true],
])(
  'ZUS-04 AK3: with a waiting change %s should answer whether the person decides',
  (_, now, current, expected) => {
    const queued: QueuedTransaction = {
      transaction: transaction(first, setX(1)),
      base: { epoch, seq: 10 },
      createdAt: 0,
      texts: [],
      conditional: false,
      own: {},
    };

    expect(needsDecision(queued, current, now)).toBe(expected);
  },
);
