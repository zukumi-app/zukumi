import { plainText } from '@zukumi/model';
import { boardDetailsSchema, type RoundSettings } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { richText, textOf } from './support/changes.ts';
import { countWaiting, queueBehindLock } from './support/locks.ts';
import { hiddenNote, save } from './support/rounds.ts';
import { accountOf } from './support/server.ts';
import {
  untilRevealMs,
  lateInCountdownMs,
  patience,
  wholeBoard,
  tooLong,
  oneLook,
  anonymous,
  first,
  aylin,
  jonas,
  advance,
  runningRound,
  read,
  reveal,
  revealed,
  untilRevealed,
  store,
  setUp,
  reset,
  tearDown,
} from './support/round-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

it('WRK-06 AK1, AK3: with the round revealed should send all notes at once with one time', async () => {
  const { board, round, reader, writer } = await runningRound();
  const notes = [hiddenNote(round), hiddenNote(round, { place: { x: 500, y: 100 } })];
  for (const note of notes) await save(writer, note);

  await reveal(board, round);

  const [here, there] = await Promise.all([revealed(reader), revealed(writer)]);
  const { objects } = await read(board);
  const { shown_at: shownAt } = await first.database
    .selectFrom('round')
    .select('shown_at')
    .where('id', '=', round)
    .executeTakeFirstOrThrow();
  expect(here.entries).toHaveLength(1);
  expect(here.entries[0]?.shownAt).toBe(shownAt?.toISOString());
  expect(there.entries).toEqual(here.entries);
  expect(objects).toHaveLength(2);
  expect(objects.map((object) => plainText(textOf(object).content))).toEqual([
    'Only for me',
    'Only for me',
  ]);
  expect(objects.map(({ props }) => 'author' in props && props.author)).toEqual([
    accountOf('jonas'),
    accountOf('jonas'),
  ]);
});

it.each(['withheld', 'anonymous'] as const)(
  'NOT-07 AK3, AK4: with names %s should reveal notes without an author',
  async (names) => {
    const { board, round, reader, writer } = await runningRound({ names });
    await save(writer, hiddenNote(round));

    await reveal(board, round);

    await revealed(reader);
    const { objects } = await read(board);
    expect(objects).toMatchObject([{ kind: 'note', props: { author: null } }]);
  },
);

it('NOT-07 AK4: with names shown on the board afterwards should keep the rule of the round', async () => {
  const { board, round, reader, writer } = await runningRound({ names: 'withheld' });
  await save(writer, hiddenNote(round));
  await reveal(board, round);
  await revealed(reader);
  const { version } = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);

  const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': `"${String(version)}"` },
    body: { authorDisplay: 'always' },
  });

  expect(status).toBe(200);
  expect((await read(board)).objects).toMatchObject([{ kind: 'note', props: { author: null } }]);
});

it('WRK-05 AK3: with a look of its own in an anonymous round should store and reveal the note like all others', async () => {
  const { board, round, reader, writer } = await runningRound(anonymous);
  await save(writer, hiddenNote(round, { look: { format: 'normal', scale: 2, color: 'mint' } }));
  const { rows } = await sql<{ look: object }>`
    select look from hidden_note where round_id = ${round}
  `.execute(first.database);

  await reveal(board, round);

  await revealed(reader);
  expect(rows).toEqual([{ look: oneLook }]);
  expect((await read(board)).objects).toMatchObject([{ kind: 'note', props: oneLook }]);
});

it('WRK-06 AK2: with an empty note should reveal nothing of it', async () => {
  const { board, round, reader, writer } = await runningRound();
  await save(writer, hiddenNote(round, { content: richText('') }));

  await reveal(board, round);

  await revealed(reader);
  expect((await read(board)).objects).toEqual([]);
});

it('WRK-06 AK1: with more formatting than anybody could save now should still reveal all of it', async () => {
  const { board, round, reader, writer } = await runningRound();
  const note = hiddenNote(round);
  await save(writer, note);
  const [bold, italic, underline] = (['bold', 'italic', 'underline'] as const).map((type) => ({
    type,
  }));
  const content = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: Array.from(Array(2_000).keys(), (index) => ({
          type: 'text',
          text: 'words',
          marks: [[bold], [bold, italic], [bold, italic, underline], [bold, italic]][index % 4],
        })),
      },
    ],
  };
  await store(note.id, content);

  await reveal(board, round);

  await revealed(reader);
  const [object] = (await read(board)).objects;
  expect(textOf(object).content).toEqual(content);
});

it('WRK-06 AK4: with a stored note that cannot be built should reveal its words and all others', async () => {
  const { board, round, reader, writer } = await runningRound();
  const broken = hiddenNote(round);
  await save(writer, broken);
  await save(writer, hiddenNote(round, { place: { x: 500, y: 100 }, content: richText('Fine') }));
  const unknown = [{ type: 'text', text: 'Broken', marks: [{ type: 'blink' }] }];
  await store(broken.id, { type: 'doc', content: [{ type: 'paragraph', content: unknown }] });

  await reveal(board, round);

  await revealed(reader);
  const { objects } = await read(board);
  expect(objects.map((object) => plainText(textOf(object).content)).toSorted()).toEqual([
    'Broken',
    'Fine',
  ]);
});

it('WRK-06 AK2: with a note changed until the last moment should reveal how it was then', async () => {
  const { board, round, reader, writer } = await runningRound();
  const note = hiddenNote(round);
  await save(writer, note);
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
  advance(lateInCountdownMs);
  const last = { ...note, version: 2, content: richText('Finished in time') };

  const result = await save(writer, last);

  advance(untilRevealMs - lateInCountdownMs);
  await revealed(reader);
  const { objects } = await read(board);
  expect(result.status).toBe('saved');
  expect(objects.map((object) => plainText(textOf(object).content))).toEqual(['Finished in time']);
});

it('with a note that arrives after the reveal should say that the round is over', async () => {
  const { board, round, reader, writer } = await runningRound();
  await reveal(board, round);
  await untilRevealed(round);

  const result = await save(writer, hiddenNote(round));

  expect(result.status).toBe('round_over');
  expect(reader.of('hidden_results')).toEqual([]);
});

it.each<[RoundSettings['names'], string | null]>([
  ['shown', accountOf('jonas')],
  ['withheld', null],
  ['anonymous', null],
])(
  'with a late note after a round with names %s should add it once by the same rule',
  async (names, author) => {
    const { board, round, reader } = await runningRound({ names });
    await reveal(board, round);
    await untilRevealed(round);
    advance(1_000);
    const { id, place, look, content } = hiddenNote(round);
    const path = `/api/boards/${board}/rounds/${round}/late`;

    const answers = [
      await jonas.request('POST', path, { body: { id, place, look, content } }),
      await jonas.request('POST', path, { body: { id, place, look, content } }),
    ];

    await reader.next('entries');
    expect(answers.map(({ status }) => status)).toEqual([204, 204]);
    expect((await read(board)).objects).toMatchObject([{ id, kind: 'note', props: { author } }]);
  },
);

it.each([
  ['23 hours 59 minutes', { status: 204, body: undefined, notes: 1 }],
  ['24 hours', { status: 409, body: { code: 'round_over' }, notes: 0 }],
])(
  'with a late note %s after the reveal should take it only within a day',
  async (since, expected) => {
    const { board, round } = await runningRound({ names: 'anonymous', others: 'count' });
    await reveal(board, round);
    await untilRevealed(round);
    advance(1_000);
    // Nobody would still be signed in if the clock went on that far.
    await sql`
      update round set shown_at = shown_at - ${since}::interval where id = ${round}
    `.execute(first.database);
    const { id, place, look, content } = hiddenNote(round);

    const answer = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/late`, {
      body: { id, place, look, content },
    });

    const { objects } = await read(board);
    expect({ ...answer, notes: objects.length }).toMatchObject(expected);
  },
);

it('WRK-06 AK4: with a note saved while the board is locked should be part of the reveal', async () => {
  const { board, round, reader, writer } = await runningRound();
  const note = hiddenNote(round);

  const [result] = await queueBehindLock(first.database, board, [() => save(writer, note)]);
  await reveal(board, round);

  await revealed(reader);
  expect(result?.status).toBe('saved');
  expect((await read(board)).objects).toMatchObject([{ id: note.id }]);
});

it('WRK-05 AK3: with the notes revealed should not lay them down in the order of their ids', async () => {
  const { board, round, reader, writer } = await runningRound({
    area: wholeBoard,
    others: 'count',
  });
  const notes = Array.from({ length: 12 }, () => hiddenNote(round));
  for (const note of notes) await save(writer, note);

  await reveal(board, round);

  await revealed(reader);
  const { objects } = await read(board);
  const inRows = objects.toSorted((a, b) =>
    a.props.y === b.props.y ? a.props.x - b.props.x : a.props.y - b.props.y,
  );
  expect(objects).toHaveLength(12);
  expect(inRows.map(({ id }) => id)).not.toEqual(notes.map(({ id }) => id).toSorted());
});

it('WRK-06 AK4: with the notes revealed while one is being saved should say that the round is over', async () => {
  const { round, writer } = await runningRound({ others: 'count' });

  const { saving } = await first.database.transaction().execute(async (lock) => {
    await sql`select from round where id = ${round} for update`.execute(lock);
    const running = save(writer, hiddenNote(round));
    await vi.waitUntil(async () => (await countWaiting(lock)) === 1, patience);
    await sql`update round set shown_at = now() where id = ${round}`.execute(lock);
    return { saving: running };
  });

  expect(await saving).toMatchObject({ status: 'round_over' });
});

it('WRK-06 AK4: with three attempts failed should reveal beside everything instead of never', async () => {
  const { board, round, reader, writer } = await runningRound();
  const note = hiddenNote(round);
  await save(writer, note);
  await sql`update round set attempts = 3 where id = ${round}`.execute(first.database);

  await reveal(board, round);

  await revealed(reader);
  const { objects } = await read(board);
  expect(objects.map(({ id, kind }) => [id, kind])).toEqual([[note.id, 'note']]);
  expect(objects[0]?.props.x).toBeGreaterThan(1_200);
});

it('with a late note that is too long should refuse it', async () => {
  const { board, round } = await runningRound();
  await reveal(board, round);
  await untilRevealed(round);
  const { id, place, look } = hiddenNote(round);

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/late`, {
    body: { id, place, look, content: tooLong },
  });

  expect(status).toBe(400);
});

it('with a full board should refuse a late note', async () => {
  const { board, round, writer } = await runningRound();
  const only = hiddenNote(round);
  await save(writer, only);
  await reveal(board, round);
  await untilRevealed(round);
  advance(1_000);
  const { rows } = await sql<{ limit: number }>`
    select board_objects as limit from organization
  `.execute(first.database);
  await sql`update organization set board_objects = 1`.execute(first.database);
  onTestFinished(async () => {
    await sql`update organization set board_objects = ${rows[0]?.limit}`.execute(first.database);
  });
  const { id, place, look, content } = hiddenNote(round);

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/late`, {
    body: { id, place, look, content },
  });

  expect(status).toBe(507);
  expect((await read(board)).objects).toMatchObject([{ id: only.id }]);
});
