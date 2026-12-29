import type { Id } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { newId, pass, type TestTab } from '../connection/test-support';
import { lockedByRound, openRound } from './test-support';
import {
  server,
  rounds,
  startServers,
  openMira,
  begin,
  richText,
  createNote,
  write,
  textOf,
} from './test-support/hidden-session';

beforeEach(startServers);

/** Comes back while a round with names runs, which has begun without this browser. */
async function returnToNamedRound({ session }: TestTab): Promise<void> {
  await pass();
  begin();
  server.isReachable = true;
  session.reconnect();
  await pass(1_000);
}

/** Writes a note without a connection while everybody reads what has come without names. */
async function writeUnnamed({ session }: TestTab, origin: Id): Promise<Id> {
  await pass();
  server.disconnect();
  session.setIncognito({ unnamedBy: origin });
  const note = createNote(session);
  write(session, note, 'only');
  session.setIncognito(null);
  write(session, note, 'only without my name');
  return note;
}

it('WRK-04 AK15: with a note from a round without names refused by one with names should leave it to the person, with all its text', async () => {
  const origin = newId();
  const mira = await openMira();
  await writeUnnamed(mira, origin);

  await returnToNamedRound(mira);

  const { undecided, keptTexts } = mira.session.state;
  expect(rounds.received).toEqual([]);
  expect(keptTexts).toEqual([]);
  expect(undecided.map(({ transaction }) => transaction.unnamedBy)).toEqual([
    origin,
    origin,
    origin,
  ]);
  expect(undecided.at(-1)?.texts).toMatchObject([{ content: richText('only without my name') }]);
  expect(server.board.state.objects.size).toBe(0);
});

it('WRK-04 AK15: with the page loaded again before the person has decided should still keep the note out of the round with names', async () => {
  const origin = newId();
  const first = await openMira();
  await writeUnnamed(first, origin);
  await returnToNamedRound(first);
  const stored = [...first.queue.queued.values()].map(({ transaction }) => transaction.unnamedBy);
  first.session.stop();

  const { session } = await openMira(first);
  await pass(1_000);

  expect(stored).toEqual([origin, origin, origin]);
  expect(rounds.received).toEqual([]);
  expect(session.state.undecided).toHaveLength(3);
});

it('WRK-04 AK15: with the page loaded again after the round with names should add the note with its text', async () => {
  const first = await openMira();
  const note = await writeUnnamed(first, newId());
  await returnToNamedRound(first);
  first.session.stop();
  server.rules = [];
  rounds.change(null);

  const { session } = await openMira(first);
  await pass(1_000);

  expect(textOf(session, note)).toBe('only without my name');
  expect(server.board.state.objects.has(note)).toBe(true);
  expect(session.state).toMatchObject({ undecided: [], keptTexts: [], waitingObjects: 0 });
});

it.each([
  ['no round known', () => null],
  ['its own round over', (id: Id) => openRound({ id, shownAt: new Date(0).toISOString() })],
])(
  'WRK-04 AK15: with a note refused and %s should keep the text with its round',
  async (_, roundOf) => {
    const origin = newId();
    const mira = await openMira();
    await writeUnnamed(mira, origin);
    server.rules = [lockedByRound];
    rounds.change(roundOf(origin));
    server.isReachable = true;

    mira.session.reconnect();
    await pass(1_000);

    const { undecided, keptTexts } = mira.session.state;
    expect(undecided.map(({ transaction }) => transaction.unnamedBy)).toEqual([
      origin,
      origin,
      origin,
    ]);
    expect(keptTexts).toEqual([]);
    expect(rounds.received).toEqual([]);
  },
);

it('WRK-04 AK15: with text without a name in an open note refused by a round with names should not go on hidden', async () => {
  const mira = await openMira();
  const note = createNote(mira.session);
  write(mira.session, note, 'Open');
  await pass();
  server.disconnect();
  mira.session.setIncognito({ unnamedBy: newId() });
  write(mira.session, note, 'Open and secret');
  mira.session.setIncognito(null);

  await returnToNamedRound(mira);

  expect(rounds.received).toEqual([]);
  expect(mira.session.state.undecided).toHaveLength(1);
});

it('WRK-04 AK15: with an ordinary note refused together with one without a name should hide only the ordinary one', async () => {
  const mira = await openMira();
  await writeUnnamed(mira, newId());
  const ordinary = createNote(mira.session, 500);

  await returnToNamedRound(mira);

  expect([...rounds.saved.keys()]).toEqual([ordinary]);
  expect(mira.session.state.undecided).toHaveLength(3);
});
