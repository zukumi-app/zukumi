import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { BoardAccess } from '../access/board-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { SettingsSeal } from '../identity/settings-seal.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { personalDataSections } from './personal-data.ts';
import type { PersonalDataSection, VisibleBoards } from './personal-data-rows.ts';
import { needsOf } from '../needs.ts';

export interface PersonalDataFile {
  readonly format: 'zukumi-personal-data';
  readonly version: 1;
  readonly createdAt: string;
  readonly data: Readonly<Record<string, unknown>>;
  /**
   * What is missing about boards and projects the person may not look at, and whom to ask for it. The
   * same for everybody, so that it tells nothing.
   */
  readonly withoutAccess: { readonly missing: readonly string[]; readonly askAt: string };
  /**
   * Sections without what is hidden on a board, and when it appears in them. The same for everybody,
   * so that it does not tell whether there is anything.
   */
  readonly whileHidden: { readonly missingIn: readonly string[]; readonly availableOnce: string };
  /** Kinds of data that only the person gets, and the address where they get them. */
  readonly withheld?: { readonly sections: readonly string[]; readonly availableAt: string };
}

/** Address of the complete file, for the person themself. */
export const ownDataPath = '/api/me/data';

interface PersonalDataExportNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly audit: AuditLog;
  readonly access: BoardAccess;
  readonly seal: SettingsSeal;
}
export const personalDataExportNeeds = needsOf<PersonalDataExportNeeds>('PersonalDataExport', {
  database: DATABASE,
  clock: CLOCK,
  audit: AuditLog,
  access: BoardAccess,
  seal: SettingsSeal,
});

/** Everything that is stored about a person, as a file. */
@Injectable()
export class PersonalDataExport {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly audit: AuditLog;
  private readonly access: BoardAccess;
  private readonly seal: SettingsSeal;

  constructor(
    @personalDataExportNeeds.injected
    { database, clock, audit, access, seal }: PersonalDataExportNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.audit = audit;
    this.access = access;
    this.seal = seal;
  }

  forPerson(person: Id): Promise<PersonalDataFile> {
    return this.collect(person, personalDataSections);
  }

  /** Leaves out what the administration must not see, and says so. */
  async forAdministration(
    { person, organization }: Session,
    account: Id,
  ): Promise<PersonalDataFile> {
    await this.database.transaction().execute(async (transaction) => {
      const found = await transaction
        .selectFrom('account')
        .select('id')
        .where('id', '=', account)
        .where('organization_id', '=', organization)
        .executeTakeFirst();
      if (found === undefined) throw new ProblemException('not_found');
      await this.audit.record(transaction, {
        actor: person.id,
        action: 'account.data_exported',
        target: { type: 'account', id: account },
      });
    });
    const file = await this.collect(
      account,
      personalDataSections.filter(({ isPrivate }) => !isPrivate),
    );
    const withheld = personalDataSections.filter(({ isPrivate }) => isPrivate);
    return {
      ...file,
      withheld: { sections: withheld.map(({ name }) => name), availableAt: ownDataPath },
    };
  }

  /** All sections show the same moment. */
  private async collect(
    person: Id,
    sections: readonly PersonalDataSection[],
  ): Promise<PersonalDataFile> {
    // Whoever may bring a board back sees it in the trash as well.
    const isVisible: VisibleBoards = (board) =>
      board.or([this.access.isReadable(board, person), this.access.isRestorable(board, person)]);
    const data = await this.database
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute(async (transaction) => {
        const collected: Record<string, unknown> = {};
        for (const section of sections) {
          collected[section.name] = await section.read(transaction, person, isVisible, this.seal);
        }
        return collected;
      });
    return {
      format: 'zukumi-personal-data',
      version: 1,
      createdAt: this.clock.now().toISOString(),
      data,
      withoutAccess: {
        missing: [
          ...['boardNames', 'projectNames', 'noteTexts'],
          ...['accessRequestAnswers', 'accessRequestNotifications'],
        ],
        askAt: 'administration',
      },
      whileHidden: {
        missingIn: ['writtenNotes', 'objectInfo', 'assignments'],
        availableOnce: 'shown',
      },
    };
  }
}
