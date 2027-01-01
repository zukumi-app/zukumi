import { assigneesOf, isReadText, type BoardObject, type ObjectKind } from '@zukumi/model';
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
  return laterKinds.some((name) => name === kind);
}

/**
 * Notes and shapes with somebody in charge need the circles of these people, connectors their way
 * around others and their bows, texts whose signs have a meaning their page, and double and toothed
 * lines everything but their way.
 */
export function needsLaterParts(object: BoardObject): boolean {
  return (
    isWorkedOut(object) ||
    isReadText(object) ||
    isLaterKind(object.kind) ||
    hasOrnateLine(object) ||
    assigneesOf(object).length > 0
  );
}

/** Curved connectors, and straight ones that do not jump, run the same whatever is around them. */
function isWorkedOut(object: BoardObject): boolean {
  if (object.kind !== 'connector') return false;
  const { route, jumpsLines } = object.props;
  return route === 'elbow' || (route === 'straight' && jumpsLines);
}

function hasOrnateLine({ kind, props }: BoardObject): boolean {
  if (kind === 'shape' || kind === 'connector') {
    return props.strokeStyle === 'double' || props.strokeStyle === 'zigzag';
  }
  if (kind !== 'frame') return false;
  const { edgeTop, edgeRight, edgeBottom, edgeLeft } = props;
  return [edgeTop, edgeRight, edgeBottom, edgeLeft].includes('double');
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
