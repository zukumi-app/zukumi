import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, type Id, type Operation } from '@zukumi/model';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { personalDataSections } from '../src/administration/personal-data.ts';
import { Documents } from '../src/document/documents.ts';
import { personColumns } from '../src/keeper/person-columns.ts';
import { newNote, newText, richText, textOf, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { acceptLink, createLink } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound } from './support/rounds.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { saying, startThread } from './support/talk.ts';

interface DataFile {
  readonly data: Readonly<Record<string, unknown>>;
  readonly withoutAccess: { readonly missing: string[]; readonly askAt: string };
  readonly withheld?: { readonly sections: string[]; readonly availableAt: string };
}

interface DataEvent {
  readonly at: string;
  readonly action: string;
  readonly isOwnAction: boolean;
  readonly isAffected: boolean;
  readonly before: unknown;
  readonly after: unknown;
}

const path = `/api/organization/accounts/${accountOf('aylin')}/data`;
let server: TestServer;
let mira: Client;
let aylin: Client;
let board: Id;

beforeAll(async () => {
  server = await startServer();
  mira = await server.signIn('mira');
  aylin = await server.signIn('aylin');
  board = await aylin.createBoard('Secret plans');
  await aylin.request('PATCH', '/api/me/preferences', {
    body: { colorScheme: 'dark', motion: 'reduced', singleKeyShortcuts: false },
  });
  await aylin.request('PUT', `/api/boards/${board}/visit`, {
    body: { view: { center: { x: 1, y: 2 }, zoom: 1 } },
  });
  await writeNote('aylin', 'My own thought');
  await writeNote('mira', 'Thought of somebody else');
  await startThread(aylin, board, saying('My own comment', accountOf('mira')));
  await startThread(mira, board, saying('Comment of somebody else', accountOf('aylin')));
});

afterAll(async () => {
  await server.close();
});

async function writeNote(person: 'aylin' | 'mira', text: string): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const note = randomUUID();
  if (person === 'mira') await aylin.share(board, accountOf('mira'), 'edit');
  await copy.submit(accountOf(person), [transaction(newNote(note), newText(note, text))]);
  await copy.saveSnapshot();
  leave();
}

it('VWC-04 AK2: with the own account should give the person everything as a file', async () => {
  const { status, headers, body } = await aylin.request('GET', '/api/me/data');

  const { data, withheld } = body as DataFile;
  expect(status).toBe(200);
  expect(headers.get('content-disposition')).toBe('attachment; filename="zukumi-data.json"');
  expect(headers.get('cache-control')).toBe('no-store');
  expect(withheld).toBeUndefined();
  expect(Object.keys(data)).toEqual(personalDataSections.map(({ name }) => name));
  expect(data).toMatchObject({
    account: { id: accountOf('aylin'), name: 'Aylin Torun', role: 'member' },
    preferences: { colorScheme: 'dark', motion: 'reduced', singleKeyShortcuts: false },
    ownBoards: [{ board }],
    visits: [{ board }],
    writtenNotes: [{ board, text: 'My own thought', isDeleted: false }],
    comments: { written: [{ board, body: [{ text: 'My own comment' }, { type: 'mention' }] }] },
    notifications: {
      received: [{ kind: 'mention', board, readAt: null }],
      caused: [{ kind: 'mention', board }],
    },
  });
  expect(data.boardNames).toContainEqual({ board, name: 'Secret plans' });
});

it('VWC-04 AK2: with the own data should reveal nothing others have written', async () => {
  const { body } = await aylin.request('GET', '/api/me/data');

  expect(JSON.stringify(body)).not.toMatch(/Thought of somebody else|Comment of somebody else/);
});

describe('with rights that one person has given to another', () => {
  let own: TestServer;
  let administrator: Client;
  let member: Client;

  /** Mira gives Aylin rights in every way there is, and both mention others. */
  beforeAll(async () => {
    own = await startServer();
    [administrator, member] = await Promise.all([own.signIn('mira'), own.signIn('aylin')]);
    const theirs = await administrator.createBoard('Plans');
    await administrator.share(theirs, accountOf('aylin'), 'edit');
    const { id: team } = await created('/api/teams', {
      name: 'Club',
      color: 'ocean',
      sign: 'leaf',
    });
    const { id: project } = await created(`/api/teams/${team}/projects`, { name: 'Spring' });
    await put(`/api/teams/${team}/members/${accountOf('aylin')}`, { role: 'member' });
    await put(`/api/projects/${project}/access/${accountOf('aylin')}`, { right: 'view' });
    await put(`/api/teams/${team}/members/${accountOf('emil')}`, { role: 'member' });
    await startThread(member, theirs, saying('Look: ', accountOf('mira')));
    await startThread(administrator, theirs, saying('Look: ', accountOf('aylin')));
  });

  afterAll(async () => {
    await own.close();
  });

  async function created(target: string, body: object): Promise<{ id: Id }> {
    const answer = await administrator.request('POST', target, { body });
    if (answer.status !== 201) throw new Error(`${target} failed with ${String(answer.status)}`);
    return answer.body as { id: Id };
  }

  async function put(target: string, body: object): Promise<void> {
    const { status } = await administrator.request('PUT', target, { body });
    if (status !== 204) throw new Error(`${target} failed with ${String(status)}`);
  }

  async function eventsIn(client: Client): Promise<Omit<DataEvent, 'at'>[]> {
    const { body } = await client.request('GET', '/api/me/data');
    const { administration } = (body as DataFile).data;
    return (administration as { events: DataEvent[] }).events.map(({ at: _at, ...event }) => event);
  }

  it('VWC-04 AK2: should tell the affected person what has changed, but not who did it', async () => {
    const affected = { isOwnAction: false, isAffected: true };

    expect(await eventsIn(member)).toEqual([
      { action: 'board.access_changed', ...affected, before: null, after: 'edit' },
      { action: 'team.member_changed', ...affected, before: null, after: 'member' },
      { action: 'project.access_changed', ...affected, before: null, after: 'view' },
    ]);
  });

  it('VWC-04 AK2: should tell the acting person what was given, but not to whom', async () => {
    const events = await eventsIn(administrator);

    const given = events.filter(
      ({ action, isAffected }) => action.endsWith('_changed') && !isAffected,
    );
    expect(given.map(({ action, isOwnAction, after }) => [action, isOwnAction, after])).toEqual([
      ['board.access_changed', true, 'edit'],
      ['team.member_changed', true, 'member'],
      ['project.access_changed', true, 'view'],
      ['team.member_changed', true, 'member'],
    ]);
  });

  it.each([
    ['the own file of the affected person', 'aylin', '/api/me/data'],
    ['the own file of the acting person', 'mira', '/api/me/data'],
    ['the file for the administration', 'aylin', path],
  ] as const)('VWC-04 AK2: in %s should name nobody else', async (_case, about, target) => {
    const client = target === path || about === 'mira' ? administrator : member;
    const others = await own.database
      .selectFrom('account')
      .select(['id', 'display_name', 'email'])
      .where('id', '<>', accountOf(about))
      .execute();

    const { status, body } = await client.request('GET', target);

    const file = JSON.stringify(body);
    const traces = others.flatMap((other) =>
      Object.values(other).filter((value) => value !== null && file.includes(value)),
    );
    expect(status).toBe(200);
    expect(others.length).toBeGreaterThan(3);
    expect(traces).toEqual([]);
  });
});

it('VWC-04 AK2: with somebody removed from a team should tell them what ended, but not where', async () => {
  const own = await startServer();
  const [owner, former] = await Promise.all([own.signIn('aylin'), own.signIn('emil')]);
  const made = await owner.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const { id: team } = made.body as { id: Id };
  const membership = `/api/teams/${team}/members/${accountOf('emil')}`;
  await owner.request('PUT', membership, { body: { role: 'member' } });
  const { body: created } = await owner.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  const { id: place } = created as { id: Id };
  await owner.share(place, accountOf('emil'), 'full');
  await owner.request('DELETE', membership);

  const { body } = await former.request('GET', '/api/me/data');

  await own.close();
  const { events } = (body as DataFile).data.administration as { events: DataEvent[] };
  expect(events.find(({ action }) => action === 'team.rights_removed')).toMatchObject({
    ...{ isOwnAction: false, isAffected: true },
    ...{ before: [{ type: 'board', right: 'full' }], after: null },
  });
  expect(JSON.stringify(events)).not.toContain(place);
});

it('VWC-04 AK2: with a board handed over should tell the new owner so, but not whose it was', async () => {
  const own = await startServer();
  const [owner, former] = await Promise.all([own.signIn('mira'), own.signIn('aylin')]);
  const theirs = await former.createBoard();
  await former.share(theirs, accountOf('emil'), 'view');
  const account = `/api/organization/accounts/${accountOf('aylin')}`;
  await owner.request('PUT', `${account}/block`);
  await owner.request('POST', `${account}/handover`, {
    body: { board: theirs, to: accountOf('emil') },
  });

  const { body } = await (await own.signIn('emil')).request('GET', '/api/me/data');

  await own.close();
  const { events } = (body as DataFile).data.administration as { events: DataEvent[] };
  expect(events).toMatchObject([
    { action: 'board.access_changed', after: 'view' },
    { action: 'board.owner_changed', isAffected: true, before: 'account', after: 'account' },
  ]);
  expect(JSON.stringify(events)).not.toContain(accountOf('aylin'));
});

describe('with boards and projects of somebody else', () => {
  let own: TestServer;
  let owner: Client;
  let reader: Client;
  let visitor: Client;

  beforeAll(async () => {
    own = await startServer();
    [owner, reader, visitor] = await Promise.all([
      own.signIn('mira'),
      own.signIn('aylin'),
      own.signIn('lotte'),
    ]);
  });

  /** Counts per minute, and every test asks for a file. */
  beforeEach(() => {
    own.advanceTime(61_000);
  });

  afterAll(async () => {
    await own.close();
  });

  async function fileOf(client: Client): Promise<DataFile & { words: string }> {
    const { body } = await client.request('GET', '/api/me/data');
    return { ...(body as DataFile), words: JSON.stringify(body) };
  }

  /** As the owner. Answers with the id of what has been made. */
  async function ask(method: string, target: string, body?: object): Promise<Id> {
    const answer = await owner.request(method, target, {
      headers: { 'idempotency-key': randomUUID(), 'if-match': '"1"' },
      ...(body !== undefined && { body }),
    });
    if (answer.status >= 300) throw new Error(`${target} failed with ${String(answer.status)}`);
    return (answer.body as { id?: Id } | undefined)?.id ?? '';
  }

  const createTeam = (): Promise<Id> =>
    ask('POST', '/api/teams', { name: 'Club', color: 'ocean', sign: 'leaf' });

  /** In a team of its own, with this right for the person. */
  async function projectFor(person: 'aylin' | 'lotte', name: string, right: string): Promise<Id> {
    const project = await ask('POST', `/api/teams/${await createTeam()}/projects`, { name });
    await ask('PUT', `/api/projects/${project}/access/${accountOf(person)}`, { right });
    return project;
  }

  async function submit(
    place: Id,
    person: 'aylin' | 'mira',
    ...changes: Operation[]
  ): Promise<void> {
    const { copy, leave } = await own.app.get(Documents).follow(place, () => undefined);
    await copy.submit(accountOf(person), [transaction(...changes)]);
    await copy.saveSnapshot();
    leave();
  }

  const write = (place: Id, note: Id, text: string) =>
    submit(place, 'aylin', newNote(note), newText(note, text));

  const notesOn = ({ data }: DataFile, place: Id) =>
    (data.writtenNotes as { board: Id }[]).filter(({ board: where }) => where === place);
  const projectsIn = ({ data }: DataFile, project: Id) =>
    (data.teams as { projects: { project: Id }[] }).projects.filter(
      (entry) => entry.project === project,
    );

  it('VWC-04 AK2, ZUG-10 AK2: with somebody shut out of a board should give its id and the right, but neither its name nor a later one', async () => {
    const closed = await owner.createBoard('Quarzgarten');
    await owner.share(closed, accountOf('aylin'), 'none');
    await ask('PATCH', `/api/boards/${closed}`, { name: 'Moosgarten' });

    const { data, words } = await fileOf(reader);

    expect(data.access).toContainEqual({ board: closed, right: 'none' });
    expect(words).not.toMatch(/Quarzgarten|Moosgarten/);
  });

  it('VWC-04 AK2, ZUG-10 AK2: with somebody shut out of a project should give its id and the right, but neither its name nor a later one', async () => {
    const project = await projectFor('aylin', 'Zwirbelkranz', 'none');
    await ask('PATCH', `/api/projects/${project}`, { name: 'Zwirbelbaum' });

    const file = await fileOf(reader);

    expect(projectsIn(file, project)).toEqual([{ project, right: 'none' }]);
    expect(file.words).not.toMatch(/Zwirbelkranz|Zwirbelbaum/);
  });

  it('VWC-04 AK2: with somebody who may read in a project should still name it', async () => {
    const project = await projectFor('aylin', 'Spring', 'view');

    const file = await fileOf(reader);

    expect(projectsIn(file, project)).toEqual([{ project, name: 'Spring', right: 'view' }]);
  });

  it('VWC-04 AK2, ZUG-06 AK2: with a guest of the organization should not name a project, even with an entry there', async () => {
    const project = await projectFor('lotte', 'Leihregal', 'edit');

    const file = await fileOf(visitor);

    expect(projectsIn(file, project)).toEqual([{ project, right: 'edit' }]);
    expect(file.words).not.toContain('Leihregal');
  });

  it('VWC-04 AK2: with access withdrawn should count the own notes, also after others have changed them, and say what is missing', async () => {
    const [left, note] = [await owner.createBoard('Leihwerk'), randomUUID()];
    await owner.share(left, accountOf('aylin'), 'edit');
    await write(left, note, 'Mondlampe');
    const before = await fileOf(reader);
    await ask('DELETE', `/api/boards/${left}/access/${accountOf('aylin')}`);
    const { objects } = await owner.get(`/api/boards/${left}/document`, boardDocumentSchema);
    const written = textOf(objects.find(({ id }) => id === note));
    await submit(left, 'mira', newText(note, 'Sonnenlampe', written));

    const after = await fileOf(reader);

    expect(notesOn(before, left)).toMatchObject([{ text: 'Mondlampe' }]);
    expect(notesOn(after, left)).toEqual([{ board: left, notes: 1 }]);
    expect(after.withoutAccess).toEqual({
      missing: [
        ...['boardNames', 'projectNames', 'noteTexts'],
        ...['accessRequestAnswers', 'accessRequestNotifications'],
      ],
      askAt: 'administration',
    });
    expect(after.words).not.toMatch(/Mondlampe|Sonnenlampe|Leihwerk/);
  });

  /** Sends the request and waits until whoever decides has been told, which happens afterwards. */
  async function askForAccess(place: Id): Promise<Id> {
    await reader.request('POST', '/api/access-requests', { body: { board: place } });
    await vi.waitUntil(async () => {
      const told = await own.database
        .selectFrom('notification')
        .select('id')
        .where('board_id', '=', place)
        .where('kind', '=', 'access_requested')
        .execute();
      return told.length > 0;
    });
    const { body } = await owner.request('GET', `/api/boards/${place}/access-requests`);
    return (body as { requests: { id: Id }[] }).requests[0]?.id ?? '';
  }

  it('ZUG-13 AK1, VWC-04 AK2: with access declined should say the same as about a board that does not exist', async () => {
    const [closed, nowhere] = [await owner.createBoard(), randomUUID()];
    const request = await askForAccess(closed);
    await ask('POST', `/api/access-requests/${request}/answer`, { right: null });
    await reader.request('POST', '/api/access-requests', { body: { board: nowhere } });

    const { data, words } = await fileOf(reader);

    const asked = data.accessRequests as { askedAt: string }[];
    expect(asked.map(({ askedAt: _at, ...entry }) => entry)).toEqual([
      { askedFor: closed },
      { askedFor: nowhere },
    ]);
    // Nothing else in the file may know one of them either.
    expect([closed, nowhere].map((id) => words.split(id).length - 1)).toEqual([1, 1]);
  });

  it('VWC-04 AK2: with somebody who has left the team should only count the notes on its boards', async () => {
    const team = await createTeam();
    const member = `/api/teams/${team}/members/${accountOf('aylin')}`;
    await ask('PUT', member, { role: 'member' });
    const place = { type: 'team', team, project: null };
    const left = await ask('POST', '/api/boards', { name: 'Seilbahn', language: 'en', place });
    await write(left, randomUUID(), 'Gondelfarbe');
    const before = await fileOf(reader);
    await ask('DELETE', member);

    const after = await fileOf(reader);

    expect(notesOn(before, left)).toMatchObject([{ text: 'Gondelfarbe' }]);
    expect(notesOn(after, left)).toEqual([{ board: left, notes: 1 }]);
    expect(after.words).not.toMatch(/Gondelfarbe|Seilbahn/);
  });

  it('VWC-04 AK2: with nothing but a link to the board should still give the texts', async () => {
    const linked = await owner.createBoard();
    const { token } = await createLink(owner, linked);
    await acceptLink(reader, token);
    await write(linked, randomUUID(), 'Seen through a link');

    const file = await fileOf(reader);

    expect(notesOn(file, linked)).toMatchObject([{ text: 'Seen through a link' }]);
  });

  it('VWC-04 AK2: with an own board in the trash should still give its name and the texts', async () => {
    const thrown = await reader.createBoard('Thrown away');
    await write(thrown, randomUUID(), 'Still mine');
    await reader.request('POST', `/api/boards/${thrown}/trash`);

    const file = await fileOf(reader);

    expect(file.data.boardNames).toContainEqual({ board: thrown, name: 'Thrown away' });
    expect(notesOn(file, thrown)).toMatchObject([{ text: 'Still mine' }]);
  });
});

it('VWC-04 AK2: with a hidden note should give it to nobody but its writer', async () => {
  const connection = await LiveConnection.join(aylin, board);
  const { id: round } = await startRound(aylin, board);
  await save(connection, hiddenNote(round, { content: richText('Still hidden') }));

  const [own, other] = await Promise.all([
    aylin.request('GET', '/api/me/data'),
    mira.request('GET', '/api/me/data'),
  ]);

  connection.socket.terminate();
  expect((own.body as DataFile).data).toMatchObject({
    hiddenNotes: { notes: [{ round, text: 'Still hidden' }], finished: [] },
  });
  expect(JSON.stringify(other.body)).not.toContain('Still hidden');
});

it('VWC-04 AK4: with a file for the administration should leave private data out and say so', async () => {
  const { status, body } = await mira.request('GET', path);

  const { data, withheld } = body as DataFile;
  expect(status).toBe(200);
  expect(data).toMatchObject({ account: { name: 'Aylin Torun' } });
  // Not even that there is a personal board.
  expect(JSON.stringify(body)).not.toContain(board);
  expect(JSON.stringify(body)).not.toMatch(/Secret plans|My own thought|My own comment/);
  expect(JSON.stringify(body)).not.toMatch(/colorScheme|motion|singleKeyShortcuts/);
  expect(withheld).toEqual({
    sections: [
      'preferences',
      'sessions',
      'ownBoards',
      'createdBoards',
      'usedLinks',
      'facilitatedBoards',
      'hiddenContents',
      'boardEvents',
      'versions',
      'templates',
      'boardNames',
      'visits',
      'favorites',
      'accessRequests',
      'presenterNotes',
      'openVotes',
      'hiddenNotes',
      'reactions',
      'writtenNotes',
      'objectInfo',
      'assignments',
      'comments',
      'notifications',
    ],
    availableAt: '/api/me/data',
  });
  expect(Object.keys(data).filter((name) => withheld?.sections.includes(name))).toEqual([]);
});

describe('with work the administration could draw conclusions from', () => {
  let own: DataFile;
  let forAdministration: DataFile;

  /** Aylin has used a link. She has renamed an own board, moderates it, hides a note and keeps a version. */
  beforeAll(async () => {
    const separate = await startServer();
    const [administrator, member] = await Promise.all([
      separate.signIn('mira'),
      separate.signIn('aylin'),
    ]);
    const { token } = await createLink(administrator, await administrator.createBoard(), 'view');
    await acceptLink(member, token);
    const personal = await member.createBoard();
    const note = randomUUID();
    const live = await LiveConnection.join(member, personal);
    live.send({ type: 'transactions', transactions: [transaction(newNote(note))] });
    await live.next('results');
    live.socket.close();
    for (const [method, target, body] of [
      ['PATCH', '', { name: 'Renamed' }],
      ['POST', '/versions', { name: 'First' }],
      ['PUT', '/workshop/moderator', { person: accountOf('aylin') }],
      ['POST', `/objects/${note}/hide`, undefined],
    ] as const) {
      const { status } = await member.request(method, `/api/boards/${personal}${target}`, {
        headers: { 'if-match': '"1"' },
        ...(body !== undefined && { body }),
      });
      if (status >= 300) throw new Error(`${method} ${target} failed with ${String(status)}`);
    }
    own = (await member.request('GET', '/api/me/data')).body as DataFile;
    forAdministration = (await administrator.request('GET', path)).body as DataFile;
    await separate.close();
  });

  it.each([
    ...['sessions', 'ownBoards', 'createdBoards', 'usedLinks'],
    ...['facilitatedBoards', 'hiddenContents', 'boardEvents', 'versions'],
  ])(
    'VWC-04 AK2: with %s should give them to the person, and only name the section to the administration',
    (section) => {
      expect(own.data[section]).not.toEqual([]);
      expect(own.data[section]).toBeDefined();
      expect(forAdministration.data).not.toHaveProperty(section);
      expect(forAdministration.withheld?.sections).toContain(section);
    },
  );
});

it('VWC-01 AK1: with a file for the administration should record who has asked for it', async () => {
  await mira.request('GET', path);

  const event = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_id'])
    .where('action', '=', 'account.data_exported')
    .executeTakeFirst();
  expect(event).toEqual({ actor_id: accountOf('mira'), target_id: accountOf('aylin') });
});

it('with an ordinary member should refuse the file about somebody else', async () => {
  const { status } = await aylin.request('GET', path);

  expect(status).toBe(403);
});

it('with too many files in a minute should make the person wait', async () => {
  const emil = await server.signIn('emil');
  for (let count = 0; count < 5; count += 1) await emil.request('GET', '/api/me/data');

  const { status } = await emil.request('GET', '/api/me/data');

  expect(status).toBe(429);
});

/** Guests have no account, and the rest says nothing the account does not say already. */
const leftOut = ['former_person.id', 'guest.id', 'session.guest_id', 'session.token_hash'];

it('VWC-04 AK2: with every column about a person should know in which section it appears', () => {
  const aboutPeople = Object.entries(personColumns)
    .filter(([, fate]) => fate !== 'no_person')
    .map(([column]) => column);

  const covered = [...personalDataSections.flatMap(({ columns }) => columns), ...leftOut];

  // A missing name is a new column. Add it to a section of the file or give a reason above.
  expect(covered.toSorted()).toEqual(aboutPeople.toSorted());
});
