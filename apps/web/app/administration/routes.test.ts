import type { Organization } from '@zukumi/model/service';
import { afterEach, expect, it, vi } from 'vitest';
import { answerRequests } from '../workshop/test-support';
import {
  blockAccount,
  cancelDeletion,
  changeOrganization,
  changeRole,
  countAccountsOutside,
  handOver,
  loadAccounts,
  loadAudit,
  loadBelongings,
  loadOrganization,
  loadOrganizationUsage,
  loadPersonalData,
  orderDeletion,
  revokeLinks,
  unblockAccount,
} from './routes';

const account = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const other = '5a1d9c7e-2b64-4f0a-8c3d-7e6f5a4b3c21';
const base = '/api/organization';
const path = `${base}/accounts/${account}`;
const organization: Organization = {
  name: 'Werkhof',
  defaultLanguage: 'en',
  allowedDomains: ['example.org'],
  allowsGuests: true,
  longestLinkDays: 90,
  highestLinkRight: 'edit',
  allowsHidingPointer: true,
  plugins: { markdown: false, code: false },
  retention: { trashDays: 30, deletedObjectDays: 30, automaticVersionDays: 30 },
  quotas: { boardObjects: 20_000, boardMegabytes: 500, organizationMegabytes: 20_480 },
  version: 3,
  longerLinks: 0,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ['another role', () => changeRole(account, 'admin'), 'PATCH', '', { role: 'admin' }],
  ['a block', () => blockAccount(account), 'PUT', '/block', null],
  ['the block lifted', () => unblockAccount(account), 'DELETE', '/block', null],
  ['the deletion taken back', () => cancelDeletion(account), 'DELETE', '/deletion', null],
  ['its links revoked', () => revokeLinks(account), 'DELETE', '/links', null],
  [
    'a board handed over',
    () => handOver(account, { board, to: other }),
    ...(['POST', '/handover', { board, to: other }] as const),
  ],
] as const)(
  'VWC-03, VWC-04: with %s should ask for exactly that at the account',
  async (...[, act, method, rest, body]) => {
    const asked = answerRequests(null);

    await act();

    expect(asked()).toMatchObject([{ method, path: path + rest, body }]);
  },
);

it('VWC-04 AK3: with a deletion ordered should send what the person has confirmed and give the time', async () => {
  const deletionAt = '2026-12-24T12:00:00.000Z';
  const asked = answerRequests({ deletionAt });

  const answer = await orderDeletion(account, { boardsUsedByOthers: 2 });

  expect(asked()).toMatchObject([
    { method: 'POST', path: `${path}/deletion`, body: { boardsUsedByOthers: 2 } },
  ]);
  expect(answer).toEqual({ deletionAt });
});

it('VWC-04 AK4: with an account about to go should tell what belongs to it', async () => {
  const belongings = {
    ...{ teams: [], personalBoards: 2, sharedBoards: [] },
    ...{ boardsUsedByOthers: 0, linksOnOtherBoards: 1 },
  };
  const asked = answerRequests(belongings);

  const answer = await loadBelongings(account);

  expect(asked()).toMatchObject([{ method: 'GET', path: `${path}/belongings` }]);
  expect(answer).toEqual(belongings);
});

it('VWC-02 AK1: with settings changed should name the version they are based on', async () => {
  const asked = answerRequests({ ...organization, name: 'Halle', version: 4 });

  const answer = await changeOrganization({ name: 'Halle' }, 3);

  expect(asked()).toMatchObject([
    { method: 'PATCH', path: `${base}?linkDays=365&pointers=1`, body: { name: 'Halle' } },
  ]);
  expect(new Headers(asked()[0]?.headers).get('if-match')).toBe('"3"');
  expect(answer).toMatchObject({ name: 'Halle', version: 4 });
});

it('VWC-02 AK1: with the settings opened should load them', async () => {
  const asked = answerRequests(organization);

  const answer = await loadOrganization();

  expect(asked()).toMatchObject([{ method: 'GET', path: `${base}?linkDays=365&pointers=1` }]);
  expect(answer).toEqual(organization);
});

it('VWC-02 AK1: with other domains entered should tell how many accounts would be outside', async () => {
  const asked = answerRequests({ accounts: 4 });

  const accounts = await countAccountsOutside(['example.net']);

  expect(asked()).toMatchObject([
    { method: 'POST', path: `${base}/domains-check`, body: { allowedDomains: ['example.net'] } },
  ]);
  expect(accounts).toBe(4);
});

it('VWC-06 AK1: with the quotas opened should tell how much is in use', async () => {
  const usage = { megabytes: { used: 18_000, limit: 20_480 } };
  const asked = answerRequests(usage);

  const answer = await loadOrganizationUsage();

  expect(asked()).toMatchObject([{ method: 'GET', path: `${base}/usage` }]);
  expect(answer).toEqual(usage);
});

it('VWC-03: with more accounts than one page should show each page as it arrives', async () => {
  const row = (id: string) => ({
    person: { id, name: 'Jonas', color: 'ocean', label: null },
    ...{ email: null, role: 'member', state: 'active', deletionAt: null, isBlockedForLong: false },
  });
  const asked = answerRequests(
    { items: [row(account)], next: 'second' },
    { items: [row(other)], next: null },
  );
  const seen: number[] = [];

  const accounts = await loadAccounts((soFar) => {
    seen.push(soFar.length);
  });

  expect(asked().map((each) => each.path)).toEqual([
    `${base}/accounts`,
    `${base}/accounts?cursor=second`,
  ]);
  expect(accounts.map(({ person }) => person.id)).toEqual([account, other]);
  expect(seen[0]).toBe(1);
});

it.each([
  ['no choice', { action: null, actor: null }, null, ''],
  ['an action', { action: 'link.created', actor: null }, null, 'action=link.created'],
  [
    'a person and a further page',
    { action: null, actor: other },
    'a+b',
    `actor=${other}&cursor=a%2Bb`,
  ],
] as const)(
  'VWC-01 AK2: with %s should ask the log for just that',
  async (_case, filter, cursor, query) => {
    const asked = answerRequests({ items: [], next: null });

    await loadAudit(filter, cursor);

    expect(asked().map((each) => each.path)).toEqual([`${base}/audit?${query}`]);
  },
);

it('VWC-04 AK2: with the data of a person asked for should give the file as it is', async () => {
  const asked = answerRequests({ format: 'zukumi-personal-data' });

  const file = await loadPersonalData(account);

  expect(asked()).toMatchObject([{ method: 'GET', path: `${path}/data` }]);
  expect(JSON.parse(await file.text())).toEqual({ format: 'zukumi-personal-data' });
});

it('VWC-03 AK3: with a role changed just before the page closes should still arrive', async () => {
  const fetched = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetched);

  await changeRole(account, 'admin');

  expect(fetched.mock.lastCall?.[1]).toMatchObject({ keepalive: true });
});
