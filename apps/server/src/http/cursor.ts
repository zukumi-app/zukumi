import { z } from 'zod';
import { parseJson } from '../json.ts';
import { ProblemException } from './problem.ts';

export const cursorSchema = z.string().max(1_000).optional();

/** Reads a position in a list. The client got it from us and passes it back without looking inside. */
export function decodeCursor<T>(schema: z.ZodType<T>, cursor: string | undefined): T | null {
  if (cursor === undefined) return null;
  const position = schema.safeParse(parseJson(Buffer.from(cursor, 'base64url').toString()));
  if (!position.success) throw new ProblemException('invalid_request');
  return position.data;
}

/** Cuts a list that was read with one item more than fits on the page. */
export function toPage<Row, Item>(
  rows: readonly Row[],
  size: number,
  toItem: (row: Row) => Item,
  toPosition: (row: Row) => unknown,
): { items: Item[]; next: string | null } {
  const shown = rows.slice(0, size);
  const last = shown.at(-1);
  const next = rows.length > size && last !== undefined ? encodeCursor(toPosition(last)) : null;
  return { items: shown.map(toItem), next };
}

function encodeCursor(position: unknown): string {
  return Buffer.from(JSON.stringify(position)).toString('base64url');
}
