import { type Id, type Point, type Rect } from './base.ts';
import { type HiddenNoteDraft } from './round.ts';
import { toCoordinate } from './kinds/definition.ts';
import { kinds } from './kinds/index.ts';
import { type NoteProps } from './kinds/note.ts';
import { type BoardObject, type BoardState, type ObjectOf } from './objects.ts';
import { orderRun } from './order-run.ts';
import { type TextField } from './rich-text.ts';
import { fixedSizeOf, RoundLayout } from './round-layout.ts';
import { type RoundArea } from './rules/round.ts';
import { type ServerOperation } from './server-change.ts';
import { isVeiled } from './veil.ts';

/** A hidden note with everything it gets when others may read it. */
export interface RevealedNote {
  readonly id: Id;
  /** Where the person has put it. */
  readonly place: Point;
  readonly look: HiddenNoteDraft['look'];
  /** Made anew. An editing state from the round would tell how somebody has written. */
  readonly text: TextField;
  readonly author: Id | null;
}

export type SheetRequest = Pick<RevealedNote, 'id' | 'place' | 'look'>;

export interface RoundChange {
  readonly operations: readonly ServerOperation[];
  /** It has grown if there was not enough room. */
  readonly area: RoundArea;
}

/** Free space between everything on the board and notes that found no place in their area. */
const distanceBeside = 200;

/**
 * Shows all notes of a round. Those with a sheet stay where it lies, all others lie in rows, in the
 * order they are given. No note covers another one. Every sheet is gone afterwards.
 */
export function revealOperations(
  { objects }: BoardState,
  area: RoundArea,
  notes: readonly RevealedNote[],
): RoundChange {
  const layout = new RoundLayout(objects);
  const sheets = sheetsOf(objects);
  const written = new Set(notes.map(({ id }) => id));
  const abandoned = [...sheets.keys()].filter((id) => !written.has(id));
  for (const id of abandoned) layout.remove(id);
  const placed = notes.filter(({ id }) => sheets.has(id));
  for (const note of placed) {
    const sheet = sheets.get(note.id);
    if (sheet !== undefined) layout.add(noteFrom(note, sheet.props));
  }

  const loose = notes.filter(({ id }) => !sheets.has(id));
  const orders = ordersOnTop(objects, loose.length);
  let grown = area;
  for (const [frame, group] of Map.groupBy(loose, frameFinder(objects, area))) {
    const arranged = layout.arrange(
      frame === area.frame ? grown : holding(layout, frame, area),
      group.map(({ look }) => noteSize(look)),
    );
    if (frame === area.frame) grown = arranged.area;
    for (const [index, note] of group.entries()) {
      const { x, y } = arranged.places[index] ?? note.place;
      const order = orders.pop() ?? '';
      layout.add(noteFrom(note, { ...kinds.note.defaults(), x, y, order, parent: frame }));
    }
  }
  return {
    operations: [
      ...abandoned.map((object): ServerOperation => ({ op: 'delete', object })),
      ...layout.operations,
      ...notes.flatMap(({ id }): ServerOperation[] => {
        const object = layout.get(id);
        return object === undefined ? [] : [{ op: 'put', object }];
      }),
    ],
    area: layout.current(grown),
  };
}

/** The last resort if revealing in place fails: all notes to the right of everything else. */
export function revealBeside(
  state: BoardState,
  area: RoundArea,
  notes: readonly RevealedNote[],
): RoundChange {
  const sheets = sheetsOf(state.objects);
  const objects = new Map([...state.objects].filter(([id]) => !sheets.has(id)));
  const around = area.rect ?? { x: 0, y: 0, width: 4_000, height: 3_000 };
  const right = Math.max(
    around.x + around.width,
    ...[...objects.values()].map(({ props }) =>
      'width' in props ? props.x + props.width : props.x,
    ),
  );
  const rect = { ...around, x: right + distanceBeside };
  const { operations } = revealOperations({ ...state, objects }, { frame: null, rect }, notes);
  const written = new Set(notes.map(({ id }) => id));
  const abandoned = [...sheets.keys()].filter((id) => !written.has(id));
  return {
    operations: [
      ...abandoned.map((object): ServerOperation => ({ op: 'delete', object })),
      ...operations,
    ],
    area,
  };
}

/** A single note after everything else has been shown, as near as possible to its place. */
export function lateNoteOperations(
  { objects }: BoardState,
  area: RoundArea,
  note: RevealedNote,
): readonly ServerOperation[] {
  const layout = new RoundLayout(objects);
  const parent = frameFinder(objects, area)(note);
  const { place } = layout.place(
    holding(layout, parent, area),
    note.id,
    note.place,
    noteSize(note.look),
  );
  const [order = ''] = ordersOnTop(objects, 1);
  const object = noteFrom(note, { ...place, order, parent });
  return [...layout.operations, { op: 'put', object }];
}

/** Puts an empty sheet on the board or changes it, as near as possible to where the person wants it. */
export function sheetOperations(
  { objects }: BoardState,
  area: RoundArea,
  { id, place: wanted, look }: SheetRequest,
): RoundChange & { readonly place: Point } {
  const layout = new RoundLayout(objects);
  const frame = frameFinder(objects, area)({ place: wanted, look });
  const container = holding(layout, frame, area);
  const { place, area: used } = layout.place(container, id, wanted, noteSize(look));
  const known = sheetsOf(objects).get(id);
  const [order = ''] = known === undefined ? ordersOnTop(objects, 1) : [known.props.order];
  const props = { ...kinds.hidden_sheet.defaults(), ...look, ...place, order, parent: frame };
  return {
    place,
    area: frame === area.frame ? used : area,
    operations: [
      ...layout.operations,
      { op: 'put', object: { id, kind: 'hidden_sheet', props, texts: {} } },
    ],
  };
}

/**
 * Tells to which frame a note of the round belongs: the innermost one it lies in completely, otherwise
 * the one of the round. `null` if there is none.
 */
export function frameFinder(
  objects: ReadonlyMap<Id, BoardObject>,
  { frame, rect: area }: RoundArea,
): (note: Pick<RevealedNote, 'place' | 'look'>) => Id | null {
  const frames = [...objects.values()]
    .filter((object) => object.kind === 'frame')
    .filter((object) => (area === null || contains(area, object.props)) && !isVeiled(object))
    .toSorted((a, b) => a.props.width * a.props.height - b.props.width * b.props.height);
  return ({ place, look }) => {
    const rect = { ...place, ...noteSize(look) };
    return frames.find(({ props }) => contains(props, rect))?.id ?? frame;
  };
}

/** The room for a note: the frame it belongs to, or the area of the round. */
function holding(layout: RoundLayout, frame: Id | null, area: RoundArea): RoundArea {
  return (frame === null ? undefined : layout.areaIn(frame)) ?? area;
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

type Sheet = ObjectOf<'hidden_sheet'>;

function sheetsOf(objects: ReadonlyMap<Id, BoardObject>): ReadonlyMap<Id, Sheet> {
  const sheets = new Map<Id, Sheet>();
  for (const object of objects.values()) {
    if (object.kind === 'hidden_sheet') sheets.set(object.id, object);
  }
  return sheets;
}

function noteFrom(
  { id, look, text, author }: RevealedNote,
  place: Pick<NoteProps, 'x' | 'y' | 'order' | 'parent'>,
): BoardObject {
  // Of a sheet only the place counts. Nobody may move it, but everybody may move the note.
  const { order, parent } = place;
  // A sheet beyond the edge must not keep all notes of the round hidden.
  const [x, y] = [toCoordinate(place.x), toCoordinate(place.y)];
  const props = { ...kinds.note.defaults(), x, y, order, parent, ...look, author };
  return { id, kind: 'note', props, texts: { text }, createdSeq: 0, changedSeqs: {} };
}

export function noteSize(look: HiddenNoteDraft['look']): { width: number; height: number } {
  return fixedSizeOf({ kind: 'note', props: { ...emptyNote, ...look } });
}

const emptyNote: NoteProps = { ...kinds.note.defaults(), x: 0, y: 0, order: '' };

/** Keys above all others, the highest first. */
function ordersOnTop(objects: ReadonlyMap<Id, BoardObject>, count: number): string[] {
  let top: string | null = null;
  for (const { props } of objects.values()) {
    if (top === null || props.order > top) top = props.order;
  }
  return orderRun(top, null, count).reverse();
}
