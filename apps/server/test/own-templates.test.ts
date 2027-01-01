import { randomUUID } from 'node:crypto';
import { kinds, limits, plainText, type Id, type Ranked } from '@zukumi/model';
import {
  boardVersionSchema,
  insertedTemplateSchema,
  ownTemplatePageSchema,
  problemSchema,
  voteInfoSchema,
  type TemplateAudience,
} from '@zukumi/model/service';
import { newTextField } from '@zukumi/model/text';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { StorageUsage } from '../src/media/storage-usage.ts';
import { Documents } from '../src/document/documents.ts';
import { Sessions } from '../src/identity/sessions.ts';
import { insertPart } from '../src/withheld/withheld-store.ts';
import { richText, textOf } from './support/changes.ts';
import { idIn } from './support/client.ts';
import { tablesWith } from './support/keeper.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf } from './support/server.ts';
import { commentsOf, saying, startThread } from './support/talk.ts';
import {
  server,
  aylin,
  emil,
  mira,
  lotte,
  put,
  note,
  frame,
  boardWith,
  save,
  saved,
  namesFor,
  insert,
  objectsOn,
  textsOn,
  createTeam,
  setUp,
  prepare,
  tearDown,
} from './support/own-templates.ts';

beforeAll(setUp);

beforeEach(prepare);

afterAll(tearDown);

it('BRD-06 AK3: with a board saved for oneself should put the same contents on another board', async () => {
  const template = await saved(aylin, await boardWith('Wood', 'Glue'));
  const other = await boardWith('Already here');

  const { status, body } = await insert(aylin, other, template.id);

  expect(status).toBe(201);
  expect(insertedTemplateSchema.parse(body).objects).toHaveLength(2);
  expect(await textsOn(other)).toEqual(['Already here', 'Glue', 'Wood']);
});

it('BRD-06 AK3: with only a frame saved should take what is in it and nothing else', async () => {
  const board = await boardWith('Outside');
  const around = randomUUID();
  await put(board, frame(around), note(randomUUID(), 'Inside', { parent: around }));
  const template = await saved(aylin, board, { frame: around });
  const other = await aylin.createBoard();

  await insert(aylin, other, template.id);

  expect(await textsOn(other)).toEqual(['', 'Inside']);
});

it('BRD-06 AK3: with a text in Markdown should keep its form and all of its signs', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  const form = { readAs: 'markdown', sizing: 'fixed', width: 640 } as const;
  const props = { ...kinds.text.defaults(), ...form, x: 0, y: 0, order: 'V00001' };
  const lines = ['# Party', '', '- [ ] **Bread**', '| Who | What |', '| --- | --- |'];
  const paragraphs = lines.flatMap((line) => richText(line).content);
  const content = { type: 'doc' as const, content: paragraphs };
  await put(board, { id, kind: 'text', props, texts: { text: newTextField(id, content) } });
  const template = await saved(aylin, board);
  const other = await aylin.createBoard();

  await insert(aylin, other, template.id);

  const [inserted] = await objectsOn(other);
  expect(inserted).toMatchObject({ kind: 'text', props: form });
  expect(textOf(inserted).content).toEqual(content);
  expect(template.objects).toMatchObject([{ kind: 'text', props: form }]);
});

it('BRD-06 AK4: with notes of somebody should keep neither who has written nor who is assigned', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  const others: Record<`assignees/${string}`, Ranked> = {
    [`assignees/${accountOf('emil')}`]: { rank: 'V00000' },
  };
  await put(board, note(id, 'Wood', { assignee: accountOf('emil'), ...others }));

  const { id: template } = await saved(aylin, board);

  const row = await server.database
    .selectFrom('template')
    .select(['objects', 'preview'])
    .where('id', '=', template)
    .executeTakeFirstOrThrow();
  expect(JSON.stringify(row)).not.toContain(accountOf('aylin'));
  expect(JSON.stringify(row)).not.toContain(accountOf('emil'));
  expect(JSON.stringify(row)).not.toContain(id);
});

it('BRD-06 AK3: with a template saved earlier should show it like the objects it inserts', async () => {
  const { id: template } = await saved(aylin, await boardWith('Wood'));
  const [emils, aylins] = [accountOf('emil'), accountOf('aylin')];
  const props = { assignee: aylins, [`assignees/${emils}`]: { rank: 'V00000' } };
  await sql`update template
    set preview = jsonb_set(preview::jsonb, '{0,props}', (preview::jsonb #> '{0,props}') || ${JSON.stringify(props)}::jsonb)
    where id = ${template}`.execute(server.database);

  const { items } = await aylin.get('/api/own-templates', ownTemplatePageSchema);

  const [shown] = items.find(({ id }) => id === template)?.objects ?? [];
  expect(shown?.props).toMatchObject({ assignee: null });
  expect(JSON.stringify(shown)).not.toContain(emils);
});

it('BRD-06 AK4: with comments and votes on the board should take neither along', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  await put(board, note(id, 'Wood'));
  await startThread(aylin, board, saying('Zwickelfalter'), { type: 'object', object: id });
  const started = await aylin.request('POST', `/api/boards/${board}/votes`, {
    body: {
      ...{ question: 'Wurzelbold?', perPerson: 3, perObject: 1, guestsMayVote: true },
      ...{ frame: null, durationMs: null, endsAt: null },
    },
  });
  const vote = voteInfoSchema.parse(started.body).id;
  await aylin.request('PUT', `/api/boards/${board}/votes/${vote}/choices/${id}`, {
    body: { votes: 1 },
  });
  const other = await aylin.createBoard();

  const template = await saved(aylin, board);

  await insert(aylin, other, template.id);
  const votes = await aylin.request('GET', `/api/boards/${other}/votes`);
  expect(await textsOn(other)).toEqual(['Wood']);
  expect((await commentsOf(aylin, other)).threads).toEqual([]);
  expect(votes.body).toMatchObject({ items: [] });
  expect(await tablesWith(server.database, 'Zwickelfalter')).toContain('comment');
  expect(await tablesWith(server.database, 'Zwickelfalter')).not.toContain('template');
  expect(await tablesWith(server.database, 'Wurzelbold')).toContain('vote');
  expect(await tablesWith(server.database, 'Wurzelbold')).not.toContain('template');
});

it.each([
  ['full', true],
  ['edit', false],
] as const)(
  'BRD-06 AK5, ZFL-09 AK2: with the right to %s should add what a template protects as protected: %s',
  async (right, isProtected) => {
    const [board, other] = [await aylin.createBoard(), await aylin.createBoard()];
    await put(board, note(randomUUID(), 'Rules', { locked: true, protected: true }));
    const audience = { type: 'team', team: await createTeam('emil') } as const;
    const template = await saved(aylin, board, { audience });
    await aylin.share(other, accountOf('emil'), right);

    const { status } = await insert(emil, other, template.id);

    expect(status).toBe(201);
    expect((await objectsOn(other)).map(({ props }) => [props.locked, props.protected])).toEqual([
      [true, isProtected],
    ]);
  },
);

it('BRD-06 AK4: with something deleted or hidden should not take it along', async () => {
  const board = await boardWith('Open');
  const [deleted, hidden] = [randomUUID(), randomUUID()];
  await put(board, note(deleted, 'Zwirbelkranz'), note(hidden, 'Quandelbirne'));
  await server.app
    .get(Documents)
    .change(board, () =>
      Promise.resolve({ operations: [{ op: 'delete', object: deleted }], result: null }),
    );
  // As if hiding had only just begun: known as hidden, but still in the document.
  await insertPart(server.database, board, {
    ...{ id: hidden, type: 'object', hiddenBy: accountOf('aylin'), seq: 2 },
    objects: (await objectsOn(board)).filter(({ id }) => id === hidden),
    ...{ detached: [], secretPictures: [] },
  });
  const known = await tablesWith(server.database, 'Quandelbirne');

  const { objects } = await saved(aylin, board);

  expect(objects.map((object) => plainText(textOf(object).content))).toEqual(['Open']);
  expect(known).toContain('withheld_object');
  expect(await tablesWith(server.database, 'Zwirbelkranz')).not.toContain('template');
  expect(await tablesWith(server.database, 'Quandelbirne')).not.toContain('template');
});

it('WRK-04 AK8: with a round going on should pause saving', async () => {
  const board = await boardWith('Open');
  await beginRound(server, board);

  const { status, body } = await save(aylin, board);

  expect([status, problemSchema.parse(body).code]).toEqual([409, 'round_running']);
});

it.each(['view', 'comment', 'edit'] as const)(
  'BRD-06 AK3: with the right to %s should not save the board',
  async (right) => {
    const board = await boardWith('Wood');
    await aylin.share(board, accountOf('emil'), right);

    const { status } = await save(emil, board);

    expect(status).toBe(403);
  },
);

it('BRD-06 AK3: with full access should let somebody save the board of another', async () => {
  const board = await boardWith('Wood');
  await aylin.share(board, accountOf('emil'), 'full');

  const { status } = await save(emil, board);

  expect(status).toBe(201);
});

it('ZUG-10 AK5: with a reason for an hour should not let the administration save the board', async () => {
  const team = await createTeam();
  const made = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  const board = idIn(made);
  await put(board, note(randomUUID(), 'Wood'));
  await mira.request('POST', `/api/boards/${board}/reason`, { body: { reason: 'security' } });

  const { status } = await save(mira, board);

  expect(status).toBe(403);
});

it('BRD-06 AK3: with an account of a guest should save nothing, even with an entry for full access', async () => {
  const [board, name] = [await boardWith('Wood'), randomUUID()];
  await aylin.share(board, accountOf('lotte'), 'edit');
  await server.database
    .updateTable('board_access')
    .set({ access_right: 'full' })
    .where('board_id', '=', board)
    .where('account_id', '=', accountOf('lotte'))
    .execute();

  const { status } = await save(lotte, board, { name });

  expect(status).toBe(403);
  expect(await tablesWith(server.database, name)).not.toContain('template');
});

it('BRD-06 AK3: with a template for oneself should show it to nobody else', async () => {
  const name = randomUUID();
  const { id } = await saved(aylin, await boardWith('Wood'), { name });
  const board = await emil.createBoard();

  const { status } = await insert(emil, board, id);

  expect(status).toBe(404);
  expect(await namesFor(emil)).not.toContain(name);
  expect(await namesFor(mira)).not.toContain(name);
});

it('BRD-06 AK3: with a template for the team should show it to its members only', async () => {
  const name = randomUUID();
  const team = await createTeam('emil');

  await saved(aylin, await boardWith('Wood'), { name, audience: { type: 'team', team } });

  expect(await namesFor(emil)).toContain(name);
  expect(await namesFor(mira)).not.toContain(name);
});

it('BRD-06 AK3: with a team of others should not save a template for it', async () => {
  const team = await createTeam();
  const board = await emil.createBoard();

  const { status } = await save(emil, board, { audience: { type: 'team', team } });

  expect(status).toBe(404);
});

it('BRD-06 AK3: with the organization should let only its administration save, and all but guests see it', async () => {
  const [board, name] = [await mira.createBoard(), randomUUID()];
  await put(board, note(randomUUID(), 'Wood'));
  const audience: TemplateAudience = { type: 'organization' };

  const refused = await save(aylin, await boardWith('Wood'), { audience });
  await saved(mira, board, { name, audience });

  expect(refused.status).toBe(403);
  expect(await namesFor(emil)).toContain(name);
  expect(await namesFor(lotte)).toEqual([]);
});

it.each([
  ['the one who has made it', 'emil', 204],
  ['the owner of the team', 'aylin', 204],
  ['another member', 'jonas', 403],
  ['somebody else', 'mira', 404],
] as const)(
  'BRD-06 AK3: with %s deleting a template of the team should answer as it is due',
  async (...[, person, expected]) => {
    const team = await createTeam('emil', 'jonas');
    const board = await emil.createBoard();
    await put(board, note(randomUUID(), 'Wood'));
    const { id } = await saved(emil, board, { audience: { type: 'team', team } });

    const { status } = await (
      await server.signIn(person)
    ).request('DELETE', `/api/own-templates/${id}`);

    expect(status).toBe(expected);
  },
);

it.each([
  ['another administrator', 'jonas', 204, false],
  ['a member', 'emil', 403, true],
  ['a guest', 'lotte', 404, true],
] as const)(
  'BRD-06 AK3: with %s deleting a template of the organization should answer as it is due',
  async (...[, person, expected, isLeft]) => {
    const [board, name] = [await mira.createBoard(), randomUUID()];
    await put(board, note(randomUUID(), 'Wood'));
    const { id } = await saved(mira, board, { name, audience: { type: 'organization' } });
    const client = await server.signIn(person);

    const { status } = await client.request('DELETE', `/api/own-templates/${id}`);

    expect(status).toBe(expected);
    expect((await namesFor(aylin)).includes(name)).toBe(isLeft);
  },
);

it('VWC-01 AK1: with templates deleted should record by id those that others could use', async () => {
  const team = await createTeam('emil');
  const [ofMira, ofEmil] = [await mira.createBoard(), await emil.createBoard()];
  for (const board of [ofMira, ofEmil]) await put(board, note(randomUUID(), 'Wood'));
  const mine = await saved(mira, ofMira);
  const forAll = await saved(mira, ofMira, { audience: { type: 'organization' } });
  const forTeam = await saved(emil, ofEmil, { audience: { type: 'team', team } });
  await mira.request('DELETE', `/api/own-templates/${mine.id}`);
  await mira.request('DELETE', `/api/own-templates/${forAll.id}`);
  await emil.request('DELETE', `/api/own-templates/${forTeam.id}`);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_type', 'target_id', 'before', 'after'])
    .where('action', '=', 'template.deleted')
    .where(sql<Id>`before ->> 'id'`, 'in', [mine.id, forAll.id, forTeam.id])
    .orderBy('happened_at')
    .execute();

  expect(events).toMatchObject([
    {
      ...{ actor_id: accountOf('mira'), target_type: 'organization' },
      ...{ before: { type: 'template', id: forAll.id }, after: null },
    },
    {
      ...{ actor_id: accountOf('emil'), target_type: 'team', target_id: team },
      ...{ before: { type: 'template', id: forTeam.id }, after: null },
    },
  ]);
});

it('BRD-06 AK3: with a repeated request should save one template only', async () => {
  const [board, key, name] = [await boardWith('Wood'), randomUUID(), randomUUID()];

  const answers = await Promise.all([1, 2, 3].map(() => saved(aylin, board, { key, name })));

  expect(new Set(answers.map(({ id }) => id)).size).toBe(1);
  expect((await namesFor(aylin)).filter((each) => each === name)).toHaveLength(1);
});

it('BRD-06 AK3: with an empty board should have nothing to save', async () => {
  const { status } = await save(aylin, await aylin.createBoard());

  expect(status).toBe(400);
});

it('BRD-06 AK3: with as many templates as somebody can have should say so', async () => {
  const board = await emil.createBoard();
  await put(board, note(randomUUID(), 'Wood'));
  const { id } = await saved(emil, board);
  const { organization_id: organization } = await server.database
    .selectFrom('template')
    .select('organization_id')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  await server.database
    .insertInto('template')
    .values(
      Array.from({ length: limits.templatesPerAudience }, () => ({
        id: randomUUID(),
        organization_id: organization,
        owner_id: accountOf('emil'),
        team_id: null,
        created_by: accountOf('emil'),
        creation_key: randomUUID(),
        created_at: new Date(),
        name: 'Many',
        objects: '[]',
        preview: '[]',
        steps: '[]',
      })),
    )
    .execute();

  const { status, body } = await save(emil, board);

  await server.database.deleteFrom('template').where('name', '=', 'Many').execute();
  expect([status, problemSchema.parse(body).code]).toEqual([409, 'too_many_templates']);
});

it('SVE-03 AK1: with a template inserted should keep the board as a version like after any change', async () => {
  const template = await saved(aylin, await boardWith('Wood'));
  const board = await aylin.createBoard();
  await insert(aylin, board, template.id);

  const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'With the template' },
  });

  expect(boardVersionSchema.parse(body).name).toBe('With the template');
});

it('with a board without pictures should neither copy nor save it with a sum of all pictures', async () => {
  const board = await aylin.createBoard();
  await put(board, note(randomUUID(), 'Plans'));
  const summing = vi.spyOn(StorageUsage.prototype, 'aroundBoard');

  const template = await save(aylin, board);
  const copy = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Copy', withVoteResults: false },
  });

  expect([template.status, copy.status]).toEqual([201, 201]);
  expect(summing).not.toHaveBeenCalled();
  summing.mockRestore();
});

it('BRD-06 AK3: with the role of the administration taken away since should not delete a template', async () => {
  const [board, name] = [await mira.createBoard(), randomUUID()];
  await put(board, note(randomUUID(), 'Wood'));
  const { id } = await saved(mira, board, { name, audience: { type: 'organization' } });
  const sessions = server.app.get(Sessions);
  const resolve = sessions.resolve.bind(sessions);
  vi.spyOn(sessions, 'resolve').mockImplementationOnce(async (token) => {
    const session = await resolve(token);
    return session === null ? null : { ...session, role: 'admin' };
  });

  const { status } = await emil.request('DELETE', `/api/own-templates/${id}`);

  expect(status).toBe(403);
  expect(await namesFor(aylin)).toContain(name);
});
