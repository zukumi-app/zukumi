import type { AccessList, PersonRef } from '@zukumi/model/service';
import { afterEach, expect, it, vi } from 'vitest';
import { answerRequests } from '../workshop/test-support';
import {
  answerRequest,
  askForAccess,
  changeMemberDefault,
  changeEntry,
  giveReason,
  inviteToBoard,
  loadAccess,
  loadAccessRequests,
} from './routes';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const person = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const team = 'c1e7a2d4-5b38-4f69-8a0c-2d9e6b7f1a35';
const request = '5a1d9c7e-2b64-4f0a-8c3d-7e6f5a4b3c21';
const path = `/api/boards/${board}`;
const jonas: PersonRef = { id: person, name: 'Jonas', color: 'ocean', label: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

it('ZUG-09 AK2: with the access of a board to show should give everybody with the reason for the right', async () => {
  const entry: AccessList['entries'][number] = {
    person: jonas,
    right: 'edit',
    source: 'board_entry',
    entry: 'edit',
    canReturn: false,
    staysWithoutEntry: true,
    linkRight: null,
  };
  const list: AccessList = { memberDefault: null, memberCount: 0, entries: [entry] };
  const asked = answerRequests(list);

  const loaded = await loadAccess(board);

  expect(loaded).toEqual(list);
  expect(asked()).toMatchObject([{ method: 'GET', path: `${path}/access` }]);
});

it.each([
  [
    'another default for the team',
    () => changeMemberDefault(board, 'view', { team, before: 'edit' }),
    ...(['PATCH', `${path}/access?team=${team}&before=edit`, { memberDefault: 'view' }] as const),
  ],
  [
    'a right given to somebody',
    () => changeEntry(board, person, 'comment', { before: 'no_entry' }),
    ...(['PUT', `${path}/access/${person}?before=no_entry`, { right: 'comment' }] as const),
  ],
  [
    'the entry of somebody removed',
    () => changeEntry(board, person, null, { before: 'view' }),
    ...(['DELETE', `${path}/access/${person}?before=view`, null] as const),
  ],
  [
    'a reason given by the administration',
    () => giveReason(board, 'security'),
    ...(['POST', `${path}/reason`, { reason: 'security' }] as const),
  ],
  [
    'access wanted',
    () => askForAccess(board),
    ...(['POST', '/api/access-requests', { board }] as const),
  ],
  [
    'a request allowed',
    () => answerRequest(request, 'view'),
    ...(['POST', `/api/access-requests/${request}/answer`, { right: 'view' }] as const),
  ],
  [
    'a request declined',
    () => answerRequest(request, null),
    ...(['POST', `/api/access-requests/${request}/answer`, { right: null }] as const),
  ],
] as const)(
  'ZUG-10, ZUG-13: with %s should send exactly that',
  async (...[, act, method, wanted, body]) => {
    const asked = answerRequests(null);

    await act();

    expect(asked()).toMatchObject([{ method, path: wanted, body }]);
  },
);

it('ZUG-13 AK2: with people waiting for access should give who and since when', async () => {
  const waiting = { id: request, person: jonas, at: '2026-12-25T09:00:00.000Z' };
  const asked = answerRequests({ requests: [waiting] });

  const requests = await loadAccessRequests(board);

  expect(requests).toEqual([waiting]);
  expect(asked()).toMatchObject([{ method: 'GET', path: `${path}/access-requests` }]);
});

it('ZUG-05 AK3: with somebody invited who may do more already should give the right they have', async () => {
  const asked = answerRequests({ person: jonas, right: 'full' });

  const invited = await inviteToBoard(board, { person, right: 'view' });

  expect(invited).toEqual({ person: jonas, right: 'full' });
  expect(asked()).toMatchObject([
    { method: 'POST', path: `${path}/invitations`, body: { person, right: 'view' } },
  ]);
});

it('with a right this version does not know should refuse the answer', async () => {
  answerRequests({ person: jonas, right: 'rule' });

  await expect(inviteToBoard(board, { person, right: 'view' })).rejects.toMatchObject({
    code: 'unexpected',
  });
});

it.each([
  ['forbidden', 403],
  ['rate_limited', 429],
  ['unknown_person', 400],
] as const)(
  'ZUG-05: with an invitation refused as "%s" should pass that on',
  async (code, status) => {
    const problem = { type: 'about:blank', status, code, requestId: request };
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json(problem, { status })));

    await expect(
      inviteToBoard(board, { email: 'a@example.org', right: 'view' }),
    ).rejects.toMatchObject({ code });
  },
);

it.each([
  ['a right given', () => changeEntry(board, person, 'view', { before: 'edit' })],
  ['a right taken away', () => changeEntry(board, person, null, { before: 'edit' })],
  ['another default for the team', () => changeMemberDefault(board, 'none', { team })],
  ['a request answered', () => answerRequest(request, null)],
])('ZUG-12 AK3: with %s just before the page closes should still arrive', async (_what, act) => {
  const fetched = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetched);

  await act();

  expect(fetched.mock.lastCall?.[1]).toMatchObject({ keepalive: true });
});
