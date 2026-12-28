import { Injectable } from '@nestjs/common';
import { isGuest, isVeiled, type Id } from '@zukumi/model';
import type { AuthorDisplay, ObjectInfo } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import { knownPeople } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { refuseWhileIncognito } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { hasAuthor } from './marks.ts';
import { Inject } from '../inject.ts';

/** Who has created an object and who has changed it last, one object at a time and never as a list. */
@Injectable()
export class ObjectInfos {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
    @Inject(Documents) documents: Documents,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
  }

  /** Neither for guests nor for the administration, which only has access for a while. */
  async of(board: Id, id: Id, { person, role }: Session): Promise<ObjectInfo> {
    await this.access.requireLasting(board, person.id, 'view');
    if (isGuest(role)) throw new ProblemException('forbidden');
    const authorDisplay = await this.requireRecording(board);
    await refuseWhileIncognito(this.database, board, this.clock.now());
    const object = await this.documents.read(board, ({ objects }) => objects.get(id));
    if (object === undefined || isVeiled(object)) throw new ProblemException('not_found');

    const row = await this.database
      .selectFrom('object_info')
      .selectAll()
      .where('board_id', '=', board)
      .where('object_id', '=', id)
      .executeTakeFirst();
    // Otherwise one setting would tell what the other one keeps back.
    const isNamed = authorDisplay !== 'never' || !hasAuthor(object);
    if (row === undefined) return { isFromTemplate: false, created: null, changed: null };
    const ids = [row.created_by, row.changed_by].flatMap((by) => by ?? []);
    const people = await knownPeople(this.database, isNamed ? ids : [], this.clock.now());
    const stamp = (at: Date | null, by: Id | null): ObjectInfo['created'] =>
      at === null
        ? null
        : {
            at: at.toISOString(),
            by: people.get(by ?? '')?.ref ?? null,
            isGuest: isNamed && by === null,
          };
    return {
      isFromTemplate: row.is_from_template,
      created: stamp(row.created_at, row.created_by),
      changed: stamp(row.changed_at, row.changed_by),
    };
  }

  /** Says as well how the board shows its authors. */
  private async requireRecording(board: Id): Promise<AuthorDisplay> {
    const { isRecording, authorDisplay } = await this.database
      .selectFrom('board')
      .select(['records_changes as isRecording', 'author_display as authorDisplay'])
      .where('id', '=', board)
      .executeTakeFirstOrThrow();
    if (!isRecording) throw new ProblemException('not_found');
    return authorDisplay;
  }
}
