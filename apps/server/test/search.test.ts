import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import { PresentPeople } from '../src/bus/present-people.ts';
import { Boards } from '../src/workspace/boards.ts';
import { idIn } from './support/client.ts';
import { accountOf } from './support/server.ts';
import { saying, somewhere, startThread } from './support/talk.ts';
import {
  server,
  mira,
  aylin,
  emil,
  lotte,
  search,
  found,
  change,
  writeNote,
  gardenClub,
  deletionOf,
  prepare,
  reset,
} from './support/search.ts';

beforeEach(prepare);

afterEach(reset);

it('SVE-02 AK1: with text on several boards should find it, grouped by board', async () => {
  const [spring, autumn] = [await aylin.createBoard('Spring'), await aylin.createBoard('Autumn')];
  const note = await writeNote(spring, 'Rent a tent');
  await writeNote(autumn, 'Tents are wet');
  await writeNote(autumn, 'Nothing to see');

  const { boards } = await search(aylin, 'tent');

  expect(boards.map(({ board }) => board.name).toSorted()).toEqual(['Autumn', 'Spring']);
  expect(boards.find(({ board }) => board.id === spring)?.hits).toEqual([
    { type: 'object', target: note, text: 'Rent a tent' },
  ]);
});

it('SVE-02 AK1: with boards found should not look for people on them', async () => {
  await aylin.createBoard('Spring');
  const looking = vi.spyOn(server.app.get(PresentPeople), 'on');
  onTestFinished(() => {
    looking.mockRestore();
  });

  const { boards } = await search(aylin, 'spring');

  expect(boards).toMatchObject([{ board: { name: 'Spring', present: [] } }]);
  expect(looking).toHaveBeenCalledExactlyOnceWith([]);
});

it.each([
  ['STRASSE', 'Hauptstraße 5'],
  ['uberblick', 'Überblick'],
  ['100%', 'Zu 100% fertig'],
  ['a_b', 'Ordner a_b'],
])('SPR-05 AK3: with %s should find "%s"', async (text, content) => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, content);
  await writeNote(board, 'Zu 100 Leuten, Ordner aXb');

  expect(await found(aylin, text)).toEqual({ Plans: [content] });
});

it('SVE-02 AK1: with the name of a board, a team and a project should find all of them', async () => {
  const team = await gardenClub();
  await aylin.createBoard('Our garden');

  const { boards, teams, projects } = await search(aylin, 'garden');

  expect(boards.map(({ hits }) => hits)).toEqual([
    [{ type: 'name', target: null, text: 'Our garden' }],
  ]);
  expect(teams.map(({ name }) => name)).toEqual(['Garden club']);
  expect(projects).toMatchObject([{ name: 'Garden 2027', team: { id: team } }]);
});

it('with a board renamed should find only the new name', async () => {
  const board = await aylin.createBoard('Old name');
  await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { name: 'New title' },
  });

  expect([await found(aylin, 'old name'), await found(aylin, 'new title')]).toEqual([
    {},
    { 'New title': ['New title'] },
  ]);
});

it('SVE-02: with more texts than are shown should say so, but not because of hidden ones', async () => {
  const [many, few] = [await aylin.createBoard('Many'), await aylin.createBoard('Few')];
  for (let count = 0; count < 6; count += 1) await writeNote(many, 'Surprise');
  const notes = [];
  for (let count = 0; count < 6; count += 1) notes.push(await writeNote(few, 'Surprise'));
  await change(few, ...notes.slice(0, 1).map(deletionOf));

  const { boards } = await search(aylin, 'surprise');

  const shown = boards.map(({ board, hits, hasMoreHits }) => [
    board.name,
    hits.length,
    hasMoreHits,
  ]);
  expect(shown.toSorted((a, b) => (String(a) < String(b) ? -1 : 1))).toEqual([
    ['Few', 5, false],
    ['Many', 5, true],
  ]);
});

it('with less than three characters should only look at names', async () => {
  const board = await aylin.createBoard('Xy');
  await writeNote(board, 'xy in a note');

  expect(await found(aylin, 'xy')).toEqual({ Xy: ['Xy'] });
});

it('with a long text should only show the part around the match', async () => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, `${'before '.repeat(60)}needle${' behind'.repeat(60)}`);

  const [text = ''] = (await found(aylin, 'needle'))['Plans'] ?? [];

  expect(text).toMatch(/^….*needle.*…$/);
  expect(text.length).toBeLessThan(150);
});

// What nobody may find

it('SVE-02 AK1: with a board of somebody else should find nothing on it', async () => {
  const board = await aylin.createBoard('Secret plans');
  await writeNote(board, 'Surprise party');

  expect([await found(emil, 'surprise'), await found(emil, 'secret plans')]).toEqual([{}, {}]);
});

it('SVE-02 AK1: with teams and projects of others should find neither, not even for the administration', async () => {
  await gardenClub();

  const results = await Promise.all([aylin, emil, mira].map((client) => search(client, 'garden')));

  expect(results.map(({ teams, projects }) => [teams.length, projects.length])).toEqual([
    [1, 1],
    [0, 0],
    [0, 0],
  ]);
});

it('SVE-02 AK1: with a guest of the organization should find the own team, but not its projects', async () => {
  const team = await gardenClub();
  await aylin.request('PUT', `/api/teams/${team}/members/${accountOf('lotte')}`, {
    body: { role: 'guest' },
  });

  const { teams, projects } = await search(lotte, 'garden');

  expect(teams.map(({ name }) => name)).toEqual(['Garden club']);
  expect(projects).toEqual([]);
});

it('SVE-02 AK1: with the right withdrawn should find nothing any more', async () => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, 'Surprise party');
  await aylin.share(board, accountOf('emil'), 'view');
  const before = await found(emil, 'surprise');

  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);

  expect([before, await found(emil, 'surprise')]).toEqual([{ Plans: ['Surprise party'] }, {}]);
});

it('ZUG-10 AK5: with a board that needs a reason should find it only after the reason', async () => {
  const made = await aylin.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const created = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: {
      name: 'Plans',
      language: 'en',
      place: { type: 'team', team: idIn(made), project: null },
    },
  });
  const board = idIn(created);
  await writeNote(board, 'Surprise party');
  const before = await found(mira, 'surprise');

  await mira.request('POST', `/api/boards/${board}/reason`, { body: { reason: 'security' } });

  expect([before, await found(mira, 'surprise')]).toEqual([{}, { Plans: ['Surprise party'] }]);
});

it('with a board in the trash should not find it until it comes back', async () => {
  const board = await aylin.createBoard('Plans');
  await writeNote(board, 'Surprise party');
  await aylin.request('POST', `/api/boards/${board}/trash`);
  const during = await found(aylin, 'surprise');

  await aylin.request('DELETE', `/api/boards/${board}/trash`);

  expect([during, await found(aylin, 'surprise')]).toEqual([{}, { Plans: ['Surprise party'] }]);
});

it('ZUG-06 AK2: with a guest of the organization in a team should find the team but no projects', async () => {
  const team = await gardenClub();
  await aylin.request('PUT', `/api/teams/${team}/members/${accountOf('lotte')}`, {
    body: { role: 'guest' },
  });

  const { teams, projects } = await search(lotte, 'garden');

  expect(teams.map(({ name }) => name)).toEqual(['Garden club']);
  expect(projects).toEqual([]);
});

it('with nobody signed in should refuse the search', async () => {
  const { status } = await fetch(`${server.url}/api/search?text=plans`);

  expect(status).toBe(401);
});

// Limits and older boards

it('with more boards than fit on a page should bring teams only with the first one', async () => {
  await aylin.request('POST', '/api/teams', {
    body: { name: 'Plan team', color: 'ocean', sign: 'leaf' },
  });
  for (let count = 0; count < 101; count += 1) await aylin.createBoard(`Plan ${String(count)}`);
  const first = await search(aylin, 'plan');

  const second = await search(aylin, 'plan', first.next ?? '');

  expect([first.boards.length, second.boards.length, second.next]).toEqual([100, 1, null]);
  expect([first.teams.length, second.teams.length]).toEqual([1, 0]);
});

it('B8: with 30 searches in a minute should refuse more', async () => {
  const statuses = [];
  for (let count = 0; count < 31; count += 1) {
    statuses.push((await emil.request('GET', '/api/search?text=plans')).status);
  }

  expect([statuses.at(29), statuses.at(30)]).toEqual([200, 429]);
});

it('SVE-02 AK2: with the right withdrawn during the search should find nothing written since', async () => {
  const board = await aylin.createBoard('Plan');
  await aylin.share(board, accountOf('emil'), 'view');
  const boards = server.app.get(Boards);
  const list = boards.list.bind(boards);
  vi.spyOn(boards, 'list').mockImplementationOnce(async (...given) => {
    const page = await list(...given);
    await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);
    await startThread(aylin, board, saying('Plan for later'), somewhere);
    return page;
  });

  const during = await search(emil, 'plan');

  expect(during.boards.flatMap(({ hits }) => hits)).toEqual([]);
  expect(await found(aylin, 'plan')).toEqual({ Plan: ['Plan', 'Plan for later'] });
});

it('SVE-02 AK2: with the account blocked during the search should find nothing written since', async () => {
  const board = await aylin.createBoard('Garden plan');
  await aylin.share(board, accountOf('emil'), 'view');
  const team = await gardenClub();
  await aylin.request('PUT', `/api/teams/${team}/members/${accountOf('emil')}`, {
    body: { role: 'member' },
  });
  const before = await search(emil, 'garden');
  const boards = server.app.get(Boards);
  const list = boards.list.bind(boards);
  const block = async () => {
    const path = `/api/organization/accounts/${accountOf('emil')}/block`;
    const { status } = await mira.request('PUT', path);
    await startThread(aylin, board, saying('Plan for the garden'), somewhere);
    return status;
  };
  const blocked = vi.fn(block);
  vi.spyOn(boards, 'list').mockImplementationOnce(async (...given) => {
    const page = await list(...given);
    await blocked();
    return page;
  });

  const during = await search(emil, 'garden');

  expect([before.teams.length, before.projects.length]).toEqual([1, 1]);
  await expect(blocked.mock.results[0]?.value).resolves.toBe(204);
  expect(during.boards.flatMap(({ hits }) => hits)).toEqual([]);
  expect([during.teams, during.projects]).toEqual([[], []]);
});

it('SVE-02 AK2: with the account blocked before the boards are read should find none of them', async () => {
  const board = await aylin.createBoard('Garden plan');
  await aylin.share(board, accountOf('emil'), 'view');
  const boards = server.app.get(Boards);
  const list = boards.list.bind(boards);
  const block = vi.fn(async () => {
    const path = `/api/organization/accounts/${accountOf('emil')}/block`;
    return (await mira.request('PUT', path)).status;
  });
  vi.spyOn(boards, 'list').mockImplementationOnce(async (...given) => {
    await block();
    return list(...given);
  });

  const during = await search(emil, 'garden');

  await expect(block.mock.results[0]?.value).resolves.toBe(204);
  expect(during.boards).toEqual([]);
});

it('SVE-02 AK2: with the right withdrawn while boards are read should leave the board out', async () => {
  const board = await aylin.createBoard('Garden plan');
  await aylin.share(board, accountOf('emil'), 'view');
  const access = server.app.get(BoardAccess);
  const rightsOn = access.rightsOn.bind(access);
  const withdraw = vi.fn(async () => {
    const path = `/api/boards/${board}/access/${accountOf('emil')}`;
    return (await aylin.request('DELETE', path)).status;
  });
  vi.spyOn(access, 'rightsOn').mockImplementationOnce(async (...given) => {
    await withdraw();
    return rightsOn(...given);
  });

  const during = await search(emil, 'garden');

  await expect(withdraw.mock.results[0]?.value).resolves.toBeLessThan(300);
  expect(during.boards).toEqual([]);
});
