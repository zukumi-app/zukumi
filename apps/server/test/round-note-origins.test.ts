import { randomUUID } from 'node:crypto';
import type { HiddenNoteDraft, HiddenResult, NoteOrigin } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { richText } from './support/changes.ts';
import type { LiveConnection } from './support/live.ts';
import { hiddenNote, save } from './support/rounds.ts';
import {
  first,
  join,
  jonas,
  reset,
  runningRound,
  setUp,
  tearDown,
} from './support/round-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

/** One tab that goes on from what it knows. */
class Tab {
  readonly writer = randomUUID();
  readonly #connection: LiveConnection;
  readonly #note: HiddenNoteDraft;

  constructor(connection: LiveConnection, note: HiddenNoteDraft) {
    this.#connection = connection;
    this.#note = note;
  }

  save(version: number, base: number, after?: NoteOrigin['after']): Promise<HiddenResult> {
    const note = { ...this.#note, version, content: richText(`${this.writer} ${String(version)}`) };
    const origin = { writer: this.writer, base, ...(after === undefined ? {} : { after }) };
    return save(this.#connection, note, origin);
  }
}

async function twoTabs(others: 'sheets' | 'count' = 'count') {
  const { board, round, reader, writer } = await runningRound({ others });
  const note = hiddenNote(round);
  const tabs = [new Tab(writer, note), new Tab(await join(jonas, board), note)] as const;
  return { note, tabs, reader, writer };
}

it.each(['sheets', 'count'] as const)(
  'WRK-04 AK7: with more versions made offline than in the other tab and others seeing %s should not replace its text',
  async (others) => {
    const { note, tabs } = await twoTabs(others);
    const [offline, online] = tabs;
    await offline.save(1, 0);
    await online.save(2, 1);

    const result = await offline.save(9, 1);

    const { rows } = await sql<{ version: number }>`
      select version from hidden_note where id = ${note.id}
    `.execute(first.database);
    expect(result).toEqual({ id: note.id, version: 9, status: 'outdated', place: null });
    expect(rows).toEqual([{ version: 2 }]);
  },
);

it('WRK-04 AK7: with an answer lost should take the next version of the same tab', async () => {
  const { tabs } = await twoTabs();
  const [tab] = tabs;
  await tab.save(1, 0);
  await tab.save(2, 1);

  const result = await tab.save(5, 1);

  expect(result.status).toBe('saved');
});

it('WRK-04 AK7: with an answer lost and the page loaded again should take the next version', async () => {
  const { tabs } = await twoTabs();
  const [before, again] = tabs;
  await before.save(3, 0);

  const result = await again.save(4, 0, { writer: before.writer, version: 3 });

  expect(result.status).toBe('saved');
});

it('WRK-04 AK7: with a saved version replaced elsewhere and sent again should say that it was saved', async () => {
  const { tabs } = await twoTabs();
  const [offline, online] = tabs;
  await offline.save(1, 0);
  await online.save(2, 1);

  const result = await offline.save(1, 0);

  expect(result).toMatchObject({ status: 'outdated', wasSaved: true });
});

it('WRK-04 AK7: with an older browser that names no origin should let the higher number win', async () => {
  const { note, tabs, writer } = await twoTabs();
  const [tab, other] = tabs;
  await tab.save(1, 0);

  const older = await save(writer, { ...note, version: 4 });
  const next = await other.save(5, 1);

  expect(older.status).toBe('saved');
  expect(next.status).toBe('outdated');
});

it('WRK-04 AK7: with the same new note from two tabs at once should save only one', async () => {
  const { writer, round } = await runningRound({ others: 'count' });
  const note = hiddenNote(round);

  const answers = await Promise.all(
    [1, 2].map((version) => save(writer, { ...note, version }, { writer: randomUUID(), base: 0 })),
  );

  expect(answers.map(({ status }) => status).toSorted()).toEqual(['outdated', 'saved']);
});

it('WRK-04 AK6: with the note, writer and version of somebody else should only refuse', async () => {
  const { note, tabs, reader } = await twoTabs();
  const [tab] = tabs;
  await tab.save(1, 0);

  const result = await save(reader, note, { writer: tab.writer, base: 0 });

  expect(result).toEqual({ id: note.id, version: 1, status: 'forbidden', place: null });
});

it('WRK-05 AK2: with a second tab open should tell nobody which tab has written', async () => {
  const { note, tabs, reader, writer } = await twoTabs();
  const [tab, other] = tabs;
  await tab.save(1, 0);
  await other.save(2, 1);
  await tab.save(9, 1);
  await writer.next('own_hidden_notes', ({ notes }) => notes.some(({ id }) => id === note.id));

  const received = JSON.stringify([reader.messages, writer.messages]);

  // Only the text the writer has chosen may name them.
  const withoutTexts = received.replaceAll(/"text":"[^"]*"/g, '');
  expect([tab.writer, other.writer].filter((id) => withoutTexts.includes(id))).toEqual([]);
  expect(withoutTexts).not.toContain('writers');
});
