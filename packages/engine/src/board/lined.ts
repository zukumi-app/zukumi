import type { BoardObject, ObjectOf } from '@zukumi/model';

/** Objects that consist of rows, columns or lanes. */
export type Lined = ObjectOf<'kanban'> | ObjectOf<'lanes'> | ObjectOf<'table'>;

export function isLined(object: BoardObject | undefined): object is Lined {
  return object?.kind === 'kanban' || object?.kind === 'lanes' || object?.kind === 'table';
}
