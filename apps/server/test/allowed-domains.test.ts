import { randomUUID } from 'node:crypto';
import type { Id, Right } from '@zukumi/model';
import {
  accessListSchema,
  belongingsSchema,
  invitationSchema,
  meSchema,
  organizationSchema,
  teamMembersSchema,
} from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { idIn, type Answer, type Client } from './support/client.ts';
import { acceptLink, codeOf, createLink, joinedGuest } from './support/guests.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const emil = accountOf('emil');
const lotte = accountOf('lotte');
let server: TestServer;
let mira: Client;
let aylin: Client;
let board: Id;

beforeEach(async () => {
  server = await startServer();
  [mira, aylin] = await Promise.all([server.signIn('mira'), server.signIn('aylin')]);
  board = await aylin.createBoard();
  await server.database
    .updateTable('account')
    .set({ email: 'somebody@elsewhere.example' })
    .where('id', 'in', [emil, lotte])
    .execute();
});

afterEach(async () => {
  await server.close();
});

async function allowOnly(...allowedDomains: string[]): Promise<void> {
  const { version } = await mira.get('/api/organization', organizationSchema);
  const { status } = await mira.request('PATCH', '/api/organization', {
    headers: { 'if-match': `"${String(version)}"` },
    body: { allowedDomains },
  });
  if (status !== 200) throw new Error(`Changing the settings failed with ${String(status)}`);
}

const putMember = (team: Id, role: string): Promise<Answer> =>
  aylin.request('PUT', `/api/teams/${team}/members/${emil}`, { body: { role } });

async function createProject(team: Id): Promise<string> {
  const { body } = await aylin.request('POST', `/api/teams/${team}/projects`, {
    body: { name: 'Spring sale' },
  });
  return `/api/projects/${idIn({ body })}/access/${emil}`;
}

async function createTeam(): Promise<Id> {
  const { body } = await aylin.request('POST', '/api/teams', {
    body: { name: 'Repair corner', color: 'berry', sign: 'leaf' },
  });
  return idIn({ body });
}

const invite = (whom: object): Promise<Answer> =>
  aylin.request('POST', `/api/boards/${board}/invitations`, { body: { ...whom, right: 'view' } });

const give = (right: Right): Promise<Answer> =>
  aylin.request('PUT', `/api/boards/${board}/access/${emil}`, { body: { right } });

async function rightOfEmil(): Promise<Right | undefined> {
  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  return entries.find(({ person }) => person.id === emil)?.right;
}

it.each<[string, () => Promise<Answer>]>([
  ['invited by account', () => invite({ person: emil })],
  ['invited by address', () => invite({ email: 'Somebody@Elsewhere.example' })],
  ['invited by an address without an account', () => invite({ email: 'no@elsewhere.example' })],
  ['given access in the list', () => give('edit')],
  [
    'added to a team',
    async () =>
      aylin.request('PUT', `/api/teams/${await createTeam()}/members/${emil}`, {
        body: { role: 'member' },
      }),
  ],
  [
    'given access to a project',
    async () => {
      const team = await createTeam();
      const { body } = await aylin.request('POST', `/api/teams/${team}/projects`, {
        body: { name: 'Spring sale' },
      });
      const id = idIn({ body });
      return aylin.request('PUT', `/api/projects/${id}/access/${emil}`, {
        body: { right: 'view' },
      });
    },
  ],
  [
    'made a member instead of a guest',
    () =>
      mira.request('PATCH', `/api/organization/accounts/${lotte}`, { body: { role: 'member' } }),
  ],
  [
    'joining through a link',
    async () => {
      const { token } = await createLink(aylin, board);
      return (await server.signIn('emil')).request('POST', '/api/invitations/accept', {
        body: { token },
      });
    },
  ],
])('VWC-02 AK1: with a domain that is not allowed should refuse somebody %s', async (_way, act) => {
  await allowOnly('example.org');

  const answer = await act();

  expect([answer.status, codeOf(answer)]).toEqual([403, 'domain_not_allowed']);
  expect(await rightOfEmil()).toBeUndefined();
});

it('VWC-02 AK1: with a request for access from a domain that is not allowed should refuse to allow it', async () => {
  await (await server.signIn('emil')).request('POST', '/api/access-requests', { body: { board } });
  await allowOnly('example.org');
  const { id } = await server.database
    .selectFrom('access_request')
    .select('id')
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();

  const answer = await aylin.request('POST', `/api/access-requests/${id}/answer`, {
    body: { right: 'view' },
  });

  expect(codeOf(answer)).toBe('domain_not_allowed');
  expect(await rightOfEmil()).toBeUndefined();
});

it.each([
  ['the domain in the list', ['example.org', 'elsewhere.example'], 200],
  ['an empty list', [], 200],
  ['only a part of the domain in the list', ['example.org', 'where.example'], 403],
])(
  'VWC-02 AK1: with %s should answer an invitation accordingly',
  async (_case, domains, status) => {
    await allowOnly(...domains);

    const answer = await invite({ person: emil });

    expect(answer.status).toBe(status);
  },
);

it('VWC-02 AK1: with an account without an address should count it to no allowed domain', async () => {
  await server.database
    .updateTable('account')
    .set({ email: null })
    .where('id', '=', emil)
    .execute();
  await allowOnly('example.org');

  const answer = await invite({ person: emil });

  expect(codeOf(answer)).toBe('domain_not_allowed');
});

it('VWC-02 AK1: with access from before should keep it and let others change it', async () => {
  await give('edit');
  await allowOnly('example.org');

  const { status } = await give('view');

  expect([status, await rightOfEmil()]).toEqual([204, 'view']);
});

it('VWC-02 AK1: with a ban should allow it for every domain, but not to lift it', async () => {
  await allowOnly('example.org');

  const banned = await give('none');
  const lifted = await give('view');

  expect([banned.status, lifted.status, await rightOfEmil()]).toEqual([204, 403, 'none']);
});

it('VWC-02 AK1: with a link should still let guests without an account join', async () => {
  await allowOnly('example.org');
  const { token } = await createLink(aylin, board);

  const guest = await joinedGuest(server.url, token);

  expect((await guest.request('GET', `/api/boards/${board}`)).status).toBe(200);
});

it('VWC-02 AK1: with access anyway should let somebody of another domain open a link', async () => {
  await give('view');
  await allowOnly('example.org');
  const { token } = await createLink(aylin, board);
  const client = await server.signIn('emil');

  await expect(acceptLink(client, token)).resolves.toBeUndefined();
});

it('VWC-02 AK1: with access through a link only should not let somebody of another domain open a second one', async () => {
  const client = await server.signIn('emil');
  const [first, second] = [
    await createLink(aylin, board, 'view'),
    await createLink(aylin, board, 'edit'),
  ];
  await acceptLink(client, first.token);
  await allowOnly('example.org');

  const answer = await client.request('POST', '/api/invitations/accept', {
    body: { token: second.token },
  });

  expect([answer.status, codeOf(answer)]).toEqual([403, 'domain_not_allowed']);
  const { body } = await client.request('GET', `/api/boards/${board}`);
  expect(body).toMatchObject({ right: 'view' });
  // Whoever uses the first one again keeps what they have.
  await expect(acceptLink(client, first.token)).resolves.toBeUndefined();
});

it('VWC-02 AK1: with a guest of a team should not make them a member, but let them stay a guest', async () => {
  const team = await createTeam();
  await putMember(team, 'guest');
  await allowOnly('example.org');

  const answer = await putMember(team, 'member');

  expect(codeOf(answer)).toBe('domain_not_allowed');
  const members = await aylin.get(`/api/teams/${team}/members`, teamMembersSchema);
  expect(members.members.find(({ person }) => person.id === emil)?.role).toBe('guest');
});

it.each([
  [
    'a guest of the team',
    'guest',
    [],
    { status: 403, body: { code: 'domain_not_allowed' } },
    'guest',
  ],
  ['a member from before', 'member', [emil], { status: 204 }, 'owner'],
])(
  'VWC-02 AK1, VWC-03 AK2: with %s should offer and hand over a team without an owner accordingly',
  async (...[, role, offered, expected, after]) => {
    const team = await createTeam();
    await putMember(team, role);
    await allowOnly('example.org');
    const account = `/api/organization/accounts/${accountOf('aylin')}`;
    await mira.request('PUT', `${account}/block`);
    const { teams } = await mira.get(`${account}/belongings`, belongingsSchema);

    const answer = await mira.request('POST', `${account}/handover`, { body: { team, to: emil } });

    const member = await server.database
      .selectFrom('team_member')
      .select('role')
      .where('team_id', '=', team)
      .where('account_id', '=', emil)
      .executeTakeFirstOrThrow();
    expect(teams.map(({ people }) => people.map(({ id }) => id))).toEqual([offered]);
    expect(answer).toMatchObject(expected);
    expect(member.role).toBe(after);
  },
);

it('VWC-02 AK1: with a member from before should let others change the role', async () => {
  const team = await createTeam();
  await putMember(team, 'member');
  await allowOnly('example.org');

  const { status } = await putMember(team, 'admin');

  expect(status).toBe(204);
});

it.each([
  ['a guest', 'guest', 403],
  ['a member', 'member', 204],
])(
  'VWC-02 AK1: with %s of the team should answer an entry at a project accordingly',
  async (_case, role, status) => {
    const team = await createTeam();
    await putMember(team, role);
    const entry = await createProject(team);
    await allowOnly('example.org');

    const answer = await aylin.request('PUT', entry, { body: { right: 'view' } });

    expect(answer.status).toBe(status);
  },
);

it('VWC-02 AK1: with a ban at a project should neither lift nor remove it for a member', async () => {
  const team = await createTeam();
  await putMember(team, 'member');
  const entry = await createProject(team);
  await aylin.request('PUT', entry, { body: { right: 'none' } });
  await allowOnly('example.org');

  const lifted = await aylin.request('PUT', entry, { body: { right: 'view' } });
  const removed = await aylin.request('DELETE', entry);

  expect([codeOf(lifted), codeOf(removed)]).toEqual(['domain_not_allowed', 'domain_not_allowed']);
});

it('VWC-02 AK1: with a ban at a board should not remove it, because an older link would count again', async () => {
  const { token } = await createLink(aylin, board);
  await acceptLink(await server.signIn('emil'), token);
  await give('none');
  await allowOnly('example.org');

  const answer = await aylin.request('DELETE', `/api/boards/${board}/access/${emil}`);

  expect(codeOf(answer)).toBe('domain_not_allowed');
  const client = await server.signIn('emil');
  expect((await client.request('GET', `/api/boards/${board}`)).status).toBe(404);
});

it('VWC-02 AK1: with a guest of a team should keep its boards closed after the refusal', async () => {
  const team = await createTeam();
  await putMember(team, 'guest');
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  const id = idIn({ body });
  await allowOnly('example.org');

  await putMember(team, 'member');

  const client = await server.signIn('emil');
  expect((await client.request('GET', `/api/boards/${id}`)).status).toBe(404);
});

it('ZUG-12 AK3, VWC-02 AK1: with access removed should not give it back, not even to undo it', async () => {
  await give('edit');
  await allowOnly('example.org');
  await aylin.request('DELETE', `/api/boards/${board}/access/${emil}`);

  const answer = await give('edit');

  expect(codeOf(answer)).toBe('domain_not_allowed');
  expect(await rightOfEmil()).toBeUndefined();
});

it('ZUG-12 AK3: with a list of domains should tell who could not return after losing access', async () => {
  await give('view');
  await aylin.share(board, accountOf('jonas'), 'view');
  await allowOnly('example.org');

  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);

  const answers = new Map(entries.map(({ person, canReturn }) => [person.id, canReturn]));
  expect([answers.get(emil), answers.get(accountOf('jonas'))]).toEqual([false, true]);
});

it('ZUG-12 AK3: with access through the team as well should tell that it stays without the entry', async () => {
  const team = await createTeam();
  await putMember(team, 'member');
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  board = idIn({ body });
  await give('view');
  await allowOnly('example.org');
  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  const listed = entries.find(({ person }) => person.id === emil);

  await aylin.request('DELETE', `/api/boards/${board}/access/${emil}`);
  const again = await give('comment');

  expect(listed).toMatchObject({ canReturn: false, staysWithoutEntry: true });
  expect(again.status).toBe(204);
});

it('ZUG-12 AK3, ZUG-10 AK5: with an entry and a reason given should not count the visit as access that stays', async () => {
  const team = await createTeam();
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  board = idIn({ body });
  await give('view');
  await server.database
    .updateTable('account')
    .set({ role: 'admin' })
    .where('id', '=', emil)
    .execute();
  await server.database
    .insertInto('admin_visit')
    .values({
      board_id: board,
      account_id: emil,
      reason: 'security',
      until: new Date(Date.now() + 3_600_000),
    })
    .execute();

  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);

  expect(entries.find(({ person }) => person.id === emil)?.staysWithoutEntry).toBe(false);
});

it.each([
  ['a list without the domain of two accounts', ['example.org'], 2],
  ['a list with every domain', ['example.org', 'elsewhere.example'], 0],
  ['an empty list', [], 0],
])(
  'VWC-02 AK1: with %s should count before saving whom it leaves outside',
  async (_case, allowedDomains, accounts) => {
    const { status, body } = await mira.request('POST', '/api/organization/domains-check', {
      body: { allowedDomains },
    });

    expect([status, body]).toEqual([200, { accounts }]);
  },
);

it('VWC-02 AK1: with a blocked account should not count it', async () => {
  await mira.request('PUT', `/api/organization/accounts/${emil}/block`);

  const { body } = await mira.request('POST', '/api/organization/domains-check', {
    body: { allowedDomains: ['example.org'] },
  });

  expect(body).toEqual({ accounts: 1 });
});

// Name and language

it('VWC-02 AK1, SPR-02 AK1: with name and language changed should tell everybody with an account', async () => {
  const { version } = await mira.get('/api/organization', organizationSchema);

  await mira.request('PATCH', '/api/organization', {
    headers: { 'if-match': `"${String(version)}"` },
    body: { name: 'Tool library', defaultLanguage: 'de' },
  });

  const { organization } = await (await server.signIn('lotte')).get('/api/me', meSchema);
  expect(organization).toEqual({ name: 'Tool library', defaultLanguage: 'de' });
});

it('SPR-02 AK1: with a link should tell the language, and guests nothing else of the organisation', async () => {
  const { token } = await createLink(aylin, board);

  const { body } = await mira.request('POST', '/api/invitations', { body: { token } });
  const guest = await joinedGuest(server.url, token);

  expect(invitationSchema.parse(body)).toMatchObject({ state: 'open', defaultLanguage: 'en' });
  expect((await guest.get('/api/me', meSchema)).organization).toBeNull();
});

it('ZUG-05: with an address of an allowed domain without an account should say that nobody has it', async () => {
  await allowOnly('example.org');

  const answer = await invite({ email: `${randomUUID()}@example.org` });

  expect([answer.status, codeOf(answer)]).toEqual([400, 'unknown_person']);
});
