import type { BoardObject, DocumentView, Id } from '@zukumi/model';

export interface OutlineSection {
  /** `null` for everything outside of frames. */
  readonly frame: BoardObject | null;
  /** 1 for a frame that lies in no other. */
  readonly depth: number;
  readonly entries: readonly OutlineEntry[];
}

export interface OutlineEntry {
  readonly object: BoardObject;
  /** Holds the object without being a frame, like a kanban board. */
  readonly holder: BoardObject | null;
}

interface Section extends OutlineSection {
  readonly entries: OutlineEntry[];
  readonly inner: Section[];
}

/**
 * The board as sections: every frame with what it holds, in the given reading order. What lies outside
 * of frames comes last, so that no heading claims it.
 */
export function outlineOf(order: readonly Id[], view: Pick<DocumentView, 'get'>): OutlineSection[] {
  const outside: Section = { frame: null, depth: 0, entries: [], inner: [] };
  const sectionOf = new Map<Id, Section>();
  for (const id of order) {
    const object = view.get(id);
    if (object === undefined) continue;
    const { parent } = object.props;
    const section = (parent === null ? undefined : sectionOf.get(parent)) ?? outside;
    if (object.kind === 'frame') {
      const own: Section = { frame: object, depth: section.depth + 1, entries: [], inner: [] };
      section.inner.push(own);
      sectionOf.set(id, own);
      continue;
    }
    sectionOf.set(id, section);
    const holder = parent === null ? undefined : view.get(parent);
    const isHeld = holder !== undefined && holder.kind !== 'frame';
    section.entries.push({ object, holder: isHeld ? holder : null });
  }
  const frames = outside.inner.flatMap(flat);
  return outside.entries.length === 0 ? frames : [...frames, outside];
}

function flat(section: Section): Section[] {
  return [section, ...section.inner.flatMap(flat)];
}

/** Everything that takes the focus, from top to bottom. */
export function stopsOf(sections: readonly OutlineSection[]): Id[] {
  return sections.flatMap(({ frame, entries }) => [
    ...(frame === null ? [] : [frame.id]),
    ...entries.map(({ object }) => object.id),
  ]);
}

/** Where the focus goes on once the list has changed. What takes the place of a lost entry is next. */
export function stopAfter(
  current: Id | null,
  before: readonly Id[],
  now: readonly Id[],
): Id | null {
  if (current !== null && now.includes(current)) return current;
  const index = current === null ? 0 : Math.max(0, before.indexOf(current));
  return now[Math.min(index, now.length - 1)] ?? null;
}

/** The entry a key leads to, `null` if the key means something else. */
export function stopFor(key: string, current: Id, stops: readonly Id[]): Id | null {
  const index = stops.indexOf(current);
  const last = stops.length - 1;
  switch (key) {
    case 'ArrowDown':
      return stops[Math.min(index + 1, last)] ?? null;
    case 'ArrowUp':
      return stops[Math.max(index - 1, 0)] ?? null;
    case 'Home':
      return stops[0] ?? null;
    case 'End':
      return stops[last] ?? null;
    default:
      return null;
  }
}
