import type { Id } from '@zukumi/model';
import type {
  AuditEvent as ShownEvent,
  AuditReference,
  AuditValue,
  EndedRight,
  LinkRight,
  RecordedAction,
} from '@zukumi/model/service';

export interface AuditTarget {
  readonly type: 'account' | 'team' | 'project' | 'board' | 'link' | 'organization' | 'audit_log';
  readonly id: Id | null;
}

/** Everything one person had at single boards and projects, so that it is one entry. */
export interface EndedRights {
  readonly person: Id;
  readonly rights: readonly EndedRight[];
}

type LinkEnds = NonNullable<ShownEvent['linkEnds']>['before'];

export interface RecordedLink extends LinkEnds {
  readonly right: LinkRight;
}

/** Codes, ids, times and numbers only, so that names and contents cannot get in. */
export type RecordedValue = AuditValue | AuditReference | EndedRights | RecordedLink;

export interface AuditEvent {
  readonly actor: Id | null;
  readonly action: RecordedAction;
  readonly target: AuditTarget;
  readonly before?: RecordedValue;
  readonly after?: RecordedValue;
}
