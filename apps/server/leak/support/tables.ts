import { randomUUID } from 'node:crypto';
import {
  cellField,
  emptyTextField,
  kinds,
  tableOf,
  transactionSchema,
  type Id,
  type SentOperation,
  type SentTransaction,
} from '@zukumi/model';
import { newText } from '../../test/support/changes.ts';

const look = { fontSize: 37, marks: [{ type: 'bold' }] };

/** A table with the same text in every cell. */
export class WrittenTable {
  readonly id: Id = randomUUID();
  readonly rows: readonly Id[];
  readonly columns: readonly Id[];
  /** For a row that comes later. */
  readonly addedRow: Id = randomUUID();
  private readonly lines: ReturnType<typeof tableOf>;
  private readonly text: string;

  constructor(rows: number, columns: number, text: string) {
    this.lines = tableOf(rows, columns, randomUUID);
    this.rows = this.linesIn('rows');
    this.columns = this.linesIn('columns');
    this.text = text;
  }

  get ids(): readonly Id[] {
    return [this.id, ...this.rows, ...this.columns];
  }

  create(place: Readonly<Record<string, unknown>>): SentOperation[] {
    const props = { ...kinds.table.defaults(), ...place, ...this.lines };
    const fields = this.rows.flatMap((row) => this.columns.map((column) => cellField(row, column)));
    return operations(
      { op: 'create', object: this.id, kind: 'table', props },
      ...fields.map((field) => this.write(field, this.text)),
    );
  }

  /** Into a cell that is still empty. */
  write(field: string, text: string): object {
    return { ...newText(this.id, text, emptyTextField(this.id)), field };
  }

  set(props: Readonly<Record<string, unknown>>): SentOperation[] {
    return operations({ op: 'set', object: this.id, props });
  }

  /** Gives every cell of the row a size and a look of its own. */
  format(row: Id): SentOperation[] {
    return this.set({
      [`looks/${row}`]: Object.fromEntries(this.columns.map((column) => [column, look])),
    });
  }

  widen(column: Id): SentOperation[] {
    return this.set({ [`columns/${column}`]: { ...this.lines[`columns/${column}`], width: 333 } });
  }

  private linesIn(collection: 'rows' | 'columns'): Id[] {
    return Object.keys(this.lines).flatMap((name) =>
      name.startsWith(`${collection}/`) ? [name.slice(collection.length + 1)] : [],
    );
  }
}

/** Checked as the server does, because the names of rows and columns are only known here. */
export function operations(...given: readonly object[]): SentOperation[] {
  return sent(given).operations;
}

/** As one change of its own. */
export function sent(given: readonly object[]): SentTransaction {
  return transactionSchema.parse({ id: randomUUID(), operations: given });
}
