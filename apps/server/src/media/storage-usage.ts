import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { DATABASE } from '../tokens.ts';
import { Inject } from '../inject.ts';

export const mebibyte = 1024 * 1024;

export interface Storage {
  readonly usedBytes: number;
  readonly limitBytes: number;
}

/** Somebody can delete a board for good while a picture for it is on its way. */
function boardGone(): ProblemException {
  return new ProblemException('not_found');
}

/** How much space pictures take, and how much the administration allows. */
@Injectable()
export class StorageUsage {
  private readonly database: Database;

  constructor(@Inject(DATABASE) database: Database) {
    this.database = database;
  }

  async ofBoard(board: Id, database: Database = this.database): Promise<Storage> {
    const { used, limit } = await database
      .selectFrom('board')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .select([
        sql<number>`
          (select coalesce(sum(bytes), 0) from media where board_id = board.id)
        `.as('used'),
        'organization.board_megabytes as limit',
      ])
      .where('board.id', '=', board)
      .executeTakeFirstOrThrow(boardGone);
    return { usedBytes: used, limitBytes: limit * mebibyte };
  }

  async ofOrganization(organization: Id, database: Database = this.database): Promise<Storage> {
    const { used, limit } = await database
      .selectFrom('organization')
      .select([
        sql<number>`(
          select coalesce(sum(bytes), 0) from (
            select bytes from media join board on board.id = board_id
            where board.organization_id = organization.id
            union all
            select bytes from template_media join template on template.id = template_id
            where template.organization_id = organization.id
            union all
            select bytes from team_logo join team on team.id = team_id
            where team.organization_id = organization.id
            union all
            select bytes from account_picture join account on account.id = account_id
            where account.organization_id = organization.id
          ) as stored
        )`.as('used'),
        'organization.organization_megabytes as limit',
      ])
      .where('organization.id', '=', organization)
      .executeTakeFirstOrThrow();
    return { usedBytes: used, limitBytes: limit * mebibyte };
  }

  /** Space of the organization a board belongs to. */
  async aroundBoard(board: Id, database: Database = this.database): Promise<Storage> {
    const { organization } = await database
      .selectFrom('board')
      .select('organization_id as organization')
      .where('id', '=', board)
      .executeTakeFirstOrThrow(boardGone);
    return this.ofOrganization(organization, database);
  }
}

export function hasRoomFor(bytes: number, { usedBytes, limitBytes }: Storage): boolean {
  return usedBytes + bytes <= limitBytes;
}
