import { expect } from '@playwright/test';
import { test } from '../fixtures.ts';
import { mira, jonas, aylin } from '../support/administration.ts';

test('VWC-01 AK2: with entries in the log should show names, old and new value', async ({
  quietPage,
  api,
}) => {
  const event = {
    id: mira.id,
    at: '2026-12-23T10:00:00.000Z',
    actor: { id: mira.id, person: mira },
    action: 'account.role_changed',
    target: { type: 'account', id: aylin.id, person: null },
    before: 'member',
    after: 'admin',
    about: null,
  };
  api.on('GET /api/organization/audit', () => ({ body: { items: [event], next: null } }));

  await quietPage.goto('/administration/audit');

  const entry = quietPage.getByRole('list', { name: 'Entries' }).getByRole('listitem');
  await expect(entry).toContainText('Role changed');
  await expect(entry).toContainText('By Mira Sandhoff');
  await expect(entry).toContainText('Account: Former member');
  await expect(entry).toContainText('Member → Admin');
});

const [changedBoard, changedTeam, removedGuest] = [
  '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c01',
  '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c02',
  '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c03',
];

/** A board and a project change hands, and people lose what they had. */
function changesOfHands(): object[] {
  const [board, team, guest] = [changedBoard, changedTeam, removedGuest];
  const event = {
    at: '2026-12-23T10:00:00.000Z',
    actor: { id: mira.id, person: mira },
    target: { type: 'board', id: board, person: null },
    ...{ before: null, after: null, about: null },
  };
  const handedOver = {
    ...event,
    ...{ id: board, action: 'board.owner_changed' },
    from: { type: 'account', id: aylin.id, person: aylin },
    to: { type: 'account', id: mira.id, person: mira },
  };
  const deleted = {
    ...event,
    ...{ id: team, action: 'project.access_changed', exactAction: 'project.deleted' },
    from: { type: 'team', id: team, person: null },
  };
  const removed = {
    ...event,
    ...{ id: guest, action: 'board.access_changed', exactAction: 'board.guest_removed' },
    from: { type: 'guest', id: guest, person: null },
  };
  const left = {
    ...event,
    ...{ id: aylin.id, action: 'team.member_changed', exactAction: 'team.rights_removed' },
    target: { type: 'team', id: team, person: null },
    about: { id: aylin.id, person: aylin },
    ended: [{ type: 'board', id: board, right: 'edit' }],
  };
  return [handedOver, deleted, removed, left];
}

test('VWC-01 AK2: with boards and projects changing hands in the log should show what was there before', async ({
  quietPage,
  api,
}) => {
  api.on('GET /api/organization/audit', () => ({
    body: { items: changesOfHands(), next: null },
  }));

  await quietPage.goto('/administration/audit');

  const entries = quietPage.getByRole('list', { name: 'Entries' }).getByRole('listitem');
  await expect(entries.nth(0)).toContainText('Account: Aylin Torun → Account: Mira Sandhoff');
  await expect(entries.nth(1)).toContainText('Project deleted');
  await expect(entries.nth(1)).toContainText(`Team: ${changedTeam}`);
  await expect(entries.nth(2)).toContainText('Guest removed from a board');
  await expect(entries.nth(2)).toContainText(`Guest: ${removedGuest}`);
  await expect(entries.nth(3)).toContainText('Access within a team removed');
  await expect(entries.nth(3)).toContainText('Concerns Aylin Torun');
  await expect(entries.nth(3)).toContainText(`Board: ${changedBoard}, before: Can edit`);
});

test('VWC-01 AK2: with teams, boards and links in the log should name them, but personal boards of others only by id', async ({
  quietPage,
  api,
}) => {
  const [team, board, link] = [
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c01',
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c02',
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c03',
  ];
  const event = (id: string, type: string, name: string | null, isPersonalBoard: boolean) => ({
    id,
    at: '2026-12-23T10:00:00.000Z',
    actor: { id: mira.id, person: mira },
    action: 'board.access_changed',
    target: { type, id, person: null, named: { name, isPersonalBoard } },
    ...{ before: null, after: null, about: null },
  });
  const items = [
    event(team, 'team', 'Tool library', false),
    event(board, 'board', null, true),
    event(link, 'link', 'Repair café', false),
    event(aylin.id, 'link', null, true),
    event(jonas.id, 'board', 'Shelf plan', true),
  ];
  api.on('GET /api/organization/audit', () => ({ body: { items, next: null } }));

  await quietPage.goto('/administration/audit');

  const entries = quietPage.getByRole('list', { name: 'Entries' }).getByRole('listitem');
  await expect(entries.nth(0)).toContainText('Team: Tool library');
  await expect(entries.nth(1)).toContainText(`Personal board: ${board}`);
  await expect(entries.nth(2)).toContainText('Link to the board: Repair café');
  await expect(entries.nth(3)).toContainText(`Link to a personal board: ${aylin.id}`);
  await expect(entries.nth(4)).toContainText('Personal board: Shelf plan');
});

test('VWC-01 AK1: with sign-ins in the log should name the account, or say that nobody knows it', async ({
  quietPage,
  api,
}) => {
  const failed = {
    id: mira.id,
    at: '2026-12-23T10:00:00.000Z',
    actor: null,
    action: 'sign_in_failed',
    target: { type: 'account', id: null, person: null },
    before: null,
    after: null,
    about: null,
  };
  const blocked = {
    ...failed,
    id: jonas.id,
    target: { type: 'account', id: aylin.id, person: aylin },
  };
  api.on('GET /api/organization/audit', () => ({ body: { items: [failed, blocked], next: null } }));

  await quietPage.goto('/administration/audit');

  const entries = quietPage.getByRole('list', { name: 'Entries' }).getByRole('listitem');
  await expect(entries.nth(0)).toContainText('Sign-in failed');
  await expect(entries.nth(0)).toContainText('Account: unknown');
  await expect(entries.nth(1)).toContainText('Account: Aylin Torun');
});
