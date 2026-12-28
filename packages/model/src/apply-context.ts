import type { Id, Seq } from './base.ts';
import type { TextMerger } from './draft.ts';
import type { BoardObject } from './objects.ts';
import type { SentOperation } from './operations.ts';
import type { TextField } from './rich-text.ts';
import type { Right } from './rights.ts';
import type { TransactionRule } from './rules/rule.ts';

export type OperationOf<Name extends SentOperation['op']> = Extract<SentOperation, { op: Name }>;

export interface ServerContext {
  right: Right;
  actor: Id;
  text: TextMerger;
  /** Deleted objects, at least those the transaction wants to create or bring back. */
  deleted: ReadonlyMap<Id, BoardObject>;
  /** Own writes of the message. One map per message, raised by every accepted transaction. */
  chain: Map<string, Seq>;
  /** Images of this board, at least those the message names. */
  media: ReadonlySet<Id>;
  /** Accounts with access to this board, at least those the message names. */
  accounts: ReadonlySet<Id>;
  /** Texts of removed entries by `<object>/<field>`, at least those of the objects it names. */
  removedTexts: ReadonlyMap<string, TextField>;
  /** Besides those that always apply. */
  rules: readonly TransactionRule[];
  /** New notes keep nothing about who has written them. */
  isUnnamed?: boolean;
  /** Objects the board may have at most. */
  objectLimit: number;
}

export function authorOf({ actor, isUnnamed = false }: ServerContext): Id | null {
  return isUnnamed ? null : actor;
}
