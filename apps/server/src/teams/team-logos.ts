import type { Readable } from 'node:stream';
import { Injectable } from '@nestjs/common';
import { limits, type Id } from '@zukumi/model';
import type { Team } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { isAdministrator } from '../identity/roles.ts';
import type { Session } from '../identity/sessions.ts';
import type { ImageType } from '../media/image-cleaner.ts';
import { Media } from '../media/media.ts';
import { DATABASE } from '../tokens.ts';
import { TeamChange } from './team-change.ts';
import { Teams } from './teams.ts';
import { needsOf } from '../needs.ts';

interface TeamLogosNeeds {
  readonly database: Database;
  readonly access: BoardAccess;
  readonly media: Media;
  readonly changes: TeamChange;
  readonly teams: Teams;
}
export const teamLogosNeeds = needsOf<TeamLogosNeeds>('TeamLogos', {
  database: DATABASE,
  access: BoardAccess,
  media: Media,
  changes: TeamChange,
  teams: Teams,
});

/** Pictures that teams have in place of a sign. Whoever manages the team chooses. */
@Injectable()
export class TeamLogos {
  private readonly database: Database;
  private readonly access: BoardAccess;
  private readonly media: Media;
  private readonly changes: TeamChange;
  private readonly teams: Teams;

  constructor(
    @teamLogosNeeds.injected { database, access, media, changes, teams }: TeamLogosNeeds,
  ) {
    this.database = database;
    this.access = access;
    this.media = media;
    this.changes = changes;
    this.teams = teams;
  }

  /** Replaces the logo there is. Its file goes with it. */
  async put(session: Session, team: Id, body: Readable): Promise<Team> {
    // Before anything is read, because everything read stays in memory for a while.
    await this.changes.require(session, team, 'manage');
    await this.media.addSquare(session, body, limits.teamLogoEdge, (picture) =>
      this.changes.run(session, team, 'manage', async (transaction) => {
        const { id, type, bytes, checksum } = picture;
        await transaction.deleteFrom('team_logo').where('team_id', '=', team).execute();
        await transaction
          .insertInto('team_logo')
          .values({ id, team_id: team, type, bytes: bytes.length, sha256: checksum })
          .execute();
      }),
    );
    return this.teams.find(session, team);
  }

  async remove(session: Session, team: Id): Promise<Team> {
    await this.changes.run(session, team, 'manage', async (transaction) => {
      await transaction.deleteFrom('team_logo').where('team_id', '=', team).execute();
    });
    return this.teams.find(session, team);
  }

  /** For everybody who meets the team: its members, the administration, and readers of its boards. */
  async find(
    { person, organization, role }: Session,
    team: Id,
    logo: Id,
  ): Promise<{ type: ImageType; checksum: Buffer }> {
    const found = await this.database
      .selectFrom('team_logo')
      .innerJoin('team', 'team.id', 'team_logo.team_id')
      .select(['team_logo.type', 'team_logo.sha256 as checksum'])
      .where('team_logo.id', '=', logo)
      .where('team.id', '=', team)
      .where('team.organization_id', '=', organization)
      .$if(!isAdministrator(role), (query) =>
        query.where((where) =>
          where.or([
            where.exists(
              where
                .selectFrom('team_member')
                .select('team_member.team_id')
                .whereRef('team_member.team_id', '=', 'team.id')
                .where('team_member.account_id', '=', person.id),
            ),
            where.exists(
              where
                .selectFrom('board')
                .select('board.id')
                .whereRef('board.team_id', '=', 'team.id')
                .where((board) => this.access.isReadable(board, person.id)),
            ),
          ]),
        ),
      )
      .executeTakeFirst();
    if (found === undefined) throw new ProblemException('not_found');
    return found;
  }
}
