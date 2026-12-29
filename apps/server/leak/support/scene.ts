import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  emptyTextField,
  kinds,
  orderBetween,
  without,
  type Id,
  type Point,
} from '@zukumi/model';
import {
  deletedPageSchema,
  meSchema,
  readingMs,
  workshopStateSchema,
  type DeletedErase,
} from '@zukumi/model/service';
import { textUpdateFrom } from '@zukumi/model/text';
import { sql } from 'kysely';
import { inject } from 'vitest';
import { createClock } from '../../src/clock.ts';
import { connect, type Database } from '../../src/database/database.ts';
import { indexMissing } from '../../src/search/index-boards.ts';
import { newNote, richText, transaction } from '../../test/support/changes.ts';
import type { Client } from '../../test/support/client.ts';
import { createLink, joinedGuest } from '../../test/support/guests.ts';
import { askThread, saying } from '../../test/support/talk.ts';
import { Processes, type ServerProcess } from '../../test/support/processes.ts';
import { accountOf, createDemoDatabase, signIn, type Person } from '../../test/support/server.ts';
import { BusMonitor } from './bus-monitor.ts';
import { Observer } from './observer.ts';
import {
  boardName,
  createTeam,
  createTeamBoard,
  givePicture,
  giveReason,
  keepVersion,
  recordChanges,
  startVote,
  uploadLogo,
  uploadPicture,
} from './scene-setup.ts';
import type { Heard } from './traces.ts';
import { Writer } from './writer.ts';

export { boardName };

export interface HiddenRound {
  readonly names: 'shown' | 'withheld' | 'anonymous';
  readonly others: 'sheets' | 'count';
  readonly where: 'board' | 'view';
}

export const area = { x: 0, y: 0, width: 1_200, height: 800 } as const;
const outside = { x: 5_000, y: 0 } as const;
/** The same in every scene, because an update contains a random number. */
const openText = textUpdateFrom(richText('Bring your own chair'), emptyTextField(randomUUID()));
export const writingPerson: Person = 'aylin';
type Reader = Person | 'guest';
const patienceMs = 15_000;

/**
 * Mira owns the organisation and personal boards, Jonas is an administrator and moderates. On the board
 * of a team, Jonas owns the team and Mira only reads along with a reason.
 */
const readers = [
  { person: 'mira', right: null, instance: 0 },
  { person: 'jonas', right: 'edit', instance: 1 },
  { person: 'lotte', right: 'edit', instance: 0 },
  { person: 'emil', right: 'view', instance: 1 },
] as const satisfies readonly { person: Person; right: string | null; instance: number }[];

interface SceneParts {
  readonly board: Id;
  /** An open note outside of the round, which everybody may read and change. */
  readonly openNote: Id;
  /** On the board since before anybody reads along, for everybody to take notes from. */
  readonly pad: Id;
  /** On the board since before the round, like the open vote. */
  readonly picture: Id;
  readonly vote: Id;
  /** Emil is a member. Only the board of a team belongs to it. */
  readonly team: Id;
  readonly project: Id;
  readonly database: Database;
  readonly processes: Processes;
  readonly instances: readonly ServerProcess[];
  readonly owner: Client;
  readonly writer: Client;
  readonly bus: BusMonitor;
}

/** A board on two real instances with one person who writes and others who read along everywhere. */
export class Scene {
  readonly observers: Observer[] = [];
  /** The one that is running or has just been revealed. */
  round: Id = randomUUID();
  /** From before the round, with the open note. */
  version: Id = randomUUID();
  /** Of the team. */
  logo: Id = randomUUID();
  /** Everything a route can name is really there, or its answer would say nothing. */
  readonly frame: Id = randomUUID();
  link: Id = randomUUID();
  /** Has come through a link of its own, and nobody else needs either of them. */
  guest: Id = randomUUID();
  readonly thread: Id = randomUUID();
  readonly comment: Id = randomUUID();
  /** Something deleted before anything was hidden, so that it can be erased for good. */
  deleted: DeletedErase = { steps: [] };
  private readonly writers: Writer[] = [];
  private lastOrder = orderBetween(null, null);

  readonly board: Id;
  readonly openNote: Id;
  readonly pad: Id;
  readonly picture: Id;
  readonly vote: Id;
  readonly team: Id;
  readonly project: Id;
  readonly database: Database;
  private readonly processes: Processes;
  private readonly instances: readonly ServerProcess[];
  readonly owner: Client;
  private readonly writer: Client;
  private readonly bus: BusMonitor;

  private constructor(parts: SceneParts) {
    this.board = parts.board;
    this.openNote = parts.openNote;
    this.pad = parts.pad;
    this.picture = parts.picture;
    this.vote = parts.vote;
    this.team = parts.team;
    this.project = parts.project;
    this.database = parts.database;
    this.processes = parts.processes;
    this.instances = parts.instances;
    this.owner = parts.owner;
    this.writer = parts.writer;
    this.bus = parts.bus;
  }

  /** Without names, everybody reads along. */
  static async create(
    only: readonly Reader[] = [...readers.map(({ person }) => person), 'guest'],
    place: 'personal' | 'team' = 'personal',
  ): Promise<Scene> {
    const databaseUrl = await createDemoDatabase();
    const database = connect(databaseUrl);
    await givePicture(database, accountOf(writingPerson));
    const processes = await Processes.create();
    const instances = await Promise.all([
      processes.startServer(databaseUrl),
      processes.startServer(databaseUrl),
    ]);
    const urlOf = (instance: number): string => instances[instance]?.url ?? '';
    const owner = await signIn(urlOf(0), place === 'team' ? 'jonas' : 'mira');
    const { team, project } = await createTeam(owner);
    const board =
      place === 'team'
        ? await createTeamBoard(owner, team, project)
        : await owner.createBoard(boardName);
    await recordChanges(owner, board);
    const bus = await BusMonitor.listen(inject('busUrl'), board);
    const writer = await signIn(urlOf(1), writingPerson);
    await owner.share(board, accountOf(writingPerson), 'edit');
    const scene = new Scene({
      ...{ board, openNote: randomUUID(), pad: randomUUID() },
      ...{ picture: await uploadPicture(owner, board), vote: await startVote(owner, board) },
      ...{ team, project, database, processes, instances },
      ...{ owner, writer, bus },
    });
    await scene.admit(only, place);
    scene.logo = await uploadLogo(owner, team);
    await scene.prepareBoard();
    await scene.prepareSharing(urlOf(1));
    scene.version = await keepVersion(owner, board);
    await scene.listenEverywhere();
    return scene;
  }

  /** Everybody who reads along gets the right they need. */
  private async admit(only: readonly Reader[], place: 'personal' | 'team'): Promise<void> {
    const { owner, board } = this;
    const urlOf = (instance: number): string => this.instances[instance]?.url ?? '';
    for (const { person, right, instance } of readers) {
      if (!only.includes(person)) continue;
      if (right !== null) await owner.share(board, accountOf(person), right);
      const client = await signIn(urlOf(instance), person);
      if (place === 'team' && person === 'mira') await giveReason(client, board);
      this.observers.push(new Observer(person, client, board));
    }
    if (only.includes('guest')) {
      const { token } = await createLink(owner, board);
      this.observers.push(new Observer('guest', await joinedGuest(urlOf(1), token), board));
    }
  }

  /** On both instances, because some things may be told only where the writing person is connected. */
  private async listenEverywhere(): Promise<void> {
    let turns = this.instances.length;
    while (turns > 0) {
      for (const observer of this.observers) await observer.connect(await this.stand());
      this.changeInstances();
      turns -= 1;
    }
    for (const observer of this.observers) observer.keepConnections();
  }

  /** Everybody uses the other instance from now on. Requests are also limited for each instance. */
  changeInstances(): void {
    const urls = this.instances.map(({ url }) => url);
    for (const { client } of this.observers) {
      client.url = urls.find((url) => url !== client.url) ?? client.url;
    }
  }

  /** Everything anybody but the writing person has received, and what the instances have written. */
  get heard(): Heard[] {
    const logs = this.instances.flatMap(({ lines }) =>
      lines.map((text) => ({ at: 0, channel: 'log', text })),
    );
    const received = this.observers.flatMap(({ name, heard }) =>
      heard.map((each) => ({ ...each, channel: `${name}: ${each.channel}` })),
    );
    return [...received, ...this.bus.heard, ...logs];
  }

  heardSince(moment: number): Heard[] {
    return this.heard.filter(({ at }) => at >= moment);
  }

  async stand(): Promise<{ epoch: Id; seq: number }> {
    return this.database
      .selectFrom('board')
      .select(['epoch', 'seq'])
      .where('id', '=', this.board)
      .executeTakeFirstOrThrow();
  }

  /** Starts a round and skips the time for which it is announced. */
  async startRound({ names, others, where }: HiddenRound): Promise<Writer> {
    const look = names === 'anonymous' ? { format: 'normal', scale: 1, color: 'straw' } : null;
    const { status, body } = await this.owner.request('POST', `/api/boards/${this.board}/rounds`, {
      body: {
        area: where === 'board' ? { type: 'board' } : { type: 'view', rect: area },
        ...{ durationMs: null, names, others, look, center: { x: 600, y: 400 } },
      },
    });
    if (status !== 201) throw new Error(`The round did not start: ${String(status)}`);
    const { round } = workshopStateSchema.parse(body);
    if (round === null) throw new Error('The workshop does not know the round');
    this.round = round.id;
    await sql`update round set starts_at = now() - interval '1 second'`.execute(this.database);
    await this.countWorkshopChange();
    // An instance reports about the round as soon as it hides everything. Ordinarily it knows of the
    // start seconds before, but here the start has been moved.
    await this.until('Not every instance knew the round in time', () =>
      this.observers.every((observer) => observer.knowsRound(round.id)),
    );
    await this.untilWorkshopIsKnown();
    const writer = await Writer.join(this.writer, this.board, round.id);
    this.writers.push(writer);
    return writer;
  }

  /** For notes on layers of their own. The server would put equal ones in order by chance. */
  nextOrder(): string {
    this.lastOrder = orderBetween(this.lastOrder, null);
    return this.lastOrder;
  }

  /** Whoever has started the round goes on somewhere on the board. */
  async moveModerator(at: Point): Promise<void> {
    const moderating = await Writer.join(this.owner, this.board, this.round);
    this.writers.push(moderating);
    moderating.act(at, this.openNote);
  }

  /**
   * Ends the round and resolves when the notes are saved, with the time from which they are shown. The
   * owner can do it while reading along, so that the answer is among what everybody has heard.
   */
  async reveal(along?: Observer): Promise<number> {
    const route = 'POST /api/boards/:board/rounds/:round/reveal';
    const path = `/api/boards/${this.board}/rounds/${this.round}/reveal`;
    let status: string | undefined;
    if (along === undefined) {
      status = String((await this.owner.request('POST', path)).status);
    } else {
      await along.ask(route, path);
      status = along.heard.findLast(({ channel }) => channel === route)?.text.slice(0, 3);
    }
    if (status !== '200') throw new Error(`The round was not revealed: ${String(status)}`);
    for (;;) {
      const { rows: revealed } = await sql<{ shown_at: Date }>`
        select shown_at from round where shown_at is not null
      `.execute(this.database);
      const [round] = revealed;
      if (round !== undefined) return round.shown_at.getTime();
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    }
  }

  /**
   * Keeps a round that is only announced from beginning. Otherwise it would depend on the speed of the
   * machine what is still allowed while people ask for everything.
   */
  async holdNextRound(): Promise<void> {
    await sql`
      update round set starts_at = now() + interval '1 hour' where starts_at > now()
    `.execute(this.database);
  }

  /** Asking for everything has started another round. Resolves when that one is over as well. */
  async endOtherRound(): Promise<void> {
    const { rows } = await sql<{ id: Id }>`
      update round set starts_at = now() - interval '1 second' where shown_at is null returning id
    `.execute(this.database);
    const [other] = rows;
    if (other === undefined) throw new Error('There is no other round');
    this.round = other.id;
    await this.countWorkshopChange();
    for (const { id } of rows) {
      const path = `/api/boards/${this.board}/rounds/${id}/reveal`;
      const { status } = await this.owner.request('POST', path);
      if (status !== 200) throw new Error(`The other round did not end: ${String(status)}`);
    }
    for (;;) {
      const { rows: open } = await sql`
        select from round where shown_at is null or shown_at > now()
      `.execute(this.database);
      if (open.length === 0) return;
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    }
  }

  /** Resolves when the time everybody has for reading is over, too. */
  async untilIncognitoEnds(): Promise<void> {
    await this.until('Incognito did not end in time', async () => {
      const { rows } = await sql`
        select from round
        where shown_at is null
          or shown_at > now() - ${readingMs + 100} * interval '1 millisecond'
      `.execute(this.database);
      return rows.length === 0;
    });
  }

  /** The regular reports about the round come seconds apart, so a fast test could miss the note. */
  async untilNotesAreCounted(count: number): Promise<void> {
    const report = `"count":${String(count)}}`;
    await this.untilEverybodyHears(
      ({ channel, text }) => channel === 'round_progress' && text.includes(report),
    );
  }

  /**
   * Waits until everybody may see the board as it is after the reveal. The search would learn of it with
   * the next snapshot of a server, which is up to a minute later.
   */
  async revealedNote(): Promise<Id> {
    const { body } = await this.owner.request('GET', `/api/boards/${this.board}/document`);
    const { objects } = boardDocumentSchema.parse(body);
    const note = objects.find(({ id, kind }) => kind === 'note' && id !== this.openNote);
    if (note === undefined) throw new Error('The round has revealed no note');
    await indexMissing(this.database, createClock());
    return note.id;
  }

  async close(): Promise<void> {
    for (const each of [...this.observers, ...this.writers]) each.close();
    this.bus.close();
    await this.processes.cleanUp();
    await this.database.destroy();
  }

  /** On every connection, otherwise news from before a step could arrive during it. */
  async untilWorkshopIsKnown(): Promise<void> {
    const { version } = await this.database
      .selectFrom('board')
      .select('workshop_version as version')
      .where('id', '=', this.board)
      .executeTakeFirstOrThrow();
    await this.until('Not everybody knew the workshop in time', () =>
      this.observers.every((observer) => observer.knowsWorkshop(version)),
    );
  }

  private untilEverybodyHears(isMeant: (each: Heard) => boolean): Promise<void> {
    return this.until('Not everybody was told in time', () =>
      this.observers.every(({ heard }) => heard.some(isMeant)),
    );
  }

  private async until(failure: string, isTrue: () => boolean | Promise<boolean>): Promise<void> {
    const endsAt = Date.now() + patienceMs;
    while (!(await isTrue())) {
      if (Date.now() > endsAt) throw new Error(failure);
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    }
  }

  private async countWorkshopChange(): Promise<void> {
    await this.database
      .updateTable('board')
      .set((builder) => ({ workshop_version: builder('workshop_version', '+', 1) }))
      .where('id', '=', this.board)
      .execute();
  }

  /** A thread of the owner, a link, and a guest who has come through another one. */
  private async prepareSharing(url: string): Promise<void> {
    const { status } = await askThread(this.owner, this.board, saying('Who brings the lamps?'), {
      id: this.thread,
      comment: this.comment,
    });
    if (status !== 201) throw new Error(`The thread did not start: ${String(status)}`);
    this.link = (await createLink(this.owner, this.board, 'view')).link.id;
    const { token } = await createLink(this.owner, this.board, 'view');
    const guest = await joinedGuest(url, token, 'Kim Feldner');
    this.guest = (await guest.get('/api/me', meSchema)).person.id;
  }

  /** Before anybody reads along, because they would hear of a person who comes only for that by chance. */
  private async prepareBoard(): Promise<void> {
    const observer = new Observer('preparation', this.owner, this.board);
    const { epoch, seq: before } = await this.stand();
    const socket = await observer.connect({ epoch, seq: before });
    const generation = this.openNote;
    const pad = { ...kinds.pad.defaults(), x: 5_000, y: 1_000, order: this.nextOrder() };
    const frameDefaults = without(kinds.frame.defaults(), 'isVeiled');
    const frame = { ...frameDefaults, x: 5_000, y: 3_000, order: this.nextOrder() };
    const thrownAway = randomUUID();
    const change = transaction(
      newNote(this.openNote, outside),
      newNote(thrownAway, { x: 5_000, y: 5_000, order: this.nextOrder() }),
      {
        ...{ op: 'text', object: this.openNote, field: 'text', generation },
        update: openText,
      },
      { op: 'create', object: this.pad, kind: 'pad', props: pad },
      { op: 'create', object: this.frame, kind: 'frame', props: frame },
    );
    const deletion = transaction({ op: 'delete', object: thrownAway });
    socket.send(JSON.stringify({ type: 'transactions', transactions: [change, deletion] }));
    await this.until('The board was not prepared in time', async () => {
      const { seq } = await this.stand();
      return seq >= before + 2;
    });
    const { items } = await observer.client.get(
      `/api/boards/${this.board}/deleted`,
      deletedPageSchema,
    );
    this.deleted = {
      steps: items.map(({ seq }) => seq),
      fingerprints: items.flatMap(({ fingerprint }) => fingerprint ?? []),
    };
    observer.close();
    await this.until('The preparation did not end in time', () =>
      this.bus.heard.some(({ text }) => text.includes('"left":["')),
    );
  }
}
