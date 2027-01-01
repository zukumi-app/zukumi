import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { limits, type Id, type Right, type TeamRole } from '@zukumi/model';
import type { EntrySeen, Project, ProjectAccess, ProjectChange } from '@zukumi/model/service';
import { raiseAccessVersions } from '../access/access-versions.ts';
import { requireAllowedDomain } from '../access/allowed-domains.ts';
import { requireSeenEntry } from '../access/seen-entry.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { DATABASE } from '../tokens.ts';
import { TeamChange, type TeamAction } from './team-change.ts';
import { Inject } from '../inject.ts';

interface EntryChange {
  readonly account: Id;
  /** `null` removes the entry. */
  readonly right: Right | null;
  readonly seen: EntrySeen;
}

/** Projects bundle boards of a team. There is only one level. */
@Injectable()
export class Projects {
  private readonly database: Database;
  private readonly changes: TeamChange;
  private readonly audit: AuditLog;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(TeamChange) changes: TeamChange,
    @Inject(AuditLog) audit: AuditLog,
  ) {
    this.database = database;
    this.changes = changes;
    this.audit = audit;
  }

  async list(session: Session, team: Id): Promise<Project[]> {
    await this.changes.requireInsider(session, team);
    return this.database
      .selectFrom('project')
      .select(['id', 'name'])
      .where('team_id', '=', team)
      .orderBy(inNameOrder('name'))
      .orderBy('id')
      .execute();
  }

  async create(session: Session, team: Id, { name }: ProjectChange): Promise<Project> {
    const project = { id: randomUUID(), name };
    await this.changes.run(session, team, 'work', async (transaction) => {
      await requireRoom(transaction, team);
      await transaction
        .insertInto('project')
        .values({ ...project, team_id: team })
        .execute();
    });
    return project;
  }

  async rename(session: Session, project: Id, { name }: ProjectChange): Promise<Project> {
    await this.change(session, project, 'work', async (transaction) => {
      await transaction.updateTable('project').set({ name }).where('id', '=', project).execute();
    });
    return { id: project, name };
  }

  /** Its boards stay in the team. Entries go with the project, also those that limit somebody. */
  async delete(session: Session, project: Id): Promise<void> {
    await this.change(session, project, 'manage', async (transaction, team) => {
      await raiseAccessVersions(transaction, (board) => board('project_id', '=', project));
      await transaction.deleteFrom('project').where('id', '=', project).execute();
      await this.audit.record(transaction, {
        actor: session.person.id,
        action: 'project.deleted',
        target: { type: 'project', id: project },
        before: { type: 'team', id: team },
      });
    });
  }

  async access(session: Session, project: Id): Promise<ProjectAccess> {
    await this.changes.require(session, await this.teamOf(project), 'manage');
    const rows = await this.database
      .selectFrom('project_access as entry')
      .innerJoin('account', 'account.id', 'entry.account_id')
      .select([
        'account.id',
        'account.display_name as name',
        'account.color',
        shownPicture('account.id').as('picture'),
        'entry.access_right as right',
      ])
      .where('entry.project_id', '=', project)
      .orderBy(inNameOrder('account.display_name'))
      .orderBy('account.id')
      .execute();
    return {
      entries: rows.map(({ right, ...account }) => ({ person: accountRef(account), right })),
    };
  }

  /** Refused if the account has another entry by now than the person saw. */
  async setAccess(
    session: Session,
    project: Id,
    { account, right, seen }: EntryChange,
  ): Promise<void> {
    await this.change(session, project, 'manage', async (transaction, team) => {
      const before = await transaction
        .selectFrom('project_access')
        .select('access_right as right')
        .where('project_id', '=', project)
        .where('account_id', '=', account)
        .executeTakeFirst();
      const known = before?.right ?? null;
      requireSeenEntry(seen, known, right);
      if (known === null && right === null) throw new ProblemException('not_found');
      if (known === right) return;
      if (right === null) {
        if (known === 'none') await requireAllowedDomain(transaction, account);
        await removeEntry(transaction, project, account);
      } else {
        const teamRole = await requireAccountWithoutRole(transaction, session, team, account);
        const hadAccess = hasAccessBy(known, teamRole);
        if (right !== 'none' && !hadAccess) await requireAllowedDomain(transaction, account);
        await putEntry(transaction, project, account, right);
      }
      await raiseAccessVersions(transaction, (board) => board('project_id', '=', project));
      await this.audit.record(transaction, {
        actor: session.person.id,
        action: 'project.access_changed',
        target: { type: 'project', id: project },
        before: { person: account, value: known },
        after: { person: account, value: right },
      });
    });
  }

  private async change(
    session: Session,
    project: Id,
    action: TeamAction,
    write: (transaction: DatabaseTransaction, team: Id) => Promise<void>,
  ): Promise<void> {
    const team = await this.teamOf(project);
    await this.changes.run(session, team, action, async (transaction) => {
      // It may have been deleted before the lock. A project never changes its team.
      await this.teamOf(project, transaction);
      await write(transaction, team);
    });
  }

  private async teamOf(project: Id, database: Database = this.database): Promise<Id> {
    const found = await database
      .selectFrom('project')
      .select('team_id as team')
      .where('id', '=', project)
      .executeTakeFirst();
    if (found === undefined) throw new ProblemException('not_found');
    return found.team;
  }
}

/** Counts under the lock of the team, so that requests at the same time cannot exceed the limit. */
async function requireRoom(transaction: Database, team: Id): Promise<void> {
  const { count } = await transaction
    .selectFrom('project')
    .select((builder) => builder.fn.countAll<number>().as('count'))
    .where('team_id', '=', team)
    .executeTakeFirstOrThrow();
  if (count >= limits.projectsPerTeam) throw new ProblemException('quota_exceeded');
}

/**
 * Owners and administrators have full access anyway, so an entry would only pretend something. Returns
 * the role in the team.
 */
async function requireAccountWithoutRole(
  transaction: Database,
  { organization }: Session,
  team: Id,
  account: Id,
): Promise<TeamRole | null> {
  const found = await transaction
    .selectFrom('account')
    .leftJoin('team_member as member', (join) =>
      join.onRef('member.account_id', '=', 'account.id').on('member.team_id', '=', team),
    )
    .select(['account.role', 'member.role as teamRole'])
    .where('account.id', '=', account)
    .where('account.organization_id', '=', organization)
    .executeTakeFirst();
  if (found === undefined) throw new ProblemException('not_found');
  const roles = [found.role, found.teamRole];
  if (roles.includes('owner') || roles.includes('admin')) {
    throw new ProblemException('invalid_request');
  }
  return found.teamRole;
}

/** An own entry counts before the role in the team. */
function hasAccessBy(entry: Right | null, teamRole: TeamRole | null): boolean {
  return entry === null ? teamRole === 'member' : entry !== 'none';
}

async function removeEntry(
  transaction: DatabaseTransaction,
  project: Id,
  account: Id,
): Promise<void> {
  await transaction
    .deleteFrom('project_access')
    .where('project_id', '=', project)
    .where('account_id', '=', account)
    .execute();
}

async function putEntry(
  transaction: DatabaseTransaction,
  project: Id,
  account: Id,
  right: Right,
): Promise<void> {
  await transaction
    .insertInto('project_access')
    .values({ project_id: project, account_id: account, access_right: right })
    .onConflict((conflict) =>
      conflict.columns(['project_id', 'account_id']).doUpdateSet({ access_right: right }),
    )
    .execute();
}
