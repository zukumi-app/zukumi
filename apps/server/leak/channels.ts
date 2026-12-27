import { randomUUID } from 'node:crypto';
import type { ServerMessage } from '@zukumi/model';
import { sql } from 'kysely';
import { accountOf, type Person } from '../test/support/server.ts';
import { newNote, transaction } from '../test/support/changes.ts';
import { pictures } from '../test/support/pictures.ts';
import type { Observer } from './support/observer.ts';
import { area, boardName, writingPerson, type Scene } from './support/scene.ts';

/** Gets the server to use a channel. A refusal is an answer, too. */
export type Exercise = (observer: Observer, scene: Scene) => Promise<unknown>;

export type Channel =
  | Exercise
  /** Ends something the others still need, so it comes after everything else. */
  | { readonly atTheEnd: Exercise }
  /** Why nothing of a board can be in it. */
  | { readonly harmless: string };

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Route = `${Method} /${string}`;

const lookedAt = { center: { x: 0, y: 0 }, zoom: 1 };
const everything = (scene: Scene) => scene.stand().then(({ epoch }) => ({ epoch, seq: 0 }));

function ask(
  route: Route,
  body?: unknown,
  headers?: Record<string, string>,
  account: Person = 'emil',
): Exercise {
  return (observer, scene) => {
    const { board, openNote, picture, project, round, team, version, vote } = scene;
    const path = route
      .slice(route.indexOf('/'))
      .replace(':board', board)
      .replace(':account', accountOf(account))
      .replace(':team', team)
      .replace(':project', project)
      .replace(':picture', picture)
      .replace(':round', round)
      .replace(':version', version)
      .replace(':vote', vote)
      .replace(':frame', scene.frame)
      .replace(':link', scene.link)
      .replace(':guest', scene.guest)
      .replace(':thread', scene.thread)
      .replace(':comment', scene.comment)
      .replace(':object', openNote);
    return observer.ask(route, path, {
      ...(body !== undefined && { body }),
      ...(headers !== undefined && { headers }),
    });
  };
}

/** Names the version the change is based on, or the server would refuse it whoever asks. */
function change(route: Route, version: 'version' | 'workshop_version', body: unknown): Exercise {
  return async (observer, scene) => {
    const row = await scene.database
      .selectFrom('board')
      .select(version)
      .where('id', '=', scene.board)
      .executeTakeFirstOrThrow();
    const headers = { 'if-match': `"${String(row[version])}"` };
    return ask(route, body, headers)(observer, scene);
  };
}

const agendaStep = {
  ...{ id: randomUUID(), activity: { type: 'open' }, brief: 'Look around' },
  ...{ frame: null, durationMs: null, tools: null },
};

/** From wherever the agenda is right now. */
const goOn: Exercise = async (observer, scene) => {
  const workshop = await scene.database
    .selectFrom('workshop')
    .select('current_step')
    .where('board_id', '=', scene.board)
    .executeTakeFirst();
  const from = workshop?.current_step ?? null;
  return ask('POST /api/boards/:board/workshop/agenda/next', { from })(observer, scene);
};

/** In the latest vote, because the first one is closed before a round allows any choice. */
const choose: Exercise = async (observer, { database, board, openNote }) => {
  const { id: vote } = await database
    .selectFrom('vote')
    .select('id')
    .where('board_id', '=', board)
    .orderBy('started_at', 'desc')
    .executeTakeFirstOrThrow();
  const route = 'PUT /api/boards/:board/votes/:vote/choices/:object';
  const path = `/api/boards/${board}/votes/${vote}/choices/${openNote}`;
  return observer.ask(route, path, { body: { votes: 1 } });
};

/** The server shows a report minutes later, at a moment chosen by chance. Scenes would differ by it. */
const report: Exercise = async (observer, scene) => {
  await ask('POST /api/boards/:board/reports', { object: scene.openNote })(observer, scene);
  await sql`update report set shown_at = now() + interval '1 hour'`.execute(scene.database);
};

const eraseDeleted: Exercise = (observer, scene) =>
  ask('POST /api/boards/:board/deleted/erase', { steps: [scene.deletion] })(observer, scene);

const clearReactions: Exercise = (observer, scene) =>
  ask('POST /api/boards/:board/reactions/clear', { objects: [scene.openNote] })(observer, scene);

/** Only a board in the trash can be erased. */
const eraseBoard: Exercise = async (observer, scene) => {
  await ask('POST /api/boards/:board/trash')(observer, scene);
  await ask('POST /api/boards/:board/erase', { name: boardName })(observer, scene);
};

/** Together with the files about others, more would be too many for one minute. */
const ownDataAtMost = 4;

const askOwnData: Exercise = async (observer, scene) => {
  const route = 'GET /api/me/data';
  const asked = observer.heard.filter(({ channel }) => channel === route);
  if (asked.length < ownDataAtMost) await ask(route)(observer, scene);
};

/** Waits for the answer if the server gives one to everybody, whatever they may do. */
function send(message: (scene: Scene) => object, answer: ServerMessage['type'] | null): Exercise {
  return async (observer, scene) => {
    const socket = await observer.speak(await scene.stand());
    const heardBefore = observer.heard.length;
    socket.send(JSON.stringify(message(scene)));
    if (answer !== null) await observer.hears(answer, heardBefore);
  };
}

/** Everybody who comes gets these messages. */
const arrive: Exercise = async (observer, scene) => observer.connect(await scene.stand());

const words = [{ type: 'text', text: 'Agreed' }];

const startThread: Exercise = (observer, scene) =>
  ask('POST /api/boards/:board/comments', {
    id: randomUUID(),
    comment: randomUUID(),
    anchor: { type: 'object', object: scene.openNote },
    body: words,
  })(observer, scene);

const lateNote = {
  id: randomUUID(),
  place: { x: 0, y: 0 },
  look: { format: 'normal', scale: 1, color: 'straw' },
  content: { type: 'doc', content: [{ type: 'paragraph' }] },
};

const settings = {
  center: { x: 600, y: 400 },
  area: { type: 'view', rect: area },
  durationMs: null,
  names: 'shown',
  others: 'count',
  look: null,
};

/** Reading the settings is among the exercises. */
const noBoards = {
  harmless: 'Answers with nothing, the time of a deletion or the settings.',
} as const;

/** Only knows members, projects and rights, and reading them is among the exercises. */
const aboutTeams = {
  harmless: 'Answers with nothing or the name and look that were just sent, never with a board.',
} as const;

/** Every way out of the server. A route or message without an entry here breaks the gate. */
export const channels: {
  readonly routes: Readonly<Record<Route, Channel>>;
  readonly messages: Readonly<Record<ServerMessage['type'], Channel>>;
} = {
  routes: {
    'GET /*': { harmless: 'Files of the web app, the same for everybody.' },
    'GET /health/live': { harmless: 'Only says that the process runs.' },
    'GET /health/ready': { harmless: 'Only says whether the instance takes requests.' },
    'GET /health/metrics': ask('GET /health/metrics'),
    'GET /auth/demo': { harmless: 'The fixed list of demo people.' },
    'POST /auth/demo': { harmless: 'Only knows accounts, no boards.' },
    // Before the session is gone, because the ways at the end follow this order.
    'POST /auth/logout-all': { atTheEnd: ask('POST /auth/logout-all') },
    'POST /auth/logout': { atTheEnd: ask('POST /auth/logout') },
    'POST /auth/forget-pictures': { harmless: 'Answers nothing.' },
    'POST /api/invitations': { harmless: 'Only the name of a board and of whoever invites.' },
    'POST /api/invitations/accept': { harmless: 'Only the id of the board.' },
    'POST /api/guest': { harmless: 'Only the id of the board and a session.' },
    'POST /api/problems': { harmless: 'Answers nothing.' },
    'GET /api/me': ask('GET /api/me'),
    'PATCH /api/me/preferences': ask('PATCH /api/me/preferences', { language: 'en' }),
    'GET /api/me/data': askOwnData,
    'GET /api/organization': ask('GET /api/organization'),
    'PATCH /api/organization': noBoards,
    'POST /api/organization/domains-check': noBoards,
    'GET /api/organization/accounts': ask('GET /api/organization/accounts'),
    'PATCH /api/organization/accounts/:account': noBoards,
    'PUT /api/organization/accounts/:account/block': noBoards,
    'DELETE /api/organization/accounts/:account/block': noBoards,
    'POST /api/organization/accounts/:account/deletion': noBoards,
    'DELETE /api/organization/accounts/:account/deletion': noBoards,
    'GET /api/organization/accounts/:account/belongings': ask(
      'GET /api/organization/accounts/:account/belongings',
    ),
    'DELETE /api/organization/accounts/:account/links': noBoards,
    'POST /api/organization/accounts/:account/handover': noBoards,
    // The administration asks about the person who writes.
    'GET /api/organization/accounts/:account/data': ask(
      'GET /api/organization/accounts/:account/data',
      undefined,
      undefined,
      writingPerson,
    ),
    'GET /api/organization/audit': ask('GET /api/organization/audit'),
    'GET /api/organization/usage': ask('GET /api/organization/usage'),
    // The start of what the leak test hides.
    'GET /api/search': (observer) => observer.ask('GET /api/search', '/api/search?text=Quorvex'),
    'GET /api/teams': ask('GET /api/teams'),
    'POST /api/teams': aboutTeams,
    'GET /api/teams/:team': ask('GET /api/teams/:team'),
    'PATCH /api/teams/:team': aboutTeams,
    'DELETE /api/teams/:team': aboutTeams,
    'GET /api/teams/:team/members': ask('GET /api/teams/:team/members'),
    'PUT /api/teams/:team/members/:account': aboutTeams,
    'DELETE /api/teams/:team/members/:account': aboutTeams,
    'GET /api/teams/:team/members/:account/leaving': ask(
      'GET /api/teams/:team/members/:account/leaving',
    ),
    'GET /api/teams/:team/projects': ask('GET /api/teams/:team/projects'),
    'POST /api/teams/:team/projects': aboutTeams,
    'PATCH /api/projects/:project': aboutTeams,
    'DELETE /api/projects/:project': aboutTeams,
    'GET /api/projects/:project/access': ask('GET /api/projects/:project/access'),
    'PUT /api/projects/:project/access/:account': aboutTeams,
    'DELETE /api/projects/:project/access/:account': aboutTeams,
    'PATCH /api/boards/:board/access': ask('PATCH /api/boards/:board/access', {
      memberDefault: 'view',
    }),
    'POST /api/boards/:board/invitations': ask('POST /api/boards/:board/invitations', {
      person: accountOf('emil'),
      right: 'view',
    }),
    'POST /api/boards/:board/reason': ask('POST /api/boards/:board/reason', { reason: 'security' }),
    'POST /api/boards/:board/place/preview': ask('POST /api/boards/:board/place/preview', {
      type: 'personal',
    }),
    'PUT /api/boards/:board/place': {
      atTheEnd: ask('PUT /api/boards/:board/place', { type: 'personal' }),
    },
    'GET /api/boards/:board/access-requests': ask('GET /api/boards/:board/access-requests'),
    'POST /api/access-requests': ask('POST /api/access-requests', { board: randomUUID() }),
    'POST /api/access-requests/:request/answer': {
      harmless: 'Answers without content, only for people who may share the board.',
    },
    'GET /api/boards/:board/usage': ask('GET /api/boards/:board/usage'),
    'GET /api/accounts': ask('GET /api/accounts'),
    'GET /api/boards': ask('GET /api/boards'),
    'POST /api/boards': ask(
      'POST /api/boards',
      { name: 'Another board', language: 'en' },
      { 'idempotency-key': randomUUID() },
    ),
    'GET /api/boards/:board': ask('GET /api/boards/:board'),
    'PATCH /api/boards/:board': change('PATCH /api/boards/:board', 'version', { name: boardName }),
    'GET /api/boards/:board/dates': ask('GET /api/boards/:board/dates'),
    'GET /api/boards/:board/people': ask('GET /api/boards/:board/people'),
    'PUT /api/boards/:board/visit': ask('PUT /api/boards/:board/visit', { view: lookedAt }),
    'GET /api/boards/:board/access': ask('GET /api/boards/:board/access'),
    'PUT /api/boards/:board/access/:account': ask('PUT /api/boards/:board/access/:account', {
      right: 'view',
    }),
    'DELETE /api/boards/:board/access/:account': {
      atTheEnd: ask('DELETE /api/boards/:board/access/:account'),
    },
    'GET /api/boards/:board/links': ask('GET /api/boards/:board/links'),
    'POST /api/boards/:board/links': ask('POST /api/boards/:board/links', {
      right: 'view',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    }),
    'POST /api/boards/:board/links/:link/replace': ask(
      'POST /api/boards/:board/links/:link/replace',
    ),
    'DELETE /api/boards/:board/links/:link': ask('DELETE /api/boards/:board/links/:link'),
    'DELETE /api/boards/:board/guests/:guest': ask('DELETE /api/boards/:board/guests/:guest'),
    'GET /api/boards/:board/versions': ask('GET /api/boards/:board/versions'),
    'POST /api/boards/:board/versions': ask('POST /api/boards/:board/versions', { name: 'Now' }),
    'GET /api/boards/:board/versions/:version': ask('GET /api/boards/:board/versions/:version'),
    'PATCH /api/boards/:board/versions/:version': ask(
      'PATCH /api/boards/:board/versions/:version',
      { name: 'Then' },
    ),
    // Before the version is gone, because the ways at the end follow this order.
    'POST /api/boards/:board/versions/:version/restore': {
      atTheEnd: ask('POST /api/boards/:board/versions/:version/restore'),
    },
    'DELETE /api/boards/:board/versions/:version': {
      atTheEnd: ask('DELETE /api/boards/:board/versions/:version'),
    },
    'GET /api/boards/:board/deleted': ask('GET /api/boards/:board/deleted'),
    'POST /api/boards/:board/deleted/erase': eraseDeleted,
    'GET /api/trash': ask('GET /api/trash'),
    'GET /api/boards/:board/events': ask('GET /api/boards/:board/events'),
    'PUT /api/boards/:board/favorite': ask('PUT /api/boards/:board/favorite'),
    'DELETE /api/boards/:board/favorite': ask('DELETE /api/boards/:board/favorite'),
    'POST /api/boards/:board/copies': ask(
      'POST /api/boards/:board/copies',
      { name: 'Copy', withVoteResults: true },
      { 'idempotency-key': randomUUID() },
    ),
    'POST /api/boards/:board/trash': { atTheEnd: ask('POST /api/boards/:board/trash') },
    'DELETE /api/boards/:board/trash': { atTheEnd: ask('DELETE /api/boards/:board/trash') },
    'GET /api/boards/:board/document': ask('GET /api/boards/:board/document'),
    'GET /api/boards/:board/preview': ask('GET /api/boards/:board/preview'),
    'PUT /api/boards/:board/media/:picture': ask(
      'PUT /api/boards/:board/media/:picture',
      pictures.png,
      { 'content-type': 'image/png' },
    ),
    'GET /api/boards/:board/media/:picture': ask('GET /api/boards/:board/media/:picture'),
    'GET /api/boards/:board/workshop': ask('GET /api/boards/:board/workshop'),
    'PATCH /api/boards/:board/workshop': ask('PATCH /api/boards/:board/workshop', {
      brief: 'What does a good party need?',
    }),
    'PUT /api/boards/:board/workshop/timer': ask('PUT /api/boards/:board/workshop/timer', {
      durationMs: 60_000,
    }),
    'DELETE /api/boards/:board/workshop/timer': ask('DELETE /api/boards/:board/workshop/timer'),
    'POST /api/boards/:board/workshop/time': ask('POST /api/boards/:board/workshop/time', {
      change: 'resume',
    }),
    'PUT /api/boards/:board/workshop/agenda': change(
      'PUT /api/boards/:board/workshop/agenda',
      'workshop_version',
      { steps: [agendaStep] },
    ),
    'POST /api/boards/:board/workshop/agenda/next': goOn,
    'PUT /api/boards/:board/workshop/moderator': ask('PUT /api/boards/:board/workshop/moderator', {
      person: accountOf('mira'),
    }),
    'POST /api/boards/:board/workshop/moderator/request': ask(
      'POST /api/boards/:board/workshop/moderator/request',
    ),
    'PUT /api/boards/:board/workshop/facilitators': ask(
      'PUT /api/boards/:board/workshop/facilitators',
      { mode: 'editors', named: [] },
    ),
    'POST /api/boards/:board/workshop/finish': {
      atTheEnd: ask('POST /api/boards/:board/workshop/finish'),
    },
    'GET /api/boards/:board/workshop/presenter-notes/:frame': ask(
      'GET /api/boards/:board/workshop/presenter-notes/:frame',
    ),
    'PUT /api/boards/:board/workshop/presenter-notes/:frame': ask(
      'PUT /api/boards/:board/workshop/presenter-notes/:frame',
      { text: 'Smile' },
    ),
    'GET /api/boards/:board/reactions': ask('GET /api/boards/:board/reactions'),
    'GET /api/boards/:board/reactions/:object': ask('GET /api/boards/:board/reactions/:object'),
    'PUT /api/boards/:board/reactions/:object': ask('PUT /api/boards/:board/reactions/:object', {
      emoji: 'heart',
    }),
    'DELETE /api/boards/:board/reactions/:object': ask(
      'DELETE /api/boards/:board/reactions/:object',
    ),
    'POST /api/boards/:board/reactions/clear': clearReactions,
    'DELETE /api/boards/:board/reactions/clear/:step': {
      harmless: 'Answers without content, whether or not there was such a step.',
    },
    'GET /api/boards/:board/withheld': ask('GET /api/boards/:board/withheld'),
    'POST /api/boards/:board/frames/:frame/hide': ask('POST /api/boards/:board/frames/:frame/hide'),
    'POST /api/boards/:board/frames/:frame/show': ask('POST /api/boards/:board/frames/:frame/show'),
    'GET /api/boards/:board/objects/:object/info': ask(
      'GET /api/boards/:board/objects/:object/info',
    ),
    'POST /api/boards/:board/objects/:object/hide': {
      harmless: 'Answers without content, only for people who may moderate.',
    },
    'POST /api/boards/:board/objects/:object/show': ask(
      'POST /api/boards/:board/objects/:object/show',
    ),
    'GET /api/boards/:board/reports': ask('GET /api/boards/:board/reports'),
    'POST /api/boards/:board/reports': report,
    'DELETE /api/boards/:board/reports/:report': {
      harmless: 'Answers without content, only for people who may moderate.',
    },
    'GET /api/templates': { harmless: 'Built in, the same for everybody.' },
    'GET /api/own-templates': ask('GET /api/own-templates'),
    'POST /api/own-templates': (observer, scene) =>
      observer.ask('POST /api/own-templates', '/api/own-templates', {
        body: {
          board: scene.board,
          frame: null,
          name: 'From the round',
          audience: { type: 'personal' },
        },
        headers: { 'idempotency-key': randomUUID() },
      }),
    'DELETE /api/own-templates/:template': { harmless: 'Answers without content.' },
    'POST /api/boards/:board/own-templates/:template': {
      harmless: 'Only names what it has just added itself.',
    },
    'POST /api/boards/:board/templates/:template': {
      harmless: 'Only names what it has just added itself.',
    },
    'GET /api/boards/:board/votes': ask('GET /api/boards/:board/votes'),
    'POST /api/boards/:board/votes': ask('POST /api/boards/:board/votes', {
      question: 'Which idea first?',
      perPerson: 3,
      perObject: 1,
      frame: null,
      durationMs: null,
      endsAt: null,
      guestsMayVote: true,
    }),
    'GET /api/boards/:board/votes/:vote/own': ask('GET /api/boards/:board/votes/:vote/own'),
    'PUT /api/boards/:board/votes/:vote/choices/:object': choose,
    'PUT /api/boards/:board/votes/:vote/done': ask('PUT /api/boards/:board/votes/:vote/done'),
    'DELETE /api/boards/:board/votes/:vote/done': ask('DELETE /api/boards/:board/votes/:vote/done'),
    // Last, because nobody can vote afterwards.
    'POST /api/boards/:board/votes/:vote/close': ask('POST /api/boards/:board/votes/:vote/close'),
    'GET /api/boards/:board/comments': ask('GET /api/boards/:board/comments'),
    'GET /api/boards/:board/comments/people': ask('GET /api/boards/:board/comments/people'),
    'POST /api/boards/:board/comments': startThread,
    'POST /api/boards/:board/comments/:thread': ask('POST /api/boards/:board/comments/:thread', {
      id: randomUUID(),
      body: words,
    }),
    'PUT /api/boards/:board/comments/:thread/resolved': ask(
      'PUT /api/boards/:board/comments/:thread/resolved',
      { isResolved: true },
    ),
    'PUT /api/boards/:board/comments/:thread/read': ask(
      'PUT /api/boards/:board/comments/:thread/read',
      { until: new Date().toISOString() },
    ),
    'PATCH /api/boards/:board/comments/:thread/:comment': ask(
      'PATCH /api/boards/:board/comments/:thread/:comment',
      { body: words },
    ),
    'DELETE /api/boards/:board/comments/:thread/:comment': ask(
      'DELETE /api/boards/:board/comments/:thread/:comment',
    ),
    'POST /api/boards/:board/comments/:thread/:comment/restore': ask(
      'POST /api/boards/:board/comments/:thread/:comment/restore',
    ),
    'GET /api/me/notifications': ask('GET /api/me/notifications'),
    'GET /api/me/notifications/unread': ask('GET /api/me/notifications/unread'),
    'PUT /api/me/notifications/read': ask('PUT /api/me/notifications/read', {
      until: new Date().toISOString(),
    }),
    'POST /api/boards/:board/rounds': ask('POST /api/boards/:board/rounds', settings),
    'POST /api/boards/:board/rounds/preview': ask(
      'POST /api/boards/:board/rounds/preview',
      settings,
    ),
    'POST /api/boards/:board/rounds/:round/reveal': {
      atTheEnd: ask('POST /api/boards/:board/rounds/:round/reveal'),
    },
    // Refused until the notes are shown.
    'POST /api/boards/:board/rounds/:round/off': ask('POST /api/boards/:board/rounds/:round/off'),
    'POST /api/boards/:board/rounds/:round/late': ask(
      'POST /api/boards/:board/rounds/:round/late',
      lateNote,
    ),
    'POST /api/boards/:board/rounds/:round/continue': ask(
      'POST /api/boards/:board/rounds/:round/continue',
    ),
    'PUT /api/boards/:board/rounds/:round/done': ask('PUT /api/boards/:board/rounds/:round/done'),
    'DELETE /api/boards/:board/rounds/:round/done': ask(
      'DELETE /api/boards/:board/rounds/:round/done',
    ),
    // Last of all, because nothing is left of the board.
    'POST /api/boards/:board/erase': { atTheEnd: eraseBoard },
  },
  messages: {
    welcome: arrive,
    catch_up: async (observer, scene) => observer.connect(await everything(scene)),
    reload: (observer) => observer.connect({ epoch: randomUUID(), seq: 0 }, ['reload']),
    entries: send(
      ({ openNote }) => ({
        type: 'transactions',
        transactions: [transaction({ op: 'set', object: openNote, props: { x: 5_100 } })],
      }),
      'results',
    ),
    results: send(
      (scene) => ({
        type: 'transactions',
        transactions: [transaction(newNote(randomUUID(), { order: scene.nextOrder() }))],
      }),
      'results',
    ),
    presence: send(
      ({ openNote }) => ({
        type: 'presence',
        presence: { pointer: { x: 1, y: 1 }, selection: [openNote], writing: null, moving: null },
      }),
      null,
    ),
    workshop: arrive,
    summoned: send(() => ({ type: 'summon', view: { center: { x: 0, y: 0 }, zoom: 1 } }), null),
    moderation_requested: ask('POST /api/boards/:board/workshop/moderator/request'),
    reaction: send(() => ({ type: 'reaction', emoji: 'heart' }), null),
    vote_progress: { harmless: 'Only two numbers of people.' },
    threads: startThread,
    notified: { harmless: 'Only the number of own notifications.' },
    round_progress: arrive,
    own_hidden_notes: arrive,
    hidden_results: send(
      ({ openNote, round }) => ({
        type: 'hidden_note',
        note: {
          round,
          id: openNote,
          version: 1,
          place: { x: 0, y: 0 },
          look: { format: 'normal', scale: 1, color: 'straw' },
          content: null,
        },
      }),
      'hidden_results',
    ),
    access: { harmless: 'Only the right of whoever receives it.' },
    changed: { harmless: 'Only the name of an area to load again.' },
    alive: { harmless: 'Always the same.' },
    bye: { harmless: 'Only a fixed reason and a time.' },
  },
};

/**
 * Refused as long as a round is on or announced. The mode is turned off last, so that the others happen
 * while it still hides who does something. Not for scenes that are compared: it depends on who is first.
 */
export const afterReveal: readonly Exercise[] = [
  ask('POST /api/boards/:board/rounds/:round/late', lateNote),
  ask('POST /api/boards/:board/objects/:object/hide'),
  ask('POST /api/boards/:board/objects/:object/show'),
  ask('POST /api/boards/:board/rounds/:round/off'),
];

/** Asks about something in a board that has to be there for a real answer. */
export const routesToThings: readonly string[] = Object.entries(channels.routes).flatMap(
  ([route, channel]) =>
    typeof channel === 'function' && /:(frame|link|guest|thread|comment)\b/.test(route)
      ? [route]
      : [],
);
