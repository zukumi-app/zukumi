import { expect, it } from 'vitest';
import { rememberChoice } from '../exporting/last-choice';
import { rememberItem } from '../palette/recent-items';
import { suggestsLevel } from '../settings/level-hint';
import { rememberSeenResult } from '../votes/seen-result';

const full = {
  getItem: () => null,
  setItem: () => {
    throw new DOMException('full', 'QuotaExceededError');
  },
};
const look = { scale: 1, scheme: 'light', background: true, notePaper: 'flat' } as const;

it.each([
  [
    'a command',
    () => {
      rememberItem(full, 'help');
    },
  ],
  [
    'an export',
    () => {
      rememberChoice(full, { format: 'png', part: 'board', look });
    },
  ],
  [
    'a result put away',
    () => {
      rememberSeenResult(full, 'vote');
    },
  ],
  [
    'something behind "More"',
    () => {
      suggestsLevel(false, full);
    },
  ],
])('Q-05: with the storage of the browser full should not stop %s', (_case, act) => {
  expect(act).not.toThrow();
});
