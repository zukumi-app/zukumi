import type { Id } from '@zukumi/model';
import { boardEventPageSchema, readingMs } from '@zukumi/model/service';
import { sql } from 'kysely';
import { vi } from 'vitest';
import { isOpenToLinkGuests } from '../../src/identity/link-guest-routes.ts';
import {
  boardRequests,
  isBoardRoute,
  type BoardRequest,
} from '../../test/support/board-requests.ts';
import { isAllowed, type withRights } from '../../test/support/club.ts';
import { channels, type Channel, type Exercise } from '../channels.ts';
import type { HiddenRound, Scene } from './scene.ts';
import type { Heard } from './traces.ts';

export const secret = 'Quorvex blimsaat trundelpfiff';
export const place = { x: 100, y: 100 };
export const elsewhere = { x: 500, y: 300 };
export const kindsOfRounds: readonly HiddenRound[] = [
  { names: 'shown', others: 'sheets', where: 'board' },
  { names: 'shown', others: 'count', where: 'view' },
  { names: 'withheld', others: 'sheets', where: 'view' },
  { names: 'withheld', others: 'count', where: 'board' },
  { names: 'anonymous', others: 'count', where: 'board' },
  { names: 'anonymous', others: 'count', where: 'view' },
];
/** Where people are listed on purpose, without any relation to a note. */
export const listsOfPeople = [
  'welcome',
  'presence',
  'bus people',
  'bus presence',
  'bus hsetex',
  'GET /api/accounts',
  'GET /api/boards',
  'GET /api/boards/:board/access',
  'GET /api/boards/:board/people',
  'GET /api/search',
  'GET /api/boards/:board/comments/people',
  'GET /api/organization/accounts',
  // The reader has asked about the person.
  'GET /api/organization/accounts/:account/data',
  'GET /api/organization/audit',
];
const bundledMs = 200;
/** News about reactions come once a second. */
const slowestBundleMs = 1_200;
export const everyChannel = Object.entries({ ...channels.routes, ...channels.messages });

/** Who may see the board has been decided before the round. Nothing else there may name the writer. */
export function withoutAccess(each: Heard): Heard {
  const start = each.text.indexOf('{"items"');
  if (!each.channel.endsWith('GET /api/boards/:board/events') || start === -1) return each;
  const { items } = boardEventPageSchema.parse(JSON.parse(each.text.slice(start)));
  const others = items.filter(({ happening }) => happening.kind !== 'access_changed');
  return { ...each, text: JSON.stringify(others) };
}

function isAtTheEnd(channel: Channel): channel is Extract<Channel, { atTheEnd: unknown }> {
  return 'atTheEnd' in channel;
}

export const revealing = 'POST /api/boards/:board/rounds/:round/reveal';

/** Never get more than a refusal here, and why that is enough. */
const onlyRefused: Readonly<Record<string, string>> = {
  'PATCH /api/boards/:board/access': 'Only for the board of a team, and answers without content.',
  'POST /api/boards/:board/reason':
    'Only once on the board of a team, where the scene does it before anybody reads along.',
};

/** Ways without a success or a message so far. A refusal would keep its secrets anyway. */
export function silentWays(scene: Scene): string[] {
  const answered = new Set(
    scene.heard
      .filter(({ text }) => /^(2\d\d |\{)/.test(text))
      .map(({ channel }) => channel.slice(channel.indexOf(': ') + 2)),
  );
  return everyChannel.flatMap(([name, channel]) =>
    'harmless' in channel || answered.has(name) || name in onlyRefused ? [] : [name],
  );
}

const standings: Readonly<Record<string, (typeof withRights)[number]>> = {
  ...{ mira: 'full', jonas: 'edit', lotte: 'guest', emil: 'view', guest: 'guest' },
};

/** Name people, so they rest for everybody until Incognito has ended. */
const restingReads: readonly string[] = [
  'GET /api/boards/:board/reactions/:object',
  'GET /api/boards/:board/objects/:object/info',
];

/** Whoever may read what of the board while a round is on, by the table of the requirement. */
export function readersOf(route: string): string[] {
  if (restingReads.includes(route)) return [];
  const requests = isBoardRoute(route)
    ? new Array<BoardRequest>().concat(boardRequests[route] ?? [])
    : [];
  return Object.entries(standings).flatMap(([name, standing]) =>
    requests.some((request) => isAllowed(standing, request)) &&
    (name !== 'guest' || isOpenToLinkGuests('GET', route.slice('GET '.length)))
      ? [name]
      : [],
  );
}

export const readsOfBoard = everyChannel.flatMap(([name, channel]) =>
  name.startsWith('GET ') && isBoardRoute(name) && typeof channel === 'function' ? [name] : [],
);

/** Everybody uses the ways the server offers, on one instance after the other. */
export async function readEverything(
  scene: Scene,
  ways: readonly string[] = everyChannel.map(([name]) => name),
): Promise<void> {
  scene.changeInstances();
  for (const [name, exercise] of everyChannel) {
    if (typeof exercise !== 'function' || !ways.includes(name)) continue;
    await Promise.all(
      scene.observers.map(async (observer) => {
        await exercise(observer, scene);
        observer.closeOthers();
      }),
    );
  }
  await untilBundlesAreSent();
}

/** Their answers depend on what else is asked for at the same time. */
const askedAlone = [
  'GET /health/metrics',
  'GET /api/me/data',
  'GET /api/organization/accounts/:account/data',
  'GET /api/organization/audit',
];

function exercisesWhere(isMeant: (name: string) => boolean): ReadonlySet<Exercise> {
  return new Set(
    everyChannel.flatMap(([name, channel]) =>
      typeof channel === 'function' && isMeant(name) ? [channel] : [],
    ),
  );
}

const isPlainRead = (name: string): boolean =>
  name.startsWith('GET ') && !askedAlone.includes(name);
const plainReads = exercisesWhere(isPlainRead);
const everythingElse = exercisesWhere((name) => !isPlainRead(name));

/** Of the comment changed last. Hiding an object counts as a change, too, but sends no comments. */
async function talkVersion({ database, board }: Scene): Promise<number> {
  const { version } = await database
    .selectFrom('comment_thread')
    .select(({ fn }) => fn.max('version').as('version'))
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  return version;
}

/** The server tells two quick changes in one message, so the first one would only sometimes arrive. */
async function untilTalkIsKnown(scene: Scene, before: number): Promise<void> {
  const version = await talkVersion(scene);
  if (version === before) return;
  await vi.waitUntil(() => scene.observers.every((each) => each.knowsTalk(version)), 10_000);
}

/**
 * Keeps a round that is only announced from beginning. Otherwise it would depend on the speed of the
 * machine what is still allowed while people ask for everything.
 */
async function holdNextRound(scene: Scene): Promise<void> {
  const { rows: held } = await sql`
    update round set starts_at = now() + interval '1 hour'
    where starts_at > now() and starts_at < now() + interval '30 minutes' returning id
  `.execute(scene.database);
  if (held.length > 0) {
    await scene.countWorkshopChange();
    // Until then, the instances would go quiet at the time they have been told first.
    await scene.untilWorkshopIsKnown();
  }
  const { rows: begun } = await sql`
    select from round where id <> ${scene.round} and shown_at is null and starts_at <= now()
  `.execute(scene.database);
  if (begun.length > 0) throw new Error('The next round has begun before it was held');
}

/** One person after the other, so that the same happens every time. Only plain reads run together. */
export async function readInTurns(scene: Scene): Promise<void> {
  scene.changeInstances();
  for (const observer of scene.observers) {
    // The metrics count connections, and the server notices their end a little later.
    await untilBundlesAreSent();
    for (const exercise of everythingElse) {
      const talked = await talkVersion(scene);
      await exercise(observer, scene);
      await holdNextRound(scene);
      await untilTalkIsKnown(scene, talked);
    }
    await Promise.all([...plainReads].map((exercise) => exercise(observer, scene)));
    observer.closeOthers();
  }
}

/**
 * Everybody reads while Incognito goes on after the reveal. This would take longer than it lasts, so the
 * notes count as just shown before every question. Live connections keep their own time, so nobody uses
 * them here.
 */
export async function readBeforeTheEnd(scene: Scene): Promise<void> {
  const { database, observers, round } = scene;
  const isPast = async (milliseconds: number): Promise<boolean> => {
    const { rows } = await sql`
      select from round
      where id = ${round} and shown_at <= now() - ${milliseconds} * interval '1 millisecond'
    `.execute(database);
    return rows.length === 1;
  };
  await vi.waitUntil(() => isPast(0), 10_000);
  for (const observer of observers) {
    for (const read of plainReads) {
      await sql`update round set shown_at = now() where id = ${round}`.execute(database);
      await read(observer, scene);
      if (await isPast(readingMs)) throw new Error('Incognito has ended during a question');
    }
  }
}

/**
 * A server compares the workshop with the clock only now and then. Until then, whoever arrives would
 * still hear of the mode that has just ended.
 */
export async function untilEverybodyKnowsTheEnd(scene: Scene): Promise<void> {
  await scene.untilIncognitoEnds();
  await vi.waitUntil(() => scene.observers.every((each) => each.knowsTheEnd()), 10_000);
}

/** Whatever nobody has asked for comes in bundles. */
async function untilBundlesAreSent(milliseconds = bundledMs): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

/** What everybody gets because of one step, and if they come or change something right after it. */
export async function hearOneStep(
  scene: Scene,
  step: () => Promise<void>,
): Promise<readonly Heard[]> {
  const { entries, hidden_results: hiddenResults } = channels.messages;
  await scene.untilWorkshopIsKnown();
  await untilBundlesAreSent(slowestBundleMs);
  const from = Date.now();
  await step();
  for (const observer of scene.observers) {
    for (const exercise of [entries, hiddenResults]) {
      if (typeof exercise === 'function') await exercise(observer, scene);
    }
  }
  // An answer that comes in between puts the list off, and an earlier end would cut it off by chance.
  await vi.waitUntil(() => scene.observers.every((each) => each.knowsOwnNotes()), 10_000);
  await untilBundlesAreSent();
  for (const observer of scene.observers) observer.closeOthers();
  return scene.heardSince(from);
}

/** Signing out comes last, because nobody could ask for anything afterwards. */
export async function endEverything(scene: Scene): Promise<void> {
  const endings = everyChannel.filter(([, channel]) => isAtTheEnd(channel));
  const signingOut = ([name]: [string, Channel]): number => Number(name.includes('/auth/'));
  for (const [, ending] of endings.toSorted((a, b) => signingOut(a) - signingOut(b))) {
    if (!isAtTheEnd(ending)) continue;
    await Promise.all(scene.observers.map((observer) => ending.atTheEnd(observer, scene)));
  }
}

/** Writes, changes, moves, deletes and writes again. Answers with the notes. */
export async function writeHidden(
  scene: Scene,
  round: HiddenRound,
  text: string,
  watch: (step: () => Promise<void>) => Promise<void>,
): Promise<readonly Id[]> {
  const writer = await scene.startRound(round);
  const [note, last] = [writer.newNote(place), writer.newNote(place)];
  for (const step of [
    () => note.write(text),
    () => note.write(`${text}\n${text}`),
    () => note.move(elsewhere),
    () => note.delete(),
    () => last.write(text),
  ]) {
    await watch(step);
  }
  return [note.id, last.id];
}

/** Two at a time, so that a case also ends in time on a busy machine. */
export const askingPairs = [
  // The owner, who also moderates and administers, and an administrator.
  { who: 'the administration', readers: ['mira', 'jonas'] },
  { who: 'a guest and a visitor', readers: ['guest', 'emil'] },
] as const;
