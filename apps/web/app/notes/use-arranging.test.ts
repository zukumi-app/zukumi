import type { BoardObject, Id, ObjectOf, Rect } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import type { ArrangingBoard } from './arranging';
import type { Note } from './column-plan';
import { useArranging } from './use-arranging';

const home = { center: { x: 0, y: 0 }, zoom: 1 };
const faraway = { center: { x: 5000, y: 0 }, zoom: 0.5 };

const note = () => boardObject('note', {}, { id: newId(), text: 'Ladder' }) as Note;
const frame = () =>
  boardObject('frame', { x: 1000, y: 0, width: 800, height: 600 }, { id: newId() });

let objects: Map<Id, BoardObject>;
const perform = vi.fn<ArrangingBoard['perform']>();
const preview = vi.fn<ArrangingBoard['preview']>();
const jumpTo = vi.fn();
const focus = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
});

function open(all: BoardObject[], mayEdit = true) {
  objects = new Map(all.map((object) => [object.id, object]));
  const camera = {
    view: home,
    include: vi.fn(() => {
      camera.view = faraway;
    }),
    jumpTo,
  };
  const board = {
    engine: {
      freePlaceForFrames: () => ({ x: 5000, y: 0 }),
      bounds: (): Rect => ({ x: 0, y: 0, width: 200, height: 200 }),
      focus,
      camera,
    },
    session: {
      view: { size: objects.size, get: (id: Id) => objects.get(id), ids: () => objects.keys() },
    },
    preview,
    perform,
  };
  return useArranging({
    board: () => board,
    movable: shallowRef(all),
    mayEdit: () => mayEdit,
  });
}

const shown = () => preview.mock.lastCall?.[1] ?? [];

it('NOT-11 AK2: with columns chosen should show them and change nothing yet', async () => {
  const notes = [note(), note()];
  const { open: start, showColumns } = open(notes);
  start('sort');

  showColumns([{ title: 'Tools', notes }]);
  await vi.dynamicImportSettled();

  expect(shown().map(({ kind }) => kind)).toEqual(['frame', 'note', 'note']);
  expect(perform).not.toHaveBeenCalled();
});

it('NOT-11 AK2: with the preview confirmed should arrange everything in one step', async () => {
  const notes = [note(), note()];
  const { open: start, showColumns, confirm, mode } = open(notes);
  start('sort');
  showColumns([{ title: 'Tools', notes }]);

  await confirm();

  expect(perform).toHaveBeenCalledOnce();
  const [operations, , texts] = perform.mock.lastCall ?? [];
  expect(operations?.map(({ op }) => op)).toEqual(['create', 'text', 'set', 'set']);
  expect(texts).toHaveLength(1);
  expect(shown()).toEqual([]);
  expect(mode.value).toBeNull();
});

it('with a note deleted by someone else during the preview should leave it out', async () => {
  const [gone, kept] = [note(), note()];
  const { open: start, showColumns, confirm } = open([gone, kept]);
  start('sort');
  showColumns([{ title: '', notes: [gone, kept] }]);
  await vi.dynamicImportSettled();
  objects.delete(gone.id);

  await confirm();

  const moved = perform.mock.lastCall?.[0].filter(({ op }) => op === 'set');
  expect(moved?.map(({ object }) => object)).toEqual([kept.id]);
});

it('NOT-11 AK2: with the panel closed should take the preview away and return to the former view', async () => {
  const notes = [note(), note()];
  const { open: start, showColumns, close } = open(notes);
  start('sort');
  showColumns([{ title: 'Tools', notes }]);
  await vi.dynamicImportSettled();

  close();

  expect(shown()).toEqual([]);
  expect(jumpTo).toHaveBeenCalledWith(home);
  expect(perform).not.toHaveBeenCalled();
  expect(focus).toHaveBeenCalledOnce();
});

it('NOT-12 AK1: with notes dealt to a frame should show them inside it', async () => {
  const [first, second, target] = [note(), note(), frame()];
  const { open: start, showDeal } = open([first, second, target]);
  start('deal');

  showDeal(new Map([[target as ObjectOf<'frame'>, [first.id, second.id]]]));
  await vi.dynamicImportSettled();

  const parents = shown().map(({ props }) => props.parent);
  expect(parents).toEqual([target.id, target.id]);
});

it('with nothing dealt should show nothing', () => {
  const { showDeal } = open([note(), note()]);

  showDeal(new Map());

  expect(shown()).toEqual([]);
});

it('with a single note or without the right to edit should offer nothing to arrange', () => {
  expect(open([note(), frame()]).canArrange.value).toBe(false);
  expect(open([note(), note()], false).canArrange.value).toBe(false);
  expect(open([note(), note()]).canArrange.value).toBe(true);
});

it('with the selection changed while the panel is open should keep to the notes it began with', () => {
  const notes = [note(), note()];
  const movable = shallowRef<BoardObject[]>(notes);
  const arranging = useArranging({ board: () => null, movable, mayEdit: () => true });
  arranging.open('deal');

  movable.value = [];

  expect(arranging.notes.value).toEqual(notes);
});
