import { randomUUID } from 'node:crypto';
import { ownerFrom } from '../../src/rounds/owner.ts';
import {
  at,
  later,
  view,
  foreignWords,
  person,
  other,
  organization,
  shared,
  team,
  project,
  closed,
  closedProject,
  seal,
  insert,
  board,
  byId,
  hexOf,
  wordsOf,
  own,
  idOf,
  type Section,
} from './stored-person.ts';

export const sectionsAboutPerson: Readonly<Record<string, Section>> = {
  account: {
    expected: () => ({
      ...{ id: person, name: 'Aylin Torun', email: `${person}@example.org`, issuer: 'demo' },
      ...{ subject: person, color: 'ocean', role: 'member' },
      emailConfirmedAt: null,
      ...{ createdAt: at, blockedAt: null, deletionAt: null },
    }),
  },
  picture: {
    fill: (whom) =>
      insert('account_picture', {
        ...{ id: idOf('picture', whom), account_id: whom, type: 'image/webp' },
        ...{ bytes: 512, sha256: hexOf(ownerFrom(whom)) },
      }),
    expected: () => ({
      ...{ type: 'image/webp', bytes: 512 },
      address: `/api/accounts/${person}/picture/${idOf('picture')}`,
    }),
  },
  preferences: {
    fill: (whom) =>
      insert('preference', {
        ...{ account_id: whom, updated_at: at },
        data: { colorScheme: wordsOf(whom, 'dark') },
        sealed: hexOf(seal.split(whom, { largerText: whom === person }).sealed),
      }),
    expected: () => ({ colorScheme: 'dark', largerText: true }),
  },
  sessions: {
    fill: (whom) =>
      insert('session', {
        ...{ token_hash: hexOf(ownerFrom(whom)), account_id: whom, created_at: at },
        expires_at: later,
      }),
    expected: () => [{ createdAt: at, expiresAt: later }],
  },
  ownBoards: {
    fill: (whom) =>
      insert('board', board(whom === person ? own : randomUUID(), whom, wordsOf(whom, 'My plans'))),
    expected: () => [{ board: own, language: 'en' }],
  },
  createdBoards: { expected: () => [{ board: own, createdOn: '2026-03-04' }] },
  teams: {
    fill: async (whom) => {
      const role = whom === person ? 'member' : 'owner';
      await insert('team_member', { team_id: team, account_id: whom, role });
      const right = whom === person ? 'view' : 'full';
      await insert('project_access', {
        ...{ project_id: project, account_id: whom, access_right: right },
      });
      if (whom === other) return;
      await insert('project_access', {
        ...{ project_id: closedProject, account_id: whom, access_right: 'none' },
      });
    },
    expected: () => ({
      memberships: [{ team, name: 'Club', role: 'member' }],
      projects: [
        { project, name: 'Spring', right: 'view' },
        { project: closedProject, right: 'none' },
      ].toSorted((a, b) => byId(a.project, b.project)),
    }),
  },
  access: {
    fill: async (whom) => {
      await insert('board_access', {
        ...{ board_id: shared, account_id: whom, access_right: whom === person ? 'edit' : 'full' },
      });
      if (whom === other) return;
      await insert('board_access', { board_id: closed, account_id: whom, access_right: 'none' });
    },
    expected: () =>
      [
        { board: shared, right: 'edit' },
        { board: closed, right: 'none' },
      ].toSorted((a, b) => byId(a.board, b.board)),
  },
  links: {
    fill: async (whom) => {
      await insert('share_link', {
        ...{ id: idOf('link', whom), board_id: shared, token_hash: hexOf(ownerFrom(whom)) },
        ...{ access_right: whom === person ? 'view' : 'edit', created_by: whom },
        ...{ created_at: at, expires_at: later },
      });
    },
    expected: () => [
      {
        ...{ board: shared, right: 'view', createdAt: at, expiresAt: later },
        ...{ viewOnlyFrom: null, unusedUntil: null, revokedAt: null },
      },
    ],
  },
  usedLinks: {
    fill: (whom) =>
      insert('share_link_use', {
        ...{ link_id: idOf('link', whom), account_id: whom, used_at: whom === person ? at : later },
      }),
    expected: () => [{ board: shared, usedAt: at }],
  },
  facilitatedBoards: {
    fill: async (whom) => {
      if (whom === person) {
        await insert('board_facilitator', { board_id: shared, person_id: whom });
        await insert('workshop', { board_id: shared, moderator_id: whom });
      } else await insert('board_facilitator', { board_id: own, person_id: whom });
    },
    expected: () => [{ board: shared }],
  },
  hiddenContents: {
    fill: (whom) =>
      insert('withheld_part', {
        ...{ board_id: shared, id: idOf('frame', whom), type: 'frame', hidden_by: whom, seq: 1 },
        ...{ detached: [], secret_pictures: [] },
      }),
    expected: () => [{ board: shared, object: idOf('frame') }],
  },
  administration: {
    fill: async (whom) => {
      const event = { target_type: 'board', target_id: shared, happened_at: at };
      if (whom === person) {
        await insert('audit_event', {
          ...{ ...event, id: randomUUID(), actor_id: whom, action: 'board.access_changed' },
          after: { person: other, value: 'edit' },
        });
      } else {
        await insert(
          'audit_event',
          {
            ...{ id: randomUUID(), happened_at: later, actor_id: whom, target_type: 'account' },
            ...{
              target_id: person,
              action: 'account.role_changed',
              before: 'guest',
              after: 'member',
            },
          },
          {
            ...event,
            id: randomUUID(),
            actor_id: whom,
            action: 'board.exported',
            after: foreignWords,
          },
        );
      }
      await insert('deletion_order', {
        ...{ id: randomUUID(), kind: whom === person ? 'objects' : 'board', target: shared },
        ...{ board_id: shared, objects: [randomUUID()], ordered_by: whom, ordered_at: at },
        ...{ finished_at: later, attempts: 0 },
      });
      await insert('admin_visit', {
        ...{ board_id: shared, account_id: whom, until: later },
        reason: whom === person ? 'legal' : 'security',
      });
    },
    expected: () => ({
      events: [
        {
          ...{ at, action: 'board.access_changed', isOwnAction: true, isAffected: false },
          ...{ before: null, after: 'edit' },
        },
        {
          ...{ at: later, action: 'account.role_changed', isOwnAction: false, isAffected: true },
          ...{ before: 'guest', after: 'member' },
        },
      ],
      deletions: [{ kind: 'objects', orderedAt: at, finishedAt: later }],
      visits: [{ board: shared, reason: 'legal', until: later }],
    }),
  },
  boardEvents: {
    fill: (whom) =>
      insert('board_event', {
        ...{ id: randomUUID(), board_id: shared, person_id: whom },
        ...(whom === person
          ? { happened_at: at, happening: { kind: 'renamed', name: foreignWords } }
          : {
              ...{ happened_at: later, subject_id: person },
              happening: { kind: 'access_changed', right: 'edit' },
            }),
      }),
    expected: () => [
      { board: shared, at, isOwnAction: true, kind: 'renamed' },
      { board: shared, at: later, isOwnAction: false, kind: 'access_changed' },
    ],
  },
  versions: {
    fill: (whom) =>
      insert('board_version', {
        ...{ id: randomUUID(), board_id: shared, seq: 1, created_by: whom, objects: [] },
        ...{ kind: 'named', name: foreignWords, created_at: whom === person ? at : later },
      }),
    expected: () => [{ board: shared, kind: 'named', createdAt: at }],
  },
  templates: {
    fill: async (whom) => {
      const template = (name: string, isPersonal: boolean, createdAt: Date) =>
        insert('template', {
          ...{ id: randomUUID(), organization_id: organization, created_by: whom, name },
          ...{ owner_id: isPersonal ? whom : null, created_at: createdAt },
          ...{ objects: [], preview: [], steps: [] },
        });
      await template(wordsOf(whom, 'For myself'), true, at);
      await template(wordsOf(whom, 'For all'), false, later);
    },
    expected: () => [
      { name: 'For myself', createdAt: at, isPersonal: true },
      { name: 'For all', createdAt: later, isPersonal: false },
    ],
  },
  boardNames: {
    expected: () =>
      [
        { board: own, name: 'My plans' },
        { board: shared, name: 'Shared plans' },
      ].toSorted((a, b) => byId(a.board, b.board)),
  },
  visits: {
    fill: (whom) =>
      insert('board_visit', {
        ...{ board_id: shared, account_id: whom, view },
        visited_at: whom === person ? at : later,
      }),
    expected: () => [{ board: shared, visitedAt: at, view }],
  },
  favorites: {
    fill: (whom) =>
      insert('favorite', { board_id: whom === person ? shared : own, account_id: whom }),
    expected: () => [{ board: shared }],
  },
  accessRequests: {
    fill: (whom) =>
      insert('access_request', {
        ...{ id: randomUUID(), account_id: whom, asked_for: idOf('asked', whom) },
        ...{ day: '2026-12-01', asked_at: at, answered_at: later },
      }),
    // Without the answer, which would tell that there is such a board.
    expected: () => [{ askedFor: idOf('asked'), askedAt: at }],
  },
  invitations: {
    fill: (whom) =>
      insert('invitation_count', {
        ...{ account_id: whom, counted_from: at, invitations: whom === person ? 3 : 7 },
        not_found: 1,
      }),
    expected: () => ({ countedFrom: at, invitations: 3, notFound: 1 }),
  },
};
