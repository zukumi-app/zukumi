import { expect, it } from 'vitest';
import { saveStatus, type SaveSituation } from './save-status';

const calm: SaveSituation = { isLive: true, lostAt: null, waitingSince: null, wasOffline: false };
const lost = { ...calm, isLive: false, lostAt: 0 };

it.each([
  ['everything confirmed', calm, 0, 'saved', null],
  ['a fresh change', { ...calm, waitingSince: 0 }, 999, null, 1000],
  ['a change waiting for a second', { ...calm, waitingSince: 0 }, 1000, 'saving', null],
  ['a short gap', lost, 2999, 'saved', 3000],
  ['a gap of three seconds', lost, 3000, 'offline', null],
  ['a change during a short gap', { ...lost, waitingSince: 0 }, 1500, 'saving', 3000],
  [
    'waiting changes after a gap',
    { ...calm, waitingSince: 0, wasOffline: true },
    0,
    'reconnecting',
    null,
  ],
  ['nothing waiting after a gap', { ...calm, wasOffline: true }, 0, 'saved', null],
])(
  'ZUS-05 AK4: with %s should show the matching status',
  (...[, situation, now, status, nextChange]) => {
    expect(saveStatus(situation, now)).toEqual({ status, nextChange });
  },
);
