import type { AuditReference, AuditValue, EndedRight, Id, RecordedAction } from '@zukumi/model';

export interface AuditTarget {
  readonly type: 'account' | 'team' | 'project' | 'board' | 'link' | 'organization' | 'audit_log';
  readonly id: Id | null;
}

/** Everything one person had at single boards and projects, so that it is one entry. */
export interface EndedRights {
  readonly person: Id;
  readonly rights: readonly EndedRight[];
}

/** Codes, ids and numbers only, so that names and contents cannot get in. */
export type RecordedValue = AuditValue | AuditReference | EndedRights;

export interface AuditEvent {
  readonly actor: Id | null;
  readonly action: RecordedAction;
  readonly target: AuditTarget;
  readonly before?: RecordedValue;
  readonly after?: RecordedValue;
}
