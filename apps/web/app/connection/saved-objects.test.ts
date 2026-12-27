import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startThread } from '../comments/routes';
import { react } from '../notes/routes';
import { sendReport } from '../reports/routes';
import { startRound } from '../rounds/routes';
import { saveTemplate } from '../templates/routes';
import { restoreVersion, saveVersion } from '../versions/routes';
import { giveVotes } from '../votes/routes';
import { hide } from '../withheld/routes';
import { answerRequests } from '../workshop/test-support';
import {
  followSaving,
  isHoldingBack,
  savingChanged,
  whenAllSaved,
  whenSaved,
} from './saved-objects';

const [board, note, id] = ['board', 'note', 'id'];
let isSaved: boolean;
let isThere: boolean;
let connection: 'live' | 'waiting';

beforeEach(() => {
  vi.useFakeTimers();
  [isSaved, isThere, connection] = [false, true, 'live'];
  followSaving({
    isUnsaved: (object: string) => object === note && !isSaved,
    view: { get: () => (isThere ? {} : undefined) },
    get state() {
      return { connection: { type: connection }, status: isSaved ? 'saved' : null };
    },
  } as never);
});

afterEach(() => {
  followSaving(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What has become of a promise by now. */
async function outcomeOf(promise: Promise<unknown>): Promise<unknown> {
  const pending = new Promise((resolve) => {
    setTimeout(resolve, 0, 'pending');
  });
  const outcome = Promise.race([
    promise.then(
      () => 'sent',
      (error: unknown) => (error as { code: string }).code,
    ),
    pending,
  ]);
  await vi.advanceTimersByTimeAsync(0);
  return outcome;
}

const round = { area: { type: 'frame', frame: note } } as never;
const template = { board, frame: note, name: 'Party', audience: { type: 'personal' } } as const;

it.each([
  [
    'a comment',
    () => startThread(board, { id, anchor: { type: 'object', object: note } } as never),
  ],
  ['a reaction', () => react(board, note, 'heart')],
  ['a vote', () => giveVotes(board, id, note, 1)],
  ['a report', () => sendReport(board, { object: note })],
  ['contents to hide', () => hide(board, { type: 'frame', id: note })],
  ['a frame as a template', () => saveTemplate(template, id)],
  ['a round in a frame', () => startRound(board, round)],
  ['the board as a template', () => saveTemplate({ ...template, frame: null }, id)],
  ['a version', () => saveVersion(board, null)],
  ['an earlier version brought back', () => restoreVersion(board, id)],
])(
  'ZUS-04 AK3: with %s asked for before everything is saved should ask the server afterwards',
  async (_case, send) => {
    const asked = answerRequests({});
    // The answer does not matter here.
    const sending = send().catch(() => undefined);
    await vi.advanceTimersByTimeAsync(500);
    const before = asked().length;

    isSaved = true;
    savingChanged();
    await sending;

    expect([before, asked().length]).toEqual([0, 1]);
  },
);

it('with the last own object deleted should still go on with the whole board', async () => {
  const waiting = whenAllSaved();

  [isSaved, isThere] = [true, false];
  savingChanged();

  expect(await outcomeOf(waiting)).toBe('sent');
});

it('with an object the server knows should not wait', async () => {
  isSaved = true;

  expect(await outcomeOf(whenSaved(note, 'fails'))).toBe('sent');
});

it('ZUS-04 AK3: with the connection lost should keep what may wait and give up the rest', async () => {
  const [patient, urgent] = [whenSaved(note, 'waits'), whenSaved(note, 'fails')];
  connection = 'waiting';
  savingChanged();

  const whileOffline = await Promise.all([outcomeOf(patient), outcomeOf(urgent)]);
  const later = await outcomeOf(whenAllSaved());
  [connection, isSaved] = ['live', true];
  savingChanged();

  expect([...whileOffline, later]).toEqual(['pending', 'offline', 'offline']);
  expect(await outcomeOf(patient)).toBe('sent');
});

it('with the object refused should not ask the server for it', async () => {
  const waiting = whenSaved(note, 'waits');

  [isSaved, isThere] = [true, false];
  savingChanged();

  expect(await outcomeOf(waiting)).toBe('not_found');
});

it('with a long wait should say so until the last request has gone', async () => {
  void whenSaved(note, 'waits');
  await vi.advanceTimersByTimeAsync(900);
  const soon = isHoldingBack.value;
  void whenSaved(note, 'waits');
  await vi.advanceTimersByTimeAsync(100);
  const later = isHoldingBack.value;

  isSaved = true;
  savingChanged();

  expect([soon, later, isHoldingBack.value]).toEqual([false, true, false]);
});

it('with the board closed should send nothing any more', async () => {
  const waiting = whenSaved(note, 'waits');

  followSaving(null);
  isSaved = true;
  savingChanged();

  expect(await outcomeOf(waiting)).toBe('pending');
});
