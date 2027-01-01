import type { Base64, Id, Seq } from './base.ts';
import type { ObjectDraft } from './object-map.ts';
import type { BoardObject } from './objects.ts';
import type { EntryOperation, Overruled, RejectedResult } from './operations.ts';
import type { RemovedTexts } from './removed-texts.ts';
import type { RepeatedWork } from './repeated-work.ts';
import type { TextField } from './rich-text.ts';
import {
  noteOwnChange,
  raise,
  textProperty,
  writeKey,
  writtenByConverting,
  type OwnWrites,
} from './writes.ts';

type WritableOwnWrites = Pick<Map<string, Seq>, 'get' | 'set'>;

export type TextRefusal = 'invalid' | 'limit_reached' | 'text_base_missing';

export interface TextMerger {
  /** Begins a transaction. All its texts together have one limit for the work they may cause. */
  begin: () => { open: (field: TextField) => OpenText };
}

export interface OpenText {
  /** Applies an update to a copy of the field. */
  add: (update: Base64) => TextRefusal | null;
  /**
   * The merged field and one update to distribute. It also contains the correction of a structure
   * that two valid updates have broken together.
   */
  finish: () => { ok: true; field: TextField; update: Base64 } | { ok: false; reason: TextRefusal };
}

export type Refusal = Pick<RejectedResult, 'reason' | 'object' | 'field'>;

export interface ChangingText {
  readonly text: OpenText;
  /** Saved with the first update and completed at the end. */
  readonly operation: Extract<EntryOperation, { op: 'text' }>;
}

/** A transaction while it is being applied. */
export interface Draft {
  readonly seq: Seq;
  readonly objects: ObjectDraft;
  readonly deleted: Map<Id, BoardObject>;
  readonly operations: EntryOperation[];
  readonly overruled: Overruled[];
  readonly merger: ReturnType<TextMerger['begin']>;
  readonly repeated: RepeatedWork;
  /** Created and restored objects. */
  readonly arrived: Set<Id>;
  /** References the transaction sets. They wait for its end, when all of its objects are there. */
  readonly references: Map<Id, Readonly<Record<string, unknown>>>;
  readonly removedTexts: RemovedTexts;
  /** Objects with a new layer key. */
  readonly layered: Set<Id>;
  /** Texts being changed, by object and field. */
  readonly texts: Map<string, ChangingText>;
  /** Own writes of the message including those of this transaction. */
  readonly own: OwnWrites;
  /** Those of this transaction alone. They only count for the message if it is accepted. */
  readonly added: Map<string, Seq>;
}

export function save(draft: Draft, operation: EntryOperation): void {
  draft.operations.push(operation);
  if (operation.op === 'create' || operation.op === 'replace') {
    draft.repeated.save(operation.object);
  }
  noteOwnWrites(
    { get: draft.own.get, set: draft.added.set.bind(draft.added) },
    operation,
    draft.seq,
  );
}

export function noteOwnWrites(
  writes: WritableOwnWrites,
  operation: EntryOperation,
  seq: Seq,
): void {
  switch (operation.op) {
    case 'create': {
      const { id, createdSeq } = operation.object;
      // An older number means that the object was restored, which writes no property.
      if (createdSeq !== seq) return;
      raise(writes, writeKey(id), seq);
      noteOwnChange(writes, id, 0, seq);
      break;
    }
    case 'set':
      noteProperties(writes, operation, Object.keys(operation.props), seq);
      break;
    case 'text':
      noteProperties(writes, operation, [textProperty(operation.field)], seq);
      break;
    case 'convert':
      noteProperties(writes, operation, writtenByConverting(operation.kind), seq);
      break;
    case 'replace': {
      const { id, changedSeqs } = operation.object;
      const written = Object.keys(changedSeqs).filter((name) => changedSeqs[name] === seq);
      noteProperties(writes, { object: id, previous: operation.previous }, written, seq);
      break;
    }
    case 'delete':
    case 'arrange':
      break;
  }
}

function noteProperties(
  writes: WritableOwnWrites,
  { object, previous }: { readonly object: Id; readonly previous: Seq },
  properties: readonly string[],
  seq: Seq,
): void {
  for (const property of properties) raise(writes, writeKey(object, property), seq);
  noteOwnChange(writes, object, previous, seq);
}
