import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { AuditedName, TeamLook } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import type { Database } from '../database/database.ts';
import { chosenLook } from '../teams/team-look.ts';
import { DATABASE } from '../tokens.ts';
import { Inject } from '../inject.ts';

export interface RecordedThing {
  readonly type: string;
  readonly id: Id | null;
}

interface BoardOfThing {
  /** The board itself or a link to it. */
  readonly id: Id;
  readonly board: Id;
  readonly name: string;
  readonly owner: Id | null;
}

/** Says what the ids in the audit log stand for now. The log itself never contains names. */
@Injectable()
export class AuditNames {
  private readonly database: Database;
  private readonly access: BoardAccess;

  constructor(@Inject(DATABASE) database: Database, @Inject(BoardAccess) access: BoardAccess) {
    this.database = database;
    this.access = access;
  }

  /** Teams, projects, boards and links. Whatever is gone is missing in the answer. */
  async of(reader: Id, things: readonly RecordedThing[]): Promise<Map<Id, AuditedName>> {
    const idsOf = (type: string): Id[] => [
      ...new Set(things.flatMap(({ type: own, id }) => (own === type && id !== null ? [id] : []))),
    ];
    const [teams, projects, boards, links] = await Promise.all([
      this.teams(idsOf('team')),
      this.projects(idsOf('project')),
      this.boards(idsOf('board')),
      this.boardsOfLinks(idsOf('link')),
    ]);
    return new Map<Id, AuditedName>([
      ...teams.map((team) => [team.id, { name: team.name, isPersonalBoard: false, team }] as const),
      ...projects.map(({ id, name }) => [id, { name, isPersonalBoard: false }] as const),
      ...(await this.asSeenBy(reader, [...boards, ...links])),
    ]);
  }

  /** The administration knows the boards of teams, but not the personal ones of others. */
  private async asSeenBy(
    reader: Id,
    found: readonly BoardOfThing[],
  ): Promise<(readonly [Id, AuditedName])[]> {
    const personal = found.filter(({ owner }) => owner !== null).map(({ board }) => board);
    const rights = await this.access.rightsOn([...new Set(personal)], reader);
    return found.map(({ id, board, name, owner }) => {
      const isPersonalBoard = owner !== null;
      const maySee = !isPersonalBoard || (rights.get(board)?.right ?? 'none') !== 'none';
      return [id, { name: maySee ? name : null, isPersonalBoard }];
    });
  }

  private async teams(ids: readonly Id[]): Promise<TeamLook[]> {
    if (ids.length === 0) return [];
    const rows = await this.database
      .selectFrom('team')
      .leftJoin('team_logo as logo', 'logo.team_id', 'team.id')
      .select(['team.id', 'team.name', 'team.color', 'team.sign', 'team.icon', 'logo.id as logo'])
      .where('team.id', 'in', ids)
      .execute();
    return rows.map(({ icon, logo, ...team }) => ({ ...team, ...chosenLook({ icon, logo }) }));
  }

  private async projects(ids: readonly Id[]): Promise<{ id: Id; name: string }[]> {
    if (ids.length === 0) return [];
    return this.database
      .selectFrom('project')
      .select(['id', 'name'])
      .where('id', 'in', ids)
      .execute();
  }

  private async boards(ids: readonly Id[]): Promise<BoardOfThing[]> {
    if (ids.length === 0) return [];
    return this.database
      .selectFrom('board')
      .select(['id', 'id as board', 'name', 'owner_id as owner'])
      .where('id', 'in', ids)
      .execute();
  }

  private async boardsOfLinks(ids: readonly Id[]): Promise<BoardOfThing[]> {
    if (ids.length === 0) return [];
    return this.database
      .selectFrom('share_link as link')
      .innerJoin('board', 'board.id', 'link.board_id')
      .select(['link.id', 'board.id as board', 'board.name', 'board.owner_id as owner'])
      .where('link.id', 'in', ids)
      .execute();
  }
}
