import { Inject, Injectable } from '@nestjs/common';
import type { AuditedName, Id } from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import type { Database } from '../database/database.ts';
import { DATABASE } from '../tokens.ts';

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
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BoardAccess) private readonly access: BoardAccess,
  ) {}

  /** Teams, projects, boards and links. Whatever is gone is missing in the answer. */
  async of(reader: Id, things: readonly RecordedThing[]): Promise<Map<Id, AuditedName>> {
    const idsOf = (type: string): Id[] => [
      ...new Set(things.flatMap(({ type: own, id }) => (own === type && id !== null ? [id] : []))),
    ];
    const [teams, projects, boards, links] = await Promise.all([
      this.namesIn('team', idsOf('team')),
      this.namesIn('project', idsOf('project')),
      this.boards(idsOf('board')),
      this.boardsOfLinks(idsOf('link')),
    ]);
    return new Map([
      ...[...teams, ...projects].map(
        ({ id, name }) => [id, { name, isPersonalBoard: false }] as const,
      ),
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

  private async namesIn(
    table: 'team' | 'project',
    ids: readonly Id[],
  ): Promise<{ id: Id; name: string }[]> {
    if (ids.length === 0) return [];
    return this.database.selectFrom(table).select(['id', 'name']).where('id', 'in', ids).execute();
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
