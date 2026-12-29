import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { deletedPageSchema } from '@zukumi/model/service';
import {
  agenda,
  anywhere,
  clearedReactions,
  deletedComment,
  deletedNote,
  entryOfLotte,
  foreignThread,
  frame,
  guest,
  hiddenFrame,
  hiddenNote,
  link,
  newLink,
  note,
  ownThread,
  picture,
  recordedNote,
  report,
  round,
  rules,
  shownRound,
  templateForAll,
  timer,
  version,
  vote,
  type Parts,
  type Place,
} from './board-preparations.ts';
import type { Client } from './client.ts';
import type { Demand } from './club.ts';
import { plainAnswer, sendPicture, type PlainAnswer } from './plain-answer.ts';
import { wholeView } from './rounds.ts';
import { accountOf } from './server.ts';
import { saying } from './talk.ts';
import { trashedAtOf } from './trash.ts';

export { frame, note, round };
export type { Parts, Place, PlainAnswer };

const minute = 60_000;

export interface BoardRequest extends Demand {
  /** What is asked for, if the route alone does not tell. */
  readonly what?: string;
  /** What somebody wants to do. Each needs a right of its own. */
  readonly row: 'see' | 'copy' | 'take part' | 'change' | 'history' | 'moderate' | 'administer';
  readonly status: number;
  /** Open to the administration although it needs more than the right to edit. */
  readonly forVisit?: true;
  /** Open to the administration even before it gives a reason. */
  readonly beforeReason?: true;
  readonly body?: (place: Place) => unknown;
  readonly headers?: () => Record<string, string>;
  /** Makes sure that there is something to ask for. Returns the parts of the path. */
  readonly prepare?: (place: Place) => Promise<Parts>;
  /** Refused as if there was nothing, because anything else would tell that something is hidden. */
  readonly isKeptQuiet?: true;
  /** Only makes sense once the board is in the trash. */
  readonly inTrash?: true;
}

export type BoardRoute =
  `${'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} /api/boards/:board${string}`;

const always = (value: unknown) => (): unknown => value;
const firstVersion = (): Record<string, string> => ({ 'if-match': '"1"' });
const newKey = (): Record<string, string> => ({ 'idempotency-key': randomUUID() });

const see = { row: 'see', needs: 'view', status: 200 } as const;
const takePart = { row: 'take part', needs: 'comment', status: 200 } as const;
const edit = { row: 'change', needs: 'edit', status: 200 } as const;
const lookBack = { row: 'history', needs: 'edit', status: 200 } as const;
/** A version names its maker for good, and nothing may remain of the administration. */
const keepVersion = { ...lookBack, notFor: ['visit'] } as const satisfies Partial<BoardRequest>;
/** Guests only if somebody has named them. */
const moderate = {
  ...{ row: 'moderate', needs: 'edit', status: 200 },
  notFor: ['guest', 'visit'],
} as const satisfies Partial<BoardRequest>;
const administer = { row: 'administer', needs: 'full', status: 200 } as const;
const inTeam = ({ team, project }: Place): object => ({ type: 'team', team, project });

/** Every route of a board with a request that works for whoever may send it. */
export const boardRequests: Readonly<Record<BoardRoute, BoardRequest | readonly BoardRequest[]>> = {
  'GET /api/boards/:board': { ...see, beforeReason: true },
  'GET /api/boards/:board/people': see,
  'GET /api/boards/:board/document': see,
  'GET /api/boards/:board/preview': see,
  'GET /api/boards/:board/dates': { ...see, notFor: ['guest'] },
  'GET /api/boards/:board/events': { ...see, notFor: ['guest'] },
  'PUT /api/boards/:board/visit': {
    ...see,
    status: 204,
    body: always({ view: { center: { x: 0, y: 0 }, zoom: 1 } }),
  },
  'PUT /api/boards/:board/favorite': { ...see, status: 204, notFor: ['visit'] },
  'DELETE /api/boards/:board/favorite': { ...see, status: 204 },
  'GET /api/boards/:board/media/:picture': { ...see, prepare: picture },
  'GET /api/boards/:board/comments': see,
  'PUT /api/boards/:board/comments/:thread/read': {
    ...see,
    status: 204,
    prepare: foreignThread,
    body: always({ until: new Date().toISOString() }),
  },
  'GET /api/boards/:board/objects/:object/info': {
    ...see,
    notFor: ['guest', 'visit'],
    prepare: recordedNote,
  },
  'GET /api/boards/:board/reactions': see,
  'GET /api/boards/:board/reactions/:object': { ...see, prepare: note },
  'POST /api/boards/:board/reports': { ...see, status: 204, prepare: note },
  'GET /api/boards/:board/votes': see,
  'GET /api/boards/:board/withheld': see,
  'GET /api/boards/:board/workshop': see,
  'GET /api/boards/:board/workshop/presenter-notes/:frame': { ...see, prepare: anywhere },

  'POST /api/boards/:board/copies': {
    ...{ row: 'copy', needs: 'view', status: 201, notFor: ['guest', 'visit'] },
    headers: newKey,
    body: always({ name: 'Copy', withVoteResults: false }),
  },

  'GET /api/boards/:board/comments/people': takePart,
  'POST /api/boards/:board/comments': {
    ...takePart,
    status: 201,
    body: () => ({
      ...{ id: randomUUID(), comment: randomUUID(), body: saying('Agreed') },
      anchor: { type: 'point', at: { x: 0, y: 0 } },
    }),
  },
  'POST /api/boards/:board/comments/:thread': {
    ...takePart,
    status: 201,
    prepare: foreignThread,
    body: () => ({ id: randomUUID(), body: saying('Agreed') }),
  },
  'PUT /api/boards/:board/comments/:thread/resolved': {
    ...takePart,
    prepare: foreignThread,
    body: always({ isResolved: true }),
  },
  'PATCH /api/boards/:board/comments/:thread/:comment': {
    ...takePart,
    prepare: ownThread,
    body: always({ body: saying('Not agreed') }),
  },
  'DELETE /api/boards/:board/comments/:thread/:comment': [
    { ...takePart, what: 'an own comment', status: 204, prepare: ownThread },
    { ...administer, what: 'the comment of somebody else', status: 204, prepare: foreignThread },
  ],
  'POST /api/boards/:board/comments/:thread/:comment/restore': {
    ...takePart,
    prepare: deletedComment,
  },
  'PUT /api/boards/:board/reactions/:object': {
    ...takePart,
    prepare: note,
    body: always({ emoji: 'heart' }),
  },
  'DELETE /api/boards/:board/reactions/:object': { ...takePart, prepare: note },
  'GET /api/boards/:board/votes/:vote/own': { ...takePart, notFor: ['visit'], prepare: vote },
  'PUT /api/boards/:board/votes/:vote/choices/:object': {
    ...takePart,
    notFor: ['visit'],
    prepare: vote,
    body: always({ votes: 1 }),
  },
  'PUT /api/boards/:board/votes/:vote/done': { ...takePart, notFor: ['visit'], prepare: vote },
  'DELETE /api/boards/:board/votes/:vote/done': { ...takePart, notFor: ['visit'], prepare: vote },

  'PATCH /api/boards/:board': [
    {
      ...edit,
      what: 'the name',
      notFor: ['visit'],
      headers: firstVersion,
      body: always({ name: 'New name' }),
    },
    {
      ...administer,
      what: 'who may export',
      headers: firstVersion,
      body: always({ exportRight: 'edit' }),
    },
  ],
  'PUT /api/boards/:board/media/:picture': {
    ...edit,
    status: 201,
    prepare: () => Promise.resolve({ picture: randomUUID() }),
  },
  'POST /api/boards/:board/templates/:template': {
    ...edit,
    status: 201,
    headers: newKey,
    prepare: () => Promise.resolve({ template: 'brainstorming' }),
  },
  'POST /api/boards/:board/own-templates/:template': {
    ...{ row: 'change', needs: 'edit', status: 201, notFor: ['guest'] },
    headers: newKey,
    prepare: templateForAll,
  },
  'POST /api/boards/:board/reactions/clear': {
    ...edit,
    status: 201,
    body: () => ({ objects: [randomUUID()] }),
  },
  'DELETE /api/boards/:board/reactions/clear/:step': {
    ...edit,
    status: 204,
    prepare: clearedReactions,
  },
  'PUT /api/boards/:board/workshop/presenter-notes/:frame': {
    ...edit,
    status: 204,
    notFor: ['visit'],
    prepare: frame,
    body: always({ text: 'Smile' }),
  },
  'POST /api/boards/:board/rounds/:round/late': {
    ...edit,
    status: 204,
    notFor: ['visit'],
    prepare: shownRound,
    body: () => ({
      ...{ id: randomUUID(), place: { x: 0, y: 0 } },
      look: { format: 'normal', scale: 1, color: 'straw' },
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
    }),
  },
  'PUT /api/boards/:board/rounds/:round/done': {
    ...edit,
    status: 204,
    notFor: ['visit'],
    prepare: round,
  },
  'DELETE /api/boards/:board/rounds/:round/done': {
    ...edit,
    status: 204,
    notFor: ['visit'],
    prepare: round,
  },

  'GET /api/boards/:board/versions': lookBack,
  'POST /api/boards/:board/versions': [
    { ...keepVersion, status: 201, what: 'with a name', body: always({ name: 'Now' }) },
    { ...keepVersion, status: 201, what: 'before a great change', body: always({ name: null }) },
  ],
  'GET /api/boards/:board/versions/:version': { ...lookBack, prepare: version },
  'PATCH /api/boards/:board/versions/:version': {
    ...keepVersion,
    prepare: version,
    body: always({ name: 'Then' }),
  },
  'POST /api/boards/:board/versions/:version/restore': { ...keepVersion, prepare: version },
  'GET /api/boards/:board/deleted': lookBack,

  'PATCH /api/boards/:board/workshop': [
    { ...moderate, what: 'the question', body: always({ brief: 'What does a party need?' }) },
    { ...administer, what: 'who may edit', body: always({ isOpenForEditing: true }) },
  ],
  'PUT /api/boards/:board/workshop/timer': { ...moderate, body: always({ durationMs: minute }) },
  'DELETE /api/boards/:board/workshop/timer': { ...moderate, prepare: timer },
  'POST /api/boards/:board/workshop/time': {
    ...moderate,
    prepare: timer,
    body: always({ change: 'pause' }),
  },
  'PUT /api/boards/:board/workshop/agenda': {
    ...moderate,
    headers: () => ({ 'if-match': '"0"' }),
    body: always({ steps: [] }),
  },
  'POST /api/boards/:board/workshop/agenda/next': {
    ...moderate,
    prepare: agenda,
    body: always({ from: null }),
  },
  'PUT /api/boards/:board/workshop/moderator': {
    ...moderate,
    body: always({ person: accountOf('aylin') }),
  },
  'POST /api/boards/:board/workshop/moderator/request': { ...moderate, status: 204 },
  'POST /api/boards/:board/workshop/finish': moderate,
  'POST /api/boards/:board/rounds/preview': { ...moderate, body: always(wholeView) },
  'POST /api/boards/:board/rounds': { ...moderate, status: 201, body: always(wholeView) },
  'POST /api/boards/:board/rounds/:round/reveal': { ...moderate, prepare: round },
  'POST /api/boards/:board/rounds/:round/continue': { ...moderate, prepare: round },
  'POST /api/boards/:board/votes': { ...moderate, status: 201, body: always(rules) },
  'POST /api/boards/:board/votes/:vote/close': { ...moderate, prepare: vote },
  'GET /api/boards/:board/reports': moderate,
  'POST /api/boards/:board/frames/:frame/hide': { ...moderate, status: 204, prepare: frame },
  'POST /api/boards/:board/objects/:object/hide': { ...moderate, status: 204, prepare: note },
  'DELETE /api/boards/:board/reports/:report': { ...moderate, status: 204, prepare: report },
  'DELETE /api/boards/:board/guests/:guest': { ...moderate, status: 204, prepare: guest },

  'GET /api/boards/:board/access': { ...administer, forVisit: true, beforeReason: true },
  'PATCH /api/boards/:board/access': {
    ...administer,
    status: 204,
    body: always({ memberDefault: 'view' }),
  },
  'PUT /api/boards/:board/access/:account': {
    ...administer,
    status: 204,
    prepare: () => Promise.resolve({ account: accountOf('lotte') }),
    body: always({ right: 'view' }),
  },
  'DELETE /api/boards/:board/access/:account': {
    ...administer,
    status: 204,
    prepare: entryOfLotte,
  },
  'POST /api/boards/:board/invitations': {
    ...administer,
    body: always({ person: accountOf('lotte'), right: 'view' }),
  },
  'POST /api/boards/:board/frames/:frame/show': {
    ...administer,
    status: 204,
    prepare: hiddenFrame,
  },
  'POST /api/boards/:board/objects/:object/show': {
    ...administer,
    status: 204,
    isKeptQuiet: true,
    prepare: hiddenNote,
  },
  'GET /api/boards/:board/access-requests': administer,
  'GET /api/boards/:board/links': administer,
  'POST /api/boards/:board/links': { ...administer, status: 201, body: newLink },
  'POST /api/boards/:board/links/:link/replace': { ...administer, status: 201, prepare: link },
  'PUT /api/boards/:board/links/:link': {
    ...administer,
    status: 204,
    prepare: link,
    body: newLink,
  },
  'DELETE /api/boards/:board/links/:link': { ...administer, status: 204, prepare: link },
  'PUT /api/boards/:board/workshop/facilitators': {
    ...administer,
    body: always({ mode: 'editors', named: [] }),
  },
  'GET /api/boards/:board/usage': administer,
  'POST /api/boards/:board/place/preview': { ...administer, body: inTeam },
  'PUT /api/boards/:board/place': { ...administer, body: inTeam },
  'DELETE /api/boards/:board/versions/:version': {
    ...administer,
    status: 204,
    prepare: version,
  },
  'POST /api/boards/:board/deleted/erase': {
    ...administer,
    status: 202,
    prepare: deletedNote,
    body: async ({ owner, board }) => {
      const { items } = await owner.get(`/api/boards/${board}/deleted`, deletedPageSchema);
      return {
        steps: items.map(({ seq }) => seq),
        fingerprints: items.map(({ fingerprint }) => fingerprint),
      };
    },
  },
  'POST /api/boards/:board/trash': { ...administer, status: 204 },
  'DELETE /api/boards/:board/trash': { ...administer, status: 204, inTrash: true },
  'POST /api/boards/:board/erase': {
    ...administer,
    status: 202,
    inTrash: true,
    body: async ({ server, board }) => ({
      name: 'Plans',
      trashedAt: await trashedAtOf(server.database, board),
    }),
  },
};

interface Prepared {
  readonly place: Place;
  readonly parts: Parts;
  readonly target?: Id;
}

/**
 * Sends the request to the place, with what has been prepared there. Another board as the target gets
 * the very same request.
 */
export async function send(
  client: Client,
  route: string,
  { body, headers }: BoardRequest,
  { place, parts, target = place.board }: Prepared,
): Promise<PlainAnswer> {
  const [method = '', pattern = ''] = route.split(' ');
  const path = pattern
    .replace(':board', target)
    .replaceAll(/:\w+/g, (name) => parts[name.slice(1)] ?? 'missing');
  if (route === 'PUT /api/boards/:board/media/:picture') return sendPicture(client, path);
  // Most of what is prepared is only named in the path, reports name it in the request.
  const sent = route === 'POST /api/boards/:board/reports' ? parts : await body?.(place);
  const extra = headers?.() ?? {};
  if (sent === undefined) return plainAnswer(client, method, path, { headers: extra });
  return plainAnswer(client, method, path, {
    body: JSON.stringify(sent),
    headers: { 'content-type': 'application/json', ...extra },
  });
}

/** Routes the server registers for boards. */
export function isBoardRoute(route: string): route is BoardRoute {
  return route.includes('/boards/:board');
}
