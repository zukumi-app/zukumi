import type { BoardObject, ObjectKind } from '@zukumi/model';
import type * as laterParts from './parts.ts';

/** Kinds that most boards do without. */
const laterKinds = [
  'card',
  'hidden_sheet',
  'kanban',
  'lanes',
  'link_card',
  'mindmap_node',
  'pad',
  'person_figure',
  'stack',
  'table',
] as const;
export type LaterKind = (typeof laterKinds)[number];
type LaterParts = typeof laterParts;

export function isLaterKind(kind: ObjectKind): kind is LaterKind {
  return (laterKinds as readonly ObjectKind[]).includes(kind);
}

/** Notes and shapes with somebody in charge need the figure of that person. */
export function needsLaterParts({ kind, props }: BoardObject): boolean {
  return isLaterKind(kind) || ('assignee' in props && props.assignee !== null);
}

let loaded: LaterParts | null = null;

/** Everything about these kinds, and arranging. The scene shows none of them before it is there. */
export function later(): LaterParts {
  if (loaded === null) throw new Error('What loads later is not there yet');
  return loaded;
}

export function areLaterPartsHere(): boolean {
  return loaded !== null;
}

export function provideLaterParts(parts: LaterParts): void {
  loaded = parts;
}

/** Can be called any number of times. A failed attempt may be repeated. */
export async function loadLaterParts(): Promise<void> {
  if (loaded === null) provideLaterParts(await import('./parts.ts'));
}
