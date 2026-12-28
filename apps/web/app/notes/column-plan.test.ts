import {
  kinds,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { newId } from '../connection/test-support';
import { columnPlan, columnsSize, previewOf, type Note } from './column-plan';
import { objectOf } from './test-support';

function note(change: Partial<Note['props']> = {}): Note {
  return objectOf('note', { ...kinds.note.defaults(), ...change }, { id: newId() });
}

type FrameCreation = Extract<CreateOperation, { kind: 'frame' }>;

function framePropsOf(operation: CreateOperation | undefined): FrameCreation['props'] {
  if (operation?.kind !== 'frame') throw new Error('This creates no frame.');
  return operation.props;
}

function viewOf(...objects: BoardObject[]): DocumentView {
  const all = new Map(objects.map((object) => [object.id, object]));
  return { size: all.size, get: (id) => all.get(id), ids: () => all.keys() };
}

const corner = { x: 100, y: 50 };
const plan = (notes: Note[][], view: DocumentView) =>
  columnPlan(
    notes.map((each, index) => ({ title: `Column ${String(index)}`, notes: each })),
    corner,
    { view, newId },
  );

it('NOT-11 AK1: with two columns should make a frame with a title for each', () => {
  const [first, second] = [note(), note()];

  const { frames, moves } = plan([[first], [second]], viewOf(first, second));

  expect(frames.map(({ title }) => title)).toEqual(['Column 0', 'Column 1']);
  expect(moves.map(({ object, props }) => [object, props.parent])).toEqual([
    [first.id, frames[0]?.operation.object],
    [second.id, frames[1]?.operation.object],
  ]);
});

it('with frames next to each other should let none of them overlap', () => {
  const notes = [note(), note(), note()];

  const { frames } = plan([notes, [note()]], viewOf(...notes));

  const [left, right] = frames.map(({ operation }) => framePropsOf(operation));
  expect((left?.x ?? 0) + (left?.width ?? 0)).toBeLessThan(right?.x ?? 0);
});

it('with many notes should keep all of them inside the frame and apart from each other', () => {
  const notes = Array.from({ length: 14 }, () => note({ scale: 1.4 }));

  const { frames, moves } = plan([notes], viewOf(...notes));

  const frame = framePropsOf(frames[0]?.operation);
  const { width, height } = kinds.note.size(note({ scale: 1.4 }).props);
  const places = moves.map(({ props }) => ({ x: Number(props.x), y: Number(props.y) }));
  expect(new Set(places.map(({ x, y }) => `${String(x)}/${String(y)}`)).size).toBe(14);
  for (const { x, y } of places) {
    expect(x).toBeGreaterThan(frame.x);
    expect(y).toBeGreaterThan(frame.y);
    expect(x + width).toBeLessThan(frame.x + frame.width);
    expect(y + Number(height)).toBeLessThan(frame.y + frame.height);
  }
});

it('with the size of all columns should cover exactly what the plan needs', () => {
  const columns = [
    { title: 'A', notes: [note()] },
    { title: 'B', notes: [note(), note()] },
  ];

  const size = columnsSize(columns);

  const { frames } = columnPlan(columns, corner, { view: viewOf(), newId });
  const last = framePropsOf(frames.at(-1)?.operation);
  expect(last.x + last.width).toBe(corner.x + size.width);
  expect(last.y + last.height).toBe(corner.y + size.height);
});

it('with objects on the board should put the frames below them and last in the list', () => {
  const existing = objectOf(
    'frame',
    { ...kinds.frame.defaults(), order: 'V00000' },
    { id: newId() },
  );
  const own = note({ order: 'W00000' });

  const { frames } = plan([[own], [own]], viewOf(existing, own));

  const [first, second] = frames.map(({ operation }) => framePropsOf(operation));
  const { position } = existing.props;
  expect((first?.order ?? '') < 'V00000').toBe(true);
  expect((first?.position ?? '') > position).toBe(true);
  expect((second?.position ?? '') > (first?.position ?? '')).toBe(true);
});

it('NOT-11 AK2: with a preview should show the frames and the notes at their new place', () => {
  const own = note();
  const view = viewOf(own);
  const planned = plan([[own]], view);

  const shown = previewOf(planned, view);

  expect(shown.map(({ kind }) => kind)).toEqual(['frame', 'note']);
  expect(shown[1]?.props).toMatchObject(planned.moves[0]?.props ?? {});
  expect(view.get(own.id)).toBe(own);
});

it('with a note that is gone should leave it out of the preview', () => {
  const own: Note = note();
  const gone: Id = own.id;

  const shown = previewOf(plan([[own]], viewOf()), viewOf());

  expect(shown.map(({ id }) => id)).not.toContain(gone);
});
