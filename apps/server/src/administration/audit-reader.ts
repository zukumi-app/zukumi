import { Inject, Injectable } from '@nestjs/common';
import {
  idSchema,
  limits,
  type AuditAction,
  type AuditEvent,
  type AuditReference,
  type AuditValue,
  type Id,
  type LaterAuditAction,
  type Page,
  type PersonRef,
  type RecordedAction,
} from '@zukumi/model';
import { sql } from 'kysely';
import { z } from 'zod';
import type { EndedRights, RecordedValue } from '../audit/audit-event.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Database } from '../database/database.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { accountRef } from '../identity/people.ts';
import { DATABASE } from '../tokens.ts';
import { AuditNames, type RecordedThing } from './audit-names.ts';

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

export interface AuditFilter {
  readonly action?: RecordedAction | undefined;
  readonly actor?: Id | undefined;
}

/** The audit log for the administration. Whoever reads it, appears in it. */
@Injectable()
export class AuditReader {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(AuditLog) private readonly audit: AuditLog,
    @Inject(AuditNames) private readonly names: AuditNames,
  ) {}

  /** Newest events first. */
  async read(
    reader: Id,
    { action, actor }: AuditFilter,
    cursor: string | undefined,
  ): Promise<Page<AuditEvent>> {
    const before = decodeCursor(positionSchema, cursor);
    const events = await this.database.transaction().execute(async (transaction) => {
      const rows = await transaction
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
              : [
                  sql<boolean>`(happened_at, id) < (${before.at}::timestamptz, ${before.id}::uuid)`,
                ]),
          ]),
        )
        .orderBy('happened_at', 'desc')
        .orderBy('id', 'desc')
        .limit(limits.itemsPerPage + 1)
        .execute();
      await this.audit.record(transaction, {
        actor: reader,
        action: 'audit_log.read',
        target: { type: 'audit_log', id: null },
      });
      return rows;
    });
    const people = await this.peopleOf(
      events.flatMap(({ actor, target, before, after }) => [
        actor,
        target,
        personIn(after) ?? personIn(before),
        ...[before, after].map((value) => (isReference(value) ? value.id : null)),
      ]),
    );
    const names = await this.names.of(reader, events.flatMap(thingsIn));
    const namedAs = (id: Id | null) => {
      const named = id === null ? undefined : names.get(id);
      return named === undefined ? {} : { named };
    };
    const refTo = (id: Id | null): AuditEvent['actor'] =>
      id === null ? null : { id, person: people.get(id) ?? null };
    const shown = (reference: AuditReference) => ({
      ...reference,
      person: people.get(reference.id) ?? null,
      ...namedAs(reference.id),
    });
    return toPage(
      events,
      limits.itemsPerPage,
      ({ id, at, actor, action, targetType, target, before, after }) => ({
        id,
        at: at.toISOString(),
        actor: refTo(actor),
        ...(isLater(action) ? { action: closestKnown[action], exactAction: action } : { action }),
        target: {
          type: targetType,
          id: target,
          person: target === null ? null : (people.get(target) ?? null),
          ...namedAs(target),
        },
        about: refTo(personIn(after) ?? personIn(before)),
        before: knownToAll(before),
        after: knownToAll(after),
        ...(isReference(before) && { from: shown(before) }),
        ...(isReference(after) && { to: shown(after) }),
        ...(isEnded(before) && {
          ended: before.rights.map((right) => ({ ...right, ...namedAs(right.id) })),
        }),
      }),
      ({ at, id }) => ({ at: at.toISOString(), id }),
    );
  }

  /** Ids of anything else than accounts find nobody. */
  private async peopleOf(ids: readonly (Id | null)[]): Promise<Map<Id, PersonRef>> {
    const known = [...new Set(ids.filter((id) => id !== null))];
    if (known.length === 0) return new Map();
    const rows = await this.database
      .selectFrom('account')
      .select(['id', 'display_name as name', 'color'])
      .where('id', 'in', known)
      .execute();
    return new Map(rows.map((account) => [account.id, accountRef(account)]));
  }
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

/** Tabs of an older version refuse other values, so those have fields of their own. */
function knownToAll(value: RecordedValue | null): AuditValue | null {
  return isReference(value) || isEnded(value) ? null : value;
}

function isLater(action: RecordedAction): action is LaterAuditAction {
  return Object.hasOwn(closestKnown, action);
}
