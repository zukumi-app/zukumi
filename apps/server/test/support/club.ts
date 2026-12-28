import { randomUUID } from 'node:crypto';
import { rightSchema, type Id, type Right } from '@zukumi/model';
import { boardDetailsSchema } from '@zukumi/model/service';
import type { Parts, Place } from './board-preparations.ts';
import { idIn, type Client } from './client.ts';
import { accountOf, type Person, type TestServer } from './server.ts';

const minute = 60_000;

export type Standing =
  | 'none'
  | 'view'
  | 'comment'
  | 'edit'
  | 'full'
  /** A guest of the organization who may edit. */
  | 'guest'
  /** The administration outside of the team, before and after giving a reason. */
  | 'before'
  | 'visit';

export const withRights = ['view', 'comment', 'edit', 'full', 'guest'] as const;

export interface Demand {
  /** The lowest right that is enough. */
  readonly needs: Exclude<Right, 'none'>;
  /** Refused although the right to edit would be enough. */
  readonly notFor?: readonly ('guest' | 'visit')[];
}

/** What the table of the requirement says. Guests and visitors may edit unless something else is said. */
export function isAllowed(
  standing: (typeof withRights)[number] | 'visit',
  { needs, notFor = [] }: Demand,
): boolean {
  const isSpecial = standing === 'guest' || standing === 'visit';
  if (isSpecial && notFor.includes(standing)) return false;
  const { options } = rightSchema;
  return options.indexOf(isSpecial ? 'edit' : standing) >= options.indexOf(needs);
}

type People = Readonly<Record<Exclude<Person, 'jonas'>, Client>>;

/** Who stands for this on a board of the team. */
function personFor(standing: Standing): keyof People {
  if (standing === 'before' || standing === 'visit') return 'mira';
  return standing === 'guest' ? 'lotte' : 'emil';
}

/** A team of Aylin with Emil as a member. Lotte is a guest of the organization and Mira owns it. */
export class Club {
  private readonly server: TestServer;
  private people: People;
  readonly team: Id;
  readonly project: Id;

  private constructor(server: TestServer, people: People, team: Id, project: Id) {
    this.server = server;
    this.people = people;
    this.team = team;
    this.project = project;
  }

  static async found(server: TestServer): Promise<Club> {
    const people = await signInAll(server);
    const { aylin } = people;
    const idOf = async (path: string, body: unknown): Promise<Id> => {
      return idIn(await aylin.request('POST', path, { body }));
    };
    const team = await idOf('/api/teams', { name: 'Club', color: 'ocean', sign: 'leaf' });
    const project = await idOf(`/api/teams/${team}/projects`, { name: 'Spring' });
    const path = `/api/teams/${team}/members/${accountOf('emil')}`;
    const { status } = await aylin.request('PUT', path, { body: { role: 'member' } });
    if (status !== 204) throw new Error(`Adding a member failed with ${String(status)}`);
    return new Club(server, people, team, project);
  }

  get owner(): Client {
    return this.people.aylin;
  }

  /** Has no access to a board unless somebody gives it. */
  get member(): Client {
    return this.people.emil;
  }

  get administration(): Client {
    return this.people.mira;
  }

  /** The clock runs ahead with every board, so that no limit is reached. Sessions end on the way. */
  async signInAgain(): Promise<void> {
    this.people = await signInAll(this.server);
  }

  /** A board of the team that gives its members nothing by itself. */
  async createBoard(): Promise<Id> {
    const { body } = await this.owner.request('POST', '/api/boards', {
      headers: { 'idempotency-key': randomUUID() },
      body: {
        ...{ name: 'Plans', language: 'en' },
        place: { type: 'team', team: this.team, project: null },
      },
    });
    const { id } = boardDetailsSchema.parse(body);
    await this.owner.request('PATCH', `/api/boards/${id}/access`, {
      body: { memberDefault: 'none' },
    });
    return id;
  }

  async giveReason(board: Id): Promise<void> {
    const { status } = await this.administration.request('POST', `/api/boards/${board}/reason`, {
      body: { reason: 'security' },
    });
    if (status !== 204) throw new Error(`The reason was refused with ${String(status)}`);
  }

  /** A new board on which somebody stands as asked for, once everything is prepared. */
  async placeFor(
    standing: Standing,
    prepare: (place: Place) => Promise<Parts> = () => Promise.resolve({}),
  ): Promise<{ place: Place; parts: Parts }> {
    const { server, owner, team, project, people } = this;
    const board = await this.createBoard();
    const person = personFor(standing);
    const place = { server, owner, board, project, team, asker: people[person] };
    if (person === 'mira') await this.giveReason(board);
    else await owner.share(board, accountOf(person), 'comment');
    const parts = await prepare(place);
    if (standing === 'before') {
      await server.database.deleteFrom('admin_visit').where('board_id', '=', board).execute();
    } else if (standing === 'none') {
      await owner.request('DELETE', `/api/boards/${board}/access/${accountOf(person)}`);
    } else if (standing !== 'visit') {
      await owner.share(board, accountOf(person), standing === 'guest' ? 'edit' : standing);
    }
    // Long enough for the owner to count as away, so that others may moderate.
    server.advanceTime(3 * minute);
    return { place, parts };
  }
}

async function signInAll(server: TestServer): Promise<People> {
  const [aylin, emil, lotte, mira] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('lotte'),
    server.signIn('mira'),
  ]);
  return { aylin, emil, lotte, mira };
}
