import type { Id } from '@zukumi/model';
import type { RecordedAction } from '@zukumi/model/service';
import type { ColumnType } from 'kysely';
import type { AuditTarget, RecordedValue } from './audit-event.ts';

/** Written as JSON text, because the driver would send plain strings unquoted. */
type NullableJson<T> = ColumnType<T | null, string | null, never>;

export interface AuditTables {
  audit_event: {
    id: Id;
    happened_at: Date;
    /** `null` if nobody was signed in. Refers to no table, because the entry outlives the person. */
    actor_id: Id | null;
    action: RecordedAction;
    target_type: AuditTarget['type'];
    target_id: Id | null;
    before: NullableJson<RecordedValue>;
    after: NullableJson<RecordedValue>;
  };
}
