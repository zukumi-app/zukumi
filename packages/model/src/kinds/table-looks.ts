import { z } from 'zod';
import { idSchema, type Id } from '../base.ts';
import { fontSizeSchema } from '../font-size.ts';
import { lookMarkSchema, type LookMark } from '../rich-text.ts';

function isEachOnce(marks: readonly LookMark[]): boolean {
  return new Set(marks.map(({ type }) => type)).size === marks.length;
}

/** How one cell differs from the table. */
const cellLookSchema = z.strictObject({
  /** Of all its text. */
  fontSize: fontSizeSchema.exactOptional(),
  /** What text begins with in the empty cell. Text that is there has marks of its own. */
  marks: z.array(lookMarkSchema).refine(isEachOnce).exactOptional(),
});
export type CellLook = Readonly<z.infer<typeof cellLookSchema>>;
export type CellLooks = Readonly<Record<Id, CellLook>>;

/** Cells of removed columns can remain when somebody else changes the row meanwhile. */
const mostCells = 60;
/** The looks of the cells of one row, by column. */
export const cellLooksSchema: z.ZodType<CellLooks> = z
  .record(idSchema, cellLookSchema)
  .refine((cells) => Object.keys(cells).length <= mostCells);

export interface CellPlace {
  readonly row: Id;
  readonly column: Id;
}
type LookName = `looks/${string}`;
type WithLooks = Readonly<Record<LookName, CellLooks | null | undefined>>;
/** Changed entries. `null` for those of a removed row. */
export type ChangedLooks = Record<LookName, CellLooks | null>;

/** Whether the property holds the looks of a row. */
export function isCellLooks(name: string): boolean {
  return name.startsWith('looks/');
}

/** The entry of the row whose looks the property holds. */
export function rowOfLooks(name: string): string {
  return name.replace('looks/', 'rows/');
}

const plain: CellLook = {};

export function lookOf(props: WithLooks, { row, column }: CellPlace): CellLook {
  const cells = props[`looks/${row}`] ?? {};
  return Object.hasOwn(cells, column) ? (cells[column] ?? plain) : plain;
}

/**
 * Gives every place its look. Only cells that differ from the table are kept. The entry of the row
 * stays, even if it is empty, so that somebody else can give another cell a look at the same moment.
 */
export function withLooks(
  props: WithLooks,
  looks: Iterable<readonly [CellPlace, CellLook]>,
): ChangedLooks {
  const rows = Map.groupBy(looks, ([{ row }]) => row);
  const changed: ChangedLooks = {};
  for (const [row, places] of rows) {
    const name: LookName = `looks/${row}`;
    const before = props[name] ?? {};
    const cells = new Map(Object.entries(before));
    for (const [{ column }, look] of places) cells.set(column, look);
    const differing = [...cells].filter(([, look]) => Object.keys(look).length > 0);
    if (differing.length > 0 || Object.keys(before).length > 0)
      changed[name] = Object.fromEntries(differing);
  }
  return changed;
}
