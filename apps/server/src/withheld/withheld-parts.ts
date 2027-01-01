import { Injectable } from '@nestjs/common';
import { can, type BoardObject, type Id } from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import type { Database } from '../database/database.ts';
import type { Session } from '../identity/sessions.ts';
import { DATABASE } from '../tokens.ts';
import { Moderation } from '../workshop/moderation.ts';
import {
  hidersOf,
  partsOf,
  secretPictures,
  secretPicturesOf,
  type StoredPart,
} from './withheld-store.ts';
import { Inject } from '../inject.ts';

/** Decides who may see hidden contents. */
@Injectable()
export class WithheldParts {
  private readonly database: Database;
  private readonly access: BoardAccess;
  private readonly moderation: Moderation;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Moderation) moderation: Moderation,
  ) {
    this.database = database;
    this.access = access;
    this.moderation = moderation;
  }

  /**
   * What the person has hidden, or everything with full access. Whoever may no longer moderate loses
   * it to the people with full access.
   */
  async for(
    board: Id,
    session: Session,
    database: Database = this.database,
  ): Promise<StoredPart[]> {
    const right = await this.access.rightFor(board, session.person.id, database);
    if (can(right, 'manage_access')) return partsOf(database, board);
    if (!(await this.moderation.mayModerate(board, session, database))) return [];
    const parts = await partsOf(database, board);
    return parts.filter(({ hidden_by: hider }) => hider === session.person.id);
  }

  /** Whether pictures of the objects are only part of something hidden that this person may see. */
  async knowsHiddenPicture(
    board: Id,
    session: Session,
    objects: readonly BoardObject[],
    database: Database,
  ): Promise<boolean> {
    if ((await this.for(board, session, database)).length === 0) return false;
    for (const picture of await secretPicturesOf(database, board, objects)) {
      if (!(await this.hidePicture(board, session, picture, database))) return true;
    }
    return false;
  }

  /** Whether the picture is only part of something this person may not see. */
  async hidePicture(
    board: Id,
    session: Session,
    picture: Id,
    database: Database = this.database,
  ): Promise<boolean> {
    if (!(await secretPictures(database, board)).has(picture)) return false;
    const parts = await this.for(board, session, database);
    const hiders = new Set(await hidersOf(database, board, picture));
    return !parts.some(({ hidden_by: hider }) => hiders.has(hider));
  }
}
