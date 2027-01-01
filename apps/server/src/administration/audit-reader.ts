import { Injectable } from '@nestjs/common';
import { idSchema, limits, type Id } from '@zukumi/model';
import type {
  AuditAction,
  AuditedName,
  AuditEvent,
  AuditReference,
  AuditValue,
  LaterAuditAction,
  Page,
  PersonRef,
  RecordedAction,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { z } from 'zod';
import type {
  EndedRights,
  RecordedLink,
  RecordedSetting,
  RecordedValue,
} from '../audit/audit-event.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Database } from '../database/database.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import { DATABASE } from '../tokens.ts';
import { AuditNames, type RecordedThing } from './audit-names.ts';
import { Inject } from '../inject.ts';

const positionSchema = z.object({ at: z.iso.datetime(), id: idSchema });

/** What tabs of an older version show for actions they do not know. */
const closestKnown = {
  'project.deleted': 'project.access_changed',
  'board.version_deleted': 'board.objects_erased',
  'board.guest_removed': 'board.access_changed',
  'board.export_changed': 'board.default_changed',
  'template.deleted': 'board.objects_erased',
  'team.rights_removed': 'team.member_changed',
} as const satisfies Record<LaterAuditAction, AuditAction>;

/** The same for actions that tabs of version 0.1.2 do not know at all. */
const closestToNewest = {
  'account.created': 'account.role_changed',
  'link.changed': 'link.created',
} as const satisfies Record<Exclude<RecordedAction, AuditAction | LaterAuditAction>, AuditAction>;

export interface AuditFilter {
  readonly action?: RecordedAction | undefined;
  readonly actor?: Id | undefined;
}

/** The audit log for the administration. Whoever reads it, appears in it. */
@Injectable()
export class AuditReader {
  private readonly database: Database;
  private readonly audit: AuditLog;
  private readonly names: AuditNames;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(AuditLog) audit: AuditLog,
    @Inject(AuditNames) names: AuditNames,
  ) {
    this.database = database;
    this.audit = audit;
    this.names = names;
  }

  /** Newest events first. */
  async read(
    reader: Id,
    filter: AuditFilter,
    cursor: string | undefined,
  ): Promise<Page<AuditEvent>> {
    const before = decodeCursor(positionSchema, cursor);
    const events = await this.database.transaction().execute(async (transaction) => {
      const rows = await rowsFor(transaction, filter, before);
      await this.audit.record(transaction, {
        actor: reader,
        action: 'audit_log.read',
        target: { type: 'audit_log', id: null },
      });
      return rows;
    });
    const people = await this.peopleOf(
      events.flatMap(({ actor, target, before: former, after }) => [
        actor,
        target,
        personIn(after) ?? personIn(former),
        ...[former, after].map((value) => (isReference(value) ? value.id : null)),
      ]),
    );
    const names = await this.names.of(reader, events.flatMap(thingsIn));
    return toPage(
      events,
      limits.itemsPerPage,
      (event) => describe(event, { people, names }),
      ({ at, id }) => ({ at: at.toISOString(), id }),
    );
  }

  /** Ids of anything else than accounts find nobody. */
  private async peopleOf(ids: readonly (Id | null)[]): Promise<Map<Id, PersonRef>> {
    const known = [...new Set(ids.filter((id) => id !== null))];
    if (known.length === 0) return new Map();
    const rows = await this.database
      .selectFrom('account')
      .select(['id', 'display_name as name', 'color', shownPicture('account.id').as('picture')])
      .where('id', 'in', known)
      .execute();
    return new Map(rows.map((account) => [account.id, accountRef(account)]));
  }
}

interface AuditRow extends RecordedThings {
  readonly id: Id;
  readonly at: Date;
  readonly actor: Id | null;
  readonly action: RecordedAction;
  readonly targetType: AuditEvent['target']['type'];
}

function rowsFor(
  transaction: Database,
  { action, actor }: AuditFilter,
  before: z.infer<typeof positionSchema> | null,
): Promise<AuditRow[]> {
  return transaction
    .selectFrom('audit_event as event')
    .select([
      'id',
      'happened_at as at',
      'actor_id as actor',
      'action',
      'target_type as targetType',
      'target_id as target',
      'before',
      'after',
    ])
    .where((where) =>
      where.and([
        ...(action === undefined ? [] : [where('action', '=', action)]),
        ...(actor === undefined ? [] : [where('actor_id', '=', actor)]),
        ...(before === null
          ? []
          : [sql<boolean>`(happened_at, id) < (${before.at}::timestamptz, ${before.id}::uuid)`]),
      ]),
    )
    .orderBy('happened_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limits.itemsPerPage + 1)
    .execute();
}

/** What the ids in an entry stand for now. */
interface Known {
  readonly people: ReadonlyMap<Id, PersonRef>;
  readonly names: ReadonlyMap<Id, AuditedName>;
}

function describe(row: AuditRow, known: Known): AuditEvent {
  const { id, at, action, targetType, target, before, after } = row;
  const personOf = (account: Id | null): PersonRef | null =>
    known.people.get(account ?? '') ?? null;
  const refTo = (account: Id | null): AuditEvent['actor'] =>
    account === null ? null : { id: account, person: personOf(account) };
  return {
    id,
    at: at.toISOString(),
    actor: refTo(row.actor),
    ...actionFor(action),
    target: {
      type: targetType,
      id: target,
      person: personOf(target),
      ...namedAs(known, target),
    },
    about: refTo(personIn(after) ?? personIn(before)),
    ...changeOf(before, after),
    ...(isReference(before) && { from: withName(known, before) }),
    ...(isReference(after) && { to: withName(known, after) }),
    ...(isEnded(before) && {
      ended: before.rights.map((right) => ({ ...right, ...namedAs(known, right.id) })),
    }),
  };
}

function namedAs({ names }: Known, id: Id | null): { readonly named?: AuditedName } {
  const named = id === null ? undefined : names.get(id);
  return named === undefined ? {} : { named };
}

function withName(known: Known, reference: AuditReference): NonNullable<AuditEvent['from']> {
  const person = known.people.get(reference.id) ?? null;
  return { ...reference, person, ...namedAs(known, reference.id) };
}

interface RecordedThings {
  readonly targetType: string;
  readonly target: Id | null;
  readonly before: RecordedValue | null;
  readonly after: RecordedValue | null;
}

/** Everything in an entry that may have a name. */
function thingsIn({ targetType, target, before, after }: RecordedThings): RecordedThing[] {
  return [
    { type: targetType, id: target },
    ...[before, after].filter(isReference),
    ...(isEnded(before) ? before.rights : []),
  ];
}

function personIn(value: RecordedValue | null): Id | null {
  return typeof value === 'object' && value !== null && 'person' in value ? value.person : null;
}

function isReference(value: RecordedValue | null): value is AuditReference {
  return typeof value === 'object' && value !== null && 'type' in value;
}

function isEnded(value: RecordedValue | null): value is EndedRights {
  return typeof value === 'object' && value !== null && 'rights' in value;
}

function isLink(value: RecordedValue | null): value is RecordedLink {
  return typeof value === 'object' && value !== null && 'expiresAt' in value;
}

function isLaterSetting(value: RecordedValue | null): value is RecordedSetting {
  return typeof value === 'object' && value !== null && 'laterSetting' in value;
}

/** The same right or end twice would only confuse. */
function changeOf(
  before: RecordedValue | null,
  after: RecordedValue | null,
): Pick<AuditEvent, 'before' | 'after' | 'linkEnds' | 'laterSetting'> {
  if (isLaterSetting(before) && isLaterSetting(after)) {
    const laterSetting = {
      setting: after.laterSetting,
      before: before.value,
      after: after.value,
    };
    return { before: null, after: null, laterSetting };
  }
  if (!isLink(before) || !isLink(after)) {
    return { before: knownToAll(before), after: knownToAll(after) };
  }
  const { right: formerRight, ...formerEnds } = before;
  const { right, ...ends } = after;
  const hasOtherEnds =
    formerEnds.expiresAt !== ends.expiresAt || formerEnds.viewOnlyFrom !== ends.viewOnlyFrom;
  return {
    before: formerRight === right ? null : formerRight,
    after: formerRight === right ? null : right,
    ...(hasOtherEnds && { linkEnds: { before: formerEnds, after: ends } }),
  };
}

/** Tabs of an older version refuse other values, so those have fields of their own. */
function knownToAll(value: RecordedValue | null): AuditValue | null {
  const isUnknown = isReference(value) || isEnded(value) || isLink(value) || isLaterSetting(value);
  return isUnknown ? null : value;
}

function actionFor(
  action: RecordedAction,
): Pick<AuditEvent, 'action' | 'exactAction' | 'newAction'> {
  if (isNewest(action)) return { action: closestToNewest[action], newAction: action };
  return isLater(action) ? { action: closestKnown[action], exactAction: action } : { action };
}

function isNewest(action: RecordedAction): action is keyof typeof closestToNewest {
  return Object.hasOwn(closestToNewest, action);
}

function isLater(action: RecordedAction): action is LaterAuditAction {
  return Object.hasOwn(closestKnown, action);
}
