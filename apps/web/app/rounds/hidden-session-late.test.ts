import { plainText, type Id } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BoardSession } from '../connection/board-session';
import { newId, pass } from '../connection/test-support';
import type { StoredHiddenNote } from './hidden-storage';
import { lockedByRound } from './test-support';
import {
  server,
  rounds,
  startServers,
  openMira,
  openJonas,
  begin,
  reveal,
  richText,
  createNote,
  write,
  textOf,
  comeLate,
  refuseTexts,
} from './test-support/hidden-session';

beforeEach(startServers);

it('with names shown should leave the selection alone at the reveal', async () => {
  const { session, events } = await openMira();
  begin();
  write(session, createNote(session), 'mine');
  await pass();

  reveal();
  await pass(2_000);

  expect(events.unnamed).not.toHaveBeenCalled();
});

it('WRK-05 AK3: with a refusal and no names should ask after the reveal instead of keeping the text', async () => {
  const { session, events } = await openMira();
  begin({ names: 'anonymous' });
  rounds.answer = () => ({ status: 'limit_reached' });
  write(session, createNote(session), 'one too many');
  await pass();

  reveal();
  await pass(2_000);

  expect(events.rejected).toHaveBeenCalledWith('limit_reached');
  expect(session.state.keptTexts).toEqual([]);
  expect(session.state.lateNotes).toMatchObject([{ draft: { content: richText('one too many') } }]);
});

it('with a late note should keep the id under which it is added', async () => {
  const tab = await openMira();
  begin();
  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'too late');
  });

  const [late] = tab.session.state.lateNotes;

  expect(late?.addedAs).not.toBeNull();
  expect(late?.addedAs).not.toBe(late?.draft.id);
  expect([...tab.hiddenNotes.notes.values()]).toMatchObject([{ addedAs: late?.addedAs }]);
});

it('with an id that belongs to something else should send the note under a new one', async () => {
  const { session } = await openMira();
  begin();
  const refused: Id[] = [];
  rounds.answer = ({ id }) => {
    if (refused.length === 0) refused.push(id);
    return refused.includes(id) ? { status: 'invalid' } : {};
  };
  const taken = createNote(session);
  write(session, taken, 'mine');

  await pass();
  await vi.dynamicImportSettled();
  await pass();

  const saved = [...rounds.saved.values()];
  expect(saved.map(({ content }) => content)).toEqual([richText('mine')]);
  expect(saved[0]?.id).not.toBe(taken);
  expect(session.view.get(taken)).toBeUndefined();
  expect(session.state.keptTexts).toEqual([]);
});

it('with a note the server refuses again and again should keep its text in the end', async () => {
  const { session } = await openMira();
  begin();
  rounds.answer = () => ({ status: 'invalid' });
  write(session, createNote(session), 'odd');

  await pass();
  await vi.dynamicImportSettled();
  await pass();

  expect(session.view.size).toBe(0);
  expect(session.state.keptTexts).toMatchObject([{ content: richText('odd') }]);
});

it('with a note the server refuses should keep its text', async () => {
  const { session } = await openMira();
  begin();
  rounds.answer = () => ({ status: 'limit_reached' });

  const note = createNote(session);
  write(session, note, 'one too many');
  await pass();

  expect(session.view.get(note)).toBeUndefined();
  expect(session.state.keptTexts).toMatchObject([
    { cause: 'limit_reached', content: richText('one too many') },
  ]);
});

it.each([
  ['its text stored', () => undefined, 0],
  ['its text impossible to store', refuseTexts, 1],
])(
  'WRK-05 AK3: with a note the server refuses and %s should have it in one place at least',
  async (_case, prepare, left) => {
    const tab = await openMira();
    begin();
    prepare(tab);
    rounds.answer = () => ({ status: 'limit_reached' });

    write(tab.session, createNote(tab.session), 'one too many');
    await pass();

    expect(tab.session.state.keptTexts).toMatchObject([{ content: richText('one too many') }]);
    expect(tab.hiddenNotes.notes.size).toBe(left);
  },
);

it('WRK-06 AK2: with two new notes after the reveal should ask about both', async () => {
  const tab = await openMira();
  begin();

  await comeLate(tab, () => {
    for (const text of ['one', 'two']) write(tab.session, createNote(tab.session), text);
  });

  const texts = tab.session.state.lateNotes.map(({ draft }) => draft.content);
  expect(texts).toEqual([richText('one'), richText('two')]);
});

it('WRK-06 AK2: with the page loaded again before the answer should ask under the same id', async () => {
  const tab = await openMira();
  begin();
  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'too late');
  });
  const [before] = tab.session.state.lateNotes;
  tab.session.stop();

  const { session } = await openMira(tab);
  await pass();

  expect(before?.addedAs).toEqual(expect.any(String));
  expect(session.state.lateNotes).toMatchObject([{ addedAs: before?.addedAs }]);
});

it('WRK-06 AK2: with a note deleted while the others got to see it should delete it for all', async () => {
  const tab = await openMira();
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'first');
  await pass();

  await comeLate(tab, () => {
    tab.session.perform({ operations: [{ op: 'delete', object: note }] });
  });
  const wasRevealed = server.board.entries.length > 0;
  await pass();

  expect(wasRevealed).toBe(true);
  expect(server.board.state.objects.has(note)).toBe(false);
});

it('ZUS-05 AK2: with a revealed note somebody else has changed should keep the later text instead of replacing theirs', async () => {
  const [tab, other] = [await openMira(), await openJonas()];
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'first');
  await pass();
  server.disconnect();
  write(tab.session, note, 'second');
  reveal();
  await pass(2_000);
  server.isReachable = true;
  other.session.reconnect();
  await pass(100);
  write(other.session, note, 'theirs');
  await pass(100);

  tab.session.reconnect();
  await pass();

  expect(textOf(tab.session, note)).toBe('theirs');
  expect(tab.session.state.keptTexts).toMatchObject([
    { object: note, cause: 'changed', content: richText('second') },
  ]);
});

it.each([
  {
    change: 'a text',
    act: (session: BoardSession, note: Id) => {
      write(session, note, 'written offline');
    },
    kept: ['written offline'],
  },
  {
    change: 'a deletion',
    act: (session: BoardSession, note: Id) => {
      session.perform({ operations: [{ op: 'delete', object: note }] });
    },
    kept: [],
  },
])(
  'WRK-06 AK2: with $change made offline and more saved from another device before the reveal should leave that on the board',
  async ({ act, kept }) => {
    const tab = await openMira();
    begin();
    const note = createNote(tab.session);
    write(tab.session, note, 'start');
    await pass();

    await comeLate(tab, () => {
      act(tab.session, note);
      const known = rounds.saved.get(note);
      if (known === undefined) throw new Error('The first text was not saved');
      const content = richText('written elsewhere');
      rounds.saved.set(note, { ...known, version: known.version + 5, content });
    });
    await vi.dynamicImportSettled();
    await pass();

    expect(textOf(tab.session, note)).toBe('written elsewhere');
    const texts = tab.session.state.keptTexts.map(({ content }) => plainText(content));
    expect(texts).toEqual(kept);
  },
);

it('WRK-05 AK3: with the own note being written and moved at an anonymous reveal should tell neither', async () => {
  const [first, second] = [await openMira(), await openJonas()];
  const open = createNote(first.session, 900);
  await pass();
  begin({ names: 'anonymous' });
  const note = createNote(first.session);
  write(first.session, note, 'mine');
  const moving = { objects: [open, note], dx: 1, dy: 1 };
  first.session.showPresence({ writing: note, moving });
  await pass();
  reveal();
  await pass(2_000);

  first.session.showPresence({ pointer: { x: 1, y: 1 } });
  await pass(1_500);

  const shown = second.session.state.people.find(({ name }) => name === 'Mira')?.presence;
  expect(shown).toMatchObject({ pointer: { x: 1, y: 1 }, writing: null, moving: null });
});

it.each([
  { isStored: false, left: ['Ladder'] },
  { isStored: true, left: [] },
])(
  'ZUS-05 AK2: with a kept text inserted during a round should keep it until the hidden note is stored',
  async ({ isStored, left }) => {
    const { session, queue, hiddenNotes } = await openMira();
    begin();
    await pass();
    session.keepText({ object: newId(), field: 'text', content: richText('Ladder') }, 'deleted');
    await pass();
    server.disconnect();
    if (!isStored) hiddenNotes.save = () => Promise.reject(new Error('full'));

    await session.insertText(session.state.keptTexts[0]?.id ?? '', { x: 0, y: 0 });
    await pass();

    expect([...queue.texts.values()].map(({ content }) => plainText(content))).toEqual(left);
    expect(session.state.keptTexts).toHaveLength(left.length);
  },
);

it('WRK-04 AK7: with two tabs writing in the same note at once should show both texts in both', async () => {
  const first = await openMira();
  begin();
  const note = createNote(first.session);
  write(first.session, note, 'start');
  await pass();
  const second = await openMira();
  await pass();

  write(first.session, note, 'start of the first');
  write(second.session, note, 'start of the second');
  await pass();
  await vi.dynamicImportSettled();
  await pass();

  const texts = [...rounds.saved.values()].map(({ content }) => plainText(content ?? richText('')));
  expect(texts.toSorted()).toEqual(['start of the first', 'start of the second']);
  expect(textOf(second.session, note)).toBe('start of the first');
  expect(second.hiddenNotes.notes.size).toBe(0);
  expect(second.session.state.status).toBe('saved');
});

it.each([
  { when: 'before', greetingTakes: 0 },
  { when: 'after', greetingTakes: 100 },
])(
  'WRK-04 AK7: with a text written offline and more saved elsewhere should keep both, with the list $when the answer',
  async ({ greetingTakes }) => {
    const { session, hiddenNotes } = await openMira();
    begin();
    const note = createNote(session);
    write(session, note, 'start');
    await pass();
    server.disconnect();
    write(session, note, 'written offline');
    const known = rounds.saved.get(note);
    if (known === undefined) throw new Error('The first text was not saved');
    const content = richText('written elsewhere');
    rounds.saved.set(note, { ...known, version: known.version + 5, content });
    rounds.greetingTakes = greetingTakes;

    server.isReachable = true;
    session.reconnect();
    await pass(500);
    await vi.dynamicImportSettled();
    await pass();

    const texts = [...rounds.saved.values()].map((saved) =>
      plainText(saved.content ?? richText('')),
    );
    expect(texts.toSorted()).toEqual(['written elsewhere', 'written offline']);
    expect(textOf(session, note)).toBe('written elsewhere');
    expect(hiddenNotes.notes.size).toBe(0);
    expect(session.state.status).toBe('saved');
  },
);

it('WRK-04 AK8: with an overtaken note that cannot be stored as hidden should keep the change', async () => {
  const tab = await openMira();
  server.rules = [lockedByRound];
  const note = createNote(tab.session);
  write(tab.session, note, 'mine');
  tab.hiddenNotes.save = () => Promise.reject(new Error('full'));
  begin();
  // Nothing hidden is confirmed before the connection is gone.
  while (!tab.session.isHidden(note)) await pass(1);
  server.disconnect();
  await pass(100);

  const kept = [...tab.queue.queued.values()];

  expect(tab.session.isHidden(note)).toBe(true);
  expect(kept.flatMap(({ transaction }) => transaction.operations.map(({ op }) => op))).toEqual([
    'create',
    'text',
  ]);
  expect(kept.flatMap(({ texts }) => texts.map(({ content }) => plainText(content)))).toEqual([
    'mine',
  ]);
});

it('WRK-06 AK2: with a note changed by somebody just before a late deletion arrives should keep it', async () => {
  const tab = await openMira();
  const other = await openJonas();
  begin();
  const note = createNote(tab.session);
  write(tab.session, note, 'mine');
  await pass();
  const deletions = vi.spyOn(tab.session, 'perform');

  await comeLate(tab, () => {
    tab.session.perform({ operations: [{ op: 'delete', object: note }] });
  });
  other.session.reconnect();
  const [late] = deletions.mock.lastCall ?? [];

  const anyStand: unknown = expect.any(Number);
  expect(late?.operations).toEqual([{ op: 'delete', object: note, ifUnchangedSince: anyStand }]);
});

it('WRK-06 AK2: with a deletion refused before everybody sees the note should delete it at that moment', async () => {
  const { session } = await openMira();
  begin();
  const note = createNote(session);
  write(session, note, 'mine');
  await pass();
  reveal();
  await pass(500);

  session.perform({ operations: [{ op: 'delete', object: note }] });
  await pass(2_000);

  expect(session.view.get(note)).toBeUndefined();
  expect(server.board.state.objects.has(note)).toBe(false);
});

it('WRK-06 AK2: with a late note offered in two tabs should add it under the same id', async () => {
  const tab = await openMira();
  begin();
  let stored: StoredHiddenNote[] = [];
  await comeLate(tab, () => {
    write(tab.session, createNote(tab.session), 'late');
    // Before anybody is asked.
    stored = [...tab.hiddenNotes.notes.values()];
  });
  tab.session.stop();

  const tabs = await Promise.all([openMira(tab), openMira(tab)]);
  await pass();

  const ids = tabs.map(({ session }) => session.state.lateNotes[0]?.addedAs);
  expect(stored[0]?.addedAs).toEqual(expect.any(String));
  expect(ids).toEqual([stored[0]?.addedAs, stored[0]?.addedAs]);
});
