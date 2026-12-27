import type { BoardObject, ObjectOf } from '@zukumi/model';

/** Objects that consist of rows or columns people add at their edge. */
export type Lined = ObjectOf<'kanban'> | ObjectOf<'lanes'> | ObjectOf<'table'>;

export function isLined(object: BoardObject | undefined): object is Lined {
  return object?.kind === 'kanban' || object?.kind === 'lanes' || object?.kind === 'table';
}

/** Whether new ones are added at the lower edge. */
export function growsDown(object: Lined): boolean {
  return object.kind === 'table' || (object.kind === 'lanes' && object.props.direction === 'rows');
}
