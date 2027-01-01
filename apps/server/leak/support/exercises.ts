import { randomUUID } from 'node:crypto';
import type { ServerMessage } from '@zukumi/model';
import { sql } from 'kysely';
import { accountOf, type Person } from '../../test/support/server.ts';
import type { Observer } from './observer.ts';
import { area, boardName, type Scene } from './scene.ts';

/** Gets the server to use a channel. A refusal is an answer, too. */
export type Exercise = (observer: Observer, scene: Scene) => Promise<unknown>;

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Route = `${Method} /${string}`;

export const lookedAt = { center: { x: 0, y: 0 }, zoom: 1 };
export const everything = (scene: Scene): Promise<Awaited<ReturnType<Scene['stand']>>> =>
  scene.stand().then(({ epoch }) => ({ epoch, seq: 0 }));

export function ask(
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
      .replace(':logo', scene.logo)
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
export function change(
  route: Route,
  version: 'version' | 'workshop_version',
  body: unknown,
): Exercise {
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

export const agendaStep = {
  ...{ id: randomUUID(), activity: { type: 'open' }, brief: 'Look around' },
  ...{ frame: null, durationMs: null, tools: null },
};

/** From wherever the agenda is right now. */
export const goOn: Exercise = async (observer, scene) => {
  const workshop = await scene.database
    .selectFrom('workshop')
    .select('current_step')
    .where('board_id', '=', scene.board)
    .executeTakeFirst();
  const from = workshop?.current_step ?? null;
  return ask('POST /api/boards/:board/workshop/agenda/next', { from })(observer, scene);
};

/** In the latest vote, because the first one is closed before a round allows any choice. */
export const choose: Exercise = async (observer, { database, board, openNote }) => {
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
export const report: Exercise = async (observer, scene) => {
  await ask('POST /api/boards/:board/reports', { object: scene.openNote })(observer, scene);
  await sql`update report set shown_at = now() + interval '1 hour'`.execute(scene.database);
};

export const eraseDeleted: Exercise = (observer, scene) =>
  ask('POST /api/boards/:board/deleted/erase', scene.deleted)(observer, scene);

export const clearReactions: Exercise = (observer, scene) =>
  ask('POST /api/boards/:board/reactions/clear', { objects: [scene.openNote] })(observer, scene);

/** Only a board in the trash can be erased. Whoever may not put it there asks all the same. */
export const eraseBoard: Exercise = async (observer, scene) => {
  await ask('POST /api/boards/:board/trash')(observer, scene);
  const { trashed_at: at } = await scene.database
    .selectFrom('board')
    .select('trashed_at')
    .where('id', '=', scene.board)
    .executeTakeFirstOrThrow();
  const confirmed = { name: boardName, ...(at !== null && { trashedAt: at.toISOString() }) };
  await ask('POST /api/boards/:board/erase', confirmed)(observer, scene);
};

/** Together with the files about others, more would be too many for one minute. */
const ownDataAtMost = 4;

export const askOwnData: Exercise = async (observer, scene) => {
  const route = 'GET /api/me/data';
  const asked = observer.heard.filter(({ channel }) => channel === route);
  if (asked.length < ownDataAtMost) await ask(route)(observer, scene);
};

/** Waits for the answer if the server gives one to everybody, whatever they may do. */
export function send(
  message: (scene: Scene) => object,
  answer: ServerMessage['type'] | null,
): Exercise {
  return async (observer, scene) => {
    const socket = await observer.speak(await scene.stand());
    const heardBefore = observer.heard.length;
    socket.send(JSON.stringify(message(scene)));
    if (answer !== null) await observer.hears(answer, heardBefore);
  };
}

const somethingElse = { type: 'doc', content: [{ type: 'paragraph' }] };

/** Writes, moves and deletes, with versions the writer never gets to. */
export const foreignChanges = [
  { version: 1_001, place: { x: 0, y: 0 }, content: somethingElse },
  { version: 1_002, place: { x: 40, y: 40 }, content: somethingElse },
  { version: 1_003, place: { x: 0, y: 0 }, content: null },
] as const;

/** Tries it with a note somebody else has hidden, as long as there is one. */
export const changeHidden: Exercise = async (observer, scene) => {
  const hidden = await scene.database
    .selectFrom('hidden_note')
    .select('id')
    .where('round_id', '=', scene.round)
    // Only a note that still has a text can give one away.
    .orderBy(sql`content is null`)
    .orderBy('id')
    .executeTakeFirst();
  const note = {
    ...{ round: scene.round, id: hidden?.id ?? scene.openNote },
    look: { format: 'normal', scale: 1, color: 'straw' },
  };
  for (const attempt of foreignChanges) {
    await send(() => ({ type: 'hidden_note', note: { ...note, ...attempt } }), 'hidden_results')(
      observer,
      scene,
    );
  }
};

/** Everybody who comes gets these messages. */
export const arrive: Exercise = async (observer, scene) => observer.connect(await scene.stand());

export const words = [{ type: 'text', text: 'Agreed' }];

export const startThread: Exercise = (observer, scene) =>
  ask('POST /api/boards/:board/comments', {
    id: randomUUID(),
    comment: randomUUID(),
    anchor: { type: 'object', object: scene.openNote },
    body: words,
  })(observer, scene);

export const lateNote = {
  id: randomUUID(),
  place: { x: 0, y: 0 },
  look: { format: 'normal', scale: 1, color: 'straw' },
  content: { type: 'doc', content: [{ type: 'paragraph' }] },
};

/** What somebody sets for a link. */
export const link = {
  right: 'view',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
};

export const settings = {
  center: { x: 600, y: 400 },
  area: { type: 'view', rect: area },
  durationMs: null,
  names: 'shown',
  others: 'count',
  look: null,
};

/**
 * Refused as long as a round is on or announced. Not for scenes that are compared: it depends on who is
 * first.
 */
export const afterReveal: readonly Exercise[] = [
  ask('POST /api/boards/:board/rounds/:round/late', lateNote),
  ask('POST /api/boards/:board/objects/:object/hide'),
  ask('POST /api/boards/:board/objects/:object/show'),
];
