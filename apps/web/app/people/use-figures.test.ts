import type { BoardObject } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { boardObject, FakeEngine, mountSetup, viewOf } from '../board/test-support';
import type { AssigningState } from './assigning';
import { useFigures, type FiguresBoard } from './use-figures';

const perform = vi.fn<FiguresBoard['perform']>();
const preview = vi.fn<FiguresBoard['preview']>();

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

let assigning: AssigningState = 'on';
const refuse = vi.fn();
let chosen: readonly BoardObject[] = [];
let mayEdit = true;
let isOver = true;
beforeEach(() => {
  mayEdit = true;
  isOver = true;
  assigning = 'on';
  chosen = [];
});

function openWithEngine(
  host: HTMLElement | null,
  objects: readonly BoardObject[],
  isHidden: (id: string) => boolean = () => false,
) {
  const engine = new FakeEngine({ onIntent: vi.fn(), onState: vi.fn() });
  const board = { engine, session: { view: viewOf(...objects), isHidden }, preview, perform };
  const { result: figures, unmount } = mountSetup(() =>
    useFigures({
      board: () => board,
      host: shallowRef(host),
      mayEdit: () => mayEdit,
      assigning: () => assigning,
      refuse,
      chosen: () => chosen,
      isFixed: ({ props }) => props.locked,
    }),
  );
  return { figures, engine, unmount };
}
const open = (...objects: BoardObject[]) => openWithEngine(null, objects).figures;

const removed = vi.fn();
/** What the page does with events of the pointer, by their name. */
const listeners = new Map<string, (event: PointerEvent) => void>();

/** The pointer is over the canvas unless a test says otherwise. */
function overCanvas(...objects: BoardObject[]) {
  listeners.clear();
  vi.stubGlobal('addEventListener', (name: string, listener: (event: PointerEvent) => void) => {
    listeners.set(name, listener);
  });
  vi.stubGlobal('removeEventListener', removed);
  vi.stubGlobal('document', { elementFromPoint: () => null });
  const host = { contains: () => isOver, getBoundingClientRect: () => ({ x: 0, y: 0 }) };
  return openWithEngine(host as unknown as HTMLElement, objects);
}
const pointerAt = (clientX: number, clientY: number) =>
  ({ pointerId: 1, clientX, clientY }) as PointerEvent;

it('WRK-09 AK1: with a person held over a note should keep the figure in the hand', () => {
  const person = crypto.randomUUID();
  const [note, known] = [boardObject('note'), boardObject('person_figure', { person })];
  const { figures, engine } = overCanvas(note, known);
  engine.dropTargetAt.mockReturnValue({ object: note.id, at: { x: 300, y: 200 } });

  figures.drag(person, pointerAt(300, 200));

  const [shown] = preview.mock.lastCall?.[1] ?? [];
  expect(shown).toMatchObject({ kind: 'person_figure', props: { person } });
  expect(shown?.id).not.toBe(known.id);
});

it.each(['note', 'card', 'shape'] as const)(
  'WRK-09 AK1, AK10: with a person dropped on a %s of somebody else should put them in charge instead',
  (kind) => {
    const target = boardObject(kind, { assignee: 'tom' });
    const { figures, engine } = overCanvas(target);
    engine.dropTargetAt.mockReturnValue({ object: target.id, at: { x: 0, y: 0 } });
    figures.drag('mira', pointerAt(0, 0));

    listeners.get('pointerup')?.(pointerAt(0, 0));

    expect(perform).toHaveBeenCalledExactlyOnceWith(
      [{ op: 'set', object: target.id, props: { assignee: 'mira' } }],
      [target.id],
      [],
    );
  },
);

it('WRK-09 AK10: with a person dropped on one of several selected objects should give them all notes, cards and shapes', () => {
  const [note, card] = [boardObject('note'), boardObject('card', { assignee: 'tom' })];
  const shape = boardObject('shape');
  chosen = [note, card, shape, boardObject('text')];
  const { figures, engine } = overCanvas(...chosen);
  engine.dropTargetAt.mockReturnValue({ object: card.id, at: { x: 0, y: 0 } });
  figures.drag('mira', pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).toHaveBeenCalledExactlyOnceWith(
    [
      { op: 'set', object: note.id, props: { assignee: 'mira' } },
      { op: 'set', object: card.id, props: { assignee: 'mira' } },
      { op: 'set', object: shape.id, props: { assignee: 'mira' } },
    ],
    [note.id, card.id, shape.id],
    [],
  );
});

it('WRK-09 AK10: with a person dropped on a note beside the selected ones should only give them that', () => {
  const [note, selected] = [boardObject('note'), boardObject('note')];
  chosen = [selected];
  const { figures, engine } = overCanvas(note, selected);
  engine.dropTargetAt.mockReturnValue({ object: note.id, at: { x: 0, y: 0 } });
  figures.drag('mira', pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform.mock.lastCall?.[0]).toMatchObject([{ object: note.id }]);
});

it('OBJ-09 AK5: with a person in the hand should give them every note that is clicked, each in a step of its own', () => {
  const [first, second] = [boardObject('note', { assignee: 'tom' }), boardObject('card')];
  const { figures, engine } = overCanvas(first, second);
  figures.hold('mira');

  figures.giveToHeld(first.id);
  figures.giveToHeld(second.id);

  expect(engine.run).toHaveBeenCalledWith({ type: 'pick_objects', on: true });
  expect(perform.mock.calls.map(([operations]) => operations)).toEqual([
    [{ op: 'set', object: first.id, props: { assignee: 'mira' } }],
    [{ op: 'set', object: second.id, props: { assignee: 'mira' } }],
  ]);
});

it('OBJ-09 AK5: with a person in the hand should show the figure beside notes and only mark what is below', () => {
  const person = crypto.randomUUID();
  const note = boardObject('note');
  const { figures, engine } = overCanvas(note);
  figures.hold(person);
  listeners.get('pointermove')?.(pointerAt(10, 10));
  const beside = preview.mock.lastCall?.[1];
  engine.dropTargetAt.mockReturnValue({ object: note.id, at: { x: 0, y: 0 } });

  listeners.get('pointermove')?.(pointerAt(300, 200));

  expect(beside).toMatchObject([{ kind: 'person_figure', props: { person } }]);
  expect(preview.mock.lastCall?.[1]).toEqual([]);
  expect(engine.markTarget).toHaveBeenLastCalledWith(note.id);
});

it('OBJ-09 AK5: with something locked, a text or an own note clicked should change nothing', () => {
  const objects = [
    boardObject('note', { locked: true }),
    boardObject('text'),
    boardObject('note', { assignee: 'mira' }),
  ];
  const { figures } = overCanvas(...objects);
  figures.hold('mira');

  for (const { id } of objects) figures.giveToHeld(id);

  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-09 AK5: with the person let go should select with a click again and give nothing any more', () => {
  const note = boardObject('note');
  const { figures, engine } = overCanvas(note);
  figures.hold('mira');

  figures.letGo();
  figures.giveToHeld(note.id);

  expect(engine.run).toHaveBeenLastCalledWith({ type: 'pick_objects', on: false });
  expect(figures.held.value).toBeNull();
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-04 AK13: with nobody to be named should keep nobody in the hand', () => {
  assigning = 'unnamed';
  const { figures } = overCanvas();

  figures.hold('mira');

  expect(figures.held.value).toBeNull();
});

it('OBJ-09 AK6: with people put in charge should remember them, the last one first', () => {
  const note = boardObject('note');
  const figures = open(note);

  for (const person of ['tom', 'zoe', 'tom']) figures.assign(person, [note.id]);
  figures.assign(null, [note.id]);

  // The board of this test never changes, so each of them counts as new.
  expect(figures.recent.value).toEqual(['tom', 'zoe']);
});

it('WRK-04 AK2: with an own hidden note among several should put nobody in charge of that one', () => {
  const [note, secret] = [boardObject('note'), boardObject('note')];
  const { figures } = openWithEngine(null, [note, secret], (id) => id === secret.id);

  figures.assign('mira', [note.id, secret.id]);

  expect(perform.mock.lastCall?.[0]).toMatchObject([{ object: note.id }]);
});

it.each(['note', 'card', 'shape'] as const)(
  'WRK-09 AK10: with a person dropped on a %s they take care of already should change nothing',
  (kind) => {
    const target = boardObject(kind, { assignee: 'mira' });
    const { figures, engine } = overCanvas(target);
    engine.dropTargetAt.mockReturnValue({ object: target.id, at: { x: 0, y: 0 } });
    figures.drag('mira', pointerAt(0, 0));

    listeners.get('pointerup')?.(pointerAt(0, 0));

    expect(perform).not.toHaveBeenCalled();
  },
);

it.each(['note', 'card', 'shape'] as const)(
  'WRK-09 AK8: with a name dropped on another %s should hand it over in one step',
  (kind) => {
    const [from, onto] = [
      boardObject('note', { assignee: 'mira' }),
      boardObject(kind, { assignee: 'tom' }),
    ];
    const { figures, engine } = overCanvas(from, onto);
    engine.dropTargetAt.mockReturnValue({ object: onto.id, at: { x: 0, y: 0 } });
    figures.dragOff(from.id, pointerAt(0, 0));

    listeners.get('pointerup')?.(pointerAt(0, 0));

    expect(perform).toHaveBeenCalledExactlyOnceWith(
      [
        { op: 'set', object: from.id, props: { assignee: null } },
        { op: 'set', object: onto.id, props: { assignee: 'mira' } },
      ],
      [onto.id],
      [],
    );
  },
);

it('OBJ-09 AK7: with assigning turned off should explain a figure dropped on a note and change nothing', () => {
  assigning = 'off';
  const note = boardObject('note');
  const { figures, engine } = overCanvas(note);
  engine.dropTargetAt.mockReturnValue({ object: note.id, at: { x: 0, y: 0 } });
  figures.drag('mira', pointerAt(0, 0));
  const marked = engine.markTarget.mock.lastCall;

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(marked).toEqual([null]);
  expect(refuse).toHaveBeenCalledOnce();
  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-09 AK7: with assigning turned off should still put a figure on free space', () => {
  assigning = 'off';
  const person = crypto.randomUUID();
  const { figures } = overCanvas();
  figures.drag(person, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform.mock.lastCall?.[0]).toMatchObject([{ op: 'create', props: { person } }]);
  expect(refuse).not.toHaveBeenCalled();
});

it('OBJ-09 AK7: with assigning turned off should let a name be pulled off onto free space', () => {
  assigning = 'off';
  const note = boardObject('note', { assignee: 'mira' });
  const { figures } = overCanvas(note);
  figures.dragOff(note.id, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform.mock.lastCall?.[0]).toEqual([
    { op: 'set', object: note.id, props: { assignee: null } },
  ]);
});

it('OBJ-09 AK7: with assigning turned off should not let a name move to another note', () => {
  assigning = 'off';
  const [note, other] = [boardObject('note', { assignee: 'mira' }), boardObject('note')];
  const { figures, engine } = overCanvas(note, other);
  engine.dropTargetAt.mockReturnValue({ object: other.id, at: { x: 0, y: 0 } });
  figures.dragOff(note.id, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-09 AK7: with assigning turned off should only take people off and keep nobody in the hand', () => {
  assigning = 'off';
  const note = boardObject('note', { assignee: 'tom' });
  const { figures } = overCanvas(note);

  figures.assign('mira', [note.id]);
  figures.hold('mira');
  figures.assign(null, [note.id]);

  expect(figures.held.value).toBeNull();
  expect(perform.mock.calls.map(([operations]) => operations)).toEqual([
    [{ op: 'set', object: note.id, props: { assignee: null } }],
  ]);
});

it('WRK-09 AK1: with the button let go outside of the window should end the drag without a change', () => {
  const note = boardObject('note');
  const { figures, engine } = overCanvas(note);
  engine.dropTargetAt.mockReturnValue({ object: note.id, at: { x: 0, y: 0 } });
  figures.drag('mira', pointerAt(0, 0));

  // All that Firefox tells is a movement without any button.
  listeners.get('pointermove')?.({ ...pointerAt(10, 10), buttons: 0 });

  expect(preview.mock.lastCall?.[1]).toEqual([]);
  expect(engine.markTarget).toHaveBeenLastCalledWith(null);
  expect(removed).toHaveBeenCalledWith('pointerup', expect.anything());
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-04 AK13: with nobody to be named should not take notes and cards for a target', () => {
  assigning = 'unnamed';
  const { figures, engine } = overCanvas(boardObject('note'));

  figures.drag('mira', pointerAt(0, 0));

  expect(engine.dropTargetAt.mock.lastCall?.[1]).toEqual(['frame']);
});

it('WRK-09 AK8: with a name held over free space should show the figure and the note without it', () => {
  const person = crypto.randomUUID();
  const note = boardObject('note', { assignee: person });
  const { figures } = overCanvas(note);

  figures.dragOff(note.id, pointerAt(300, 200));

  expect(preview.mock.lastCall?.[1]).toMatchObject([
    { kind: 'person_figure', props: { person } },
    { id: note.id, props: { assignee: null } },
  ]);
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK8: with a name dropped on free space should leave the note to nobody in one step', () => {
  const note = boardObject('note', { assignee: 'mira' });
  const { figures } = overCanvas(note);
  figures.dragOff(note.id, pointerAt(300, 200));

  listeners.get('pointerup')?.(pointerAt(300, 200));

  expect(perform).toHaveBeenCalledExactlyOnceWith(
    [{ op: 'set', object: note.id, props: { assignee: null } }],
    [note.id],
    [],
  );
});

it('WRK-09 AK8: with a name dropped back on its note should change nothing', () => {
  const note = boardObject('note', { assignee: 'mira' });
  const { figures, engine } = overCanvas(note);
  engine.dropTargetAt.mockReturnValue({ object: note.id, at: { x: 0, y: 0 } });
  figures.dragOff(note.id, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK8: with the assignment gone during the drag should change nothing', () => {
  const { figures } = overCanvas(boardObject('note', { assignee: null }, { id: 'free' }));
  figures.dragOff('free', pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK7: with a person chosen for several objects should change those that differ in one step', () => {
  const [note, card] = [boardObject('note'), boardObject('card', { assignee: 'tom' })];
  const done = boardObject('note', { assignee: 'mira' });
  const figures = open(note, card, done);

  figures.assign('mira', [note.id, card.id, done.id]);

  expect(perform).toHaveBeenCalledOnce();
  expect(perform.mock.lastCall?.[0]).toEqual([
    { op: 'set', object: note.id, props: { assignee: 'mira' } },
    { op: 'set', object: card.id, props: { assignee: 'mira' } },
  ]);
});

it('WRK-04 AK13: with nobody to be named should put nobody in charge', () => {
  assigning = 'unnamed';
  const note = boardObject('note');

  open(note).assign('mira', [note.id]);

  expect(perform).not.toHaveBeenCalled();
});

const groups = [{ title: 'Group 1', people: ['mira', 'tom'] }];

it('WRK-10 AK2: with groups shown before they are made should say so until they are given up', () => {
  const figures = open();
  figures.previewGroups(groups);
  const during = figures.isPreviewed.value;

  figures.close();

  expect([during, figures.isPreviewed.value]).toEqual([true, false]);
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-10 AK2: with everybody to be put on the board should show the missing figures without saving', () => {
  const [known, missing] = [crypto.randomUUID(), crypto.randomUUID()];
  const { figures, engine } = openWithEngine(null, [
    boardObject('person_figure', { person: known }),
  ]);
  engine.gridPlaces.mockReturnValue([{ x: 400, y: 100 }]);

  figures.previewAll([known, missing]);

  expect(preview.mock.lastCall?.[1]).toMatchObject([
    { kind: 'person_figure', props: { person: missing, parent: null } },
  ]);
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-10 AK2: with people to be spread over frames should show them in there without saving', () => {
  const frame = boardObject('frame', { x: 0, y: 0, width: 800, height: 600 });
  const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
  const figures = open(frame);

  figures.previewFrames(new Map([[frame.id, [first, second]]]));

  expect(preview.mock.lastCall?.[1]).toMatchObject([
    { props: { person: first, parent: frame.id } },
    { props: { person: second, parent: frame.id } },
  ]);
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-10 AK1: with everybody put on the board should add one figure for each who has none', async () => {
  const { figures, engine } = openWithEngine(null, [
    boardObject('person_figure', { person: 'mira' }),
  ]);
  engine.gridPlaces.mockReturnValue([
    { x: 400, y: 100 },
    { x: 600, y: 100 },
  ]);
  figures.previewAll(['mira', 'tom', 'aylin']);

  await figures.confirm();

  expect(perform).toHaveBeenCalledOnce();
  expect(perform.mock.lastCall?.[0]).toMatchObject([
    { op: 'create', kind: 'person_figure', props: { person: 'tom' } },
    { op: 'create', kind: 'person_figure', props: { person: 'aylin' } },
  ]);
});

it('WRK-10 AK1: with groups confirmed should select their frames and not the figures in them', async () => {
  const known = boardObject('person_figure', { person: 'mira' });
  const figures = open(known);
  figures.previewGroups(groups);

  await figures.confirm();

  const [operations = [], selected] = perform.mock.lastCall ?? [];
  const frames = operations.filter((each) => each.op === 'create' && each.kind === 'frame');
  expect(selected).toEqual(frames.map((each) => ('object' in each ? each.object : null)));
  expect(figures.isPreviewed.value).toBe(false);
});

it('WRK-10 AK1: with people spread over frames should select all of their figures', async () => {
  const known = boardObject('person_figure', { person: 'mira' });
  const frame = boardObject('frame', { x: 0, y: 0, width: 800, height: 600 });
  const figures = open(known, frame);
  figures.previewFrames(new Map([[frame.id, ['mira', 'tom']]]));

  await figures.confirm();

  expect(perform.mock.lastCall?.[1]).toHaveLength(2);
  expect(perform.mock.lastCall?.[1]).toContain(known.id);
});

it('WRK-04 AK2: with an own hidden note in a frame should put a figure where it would be without it', () => {
  const frame = boardObject('frame', { x: 0, y: 0, width: 800, height: 600 });
  const secret = boardObject('note', { x: 20, y: 20, parent: frame.id });
  const placeWith = (objects: readonly BoardObject[], isHidden: (id: string) => boolean) => {
    const { figures, engine } = openWithEngine(null, objects, isHidden);
    engine.bounds.mockReturnValue({ x: 20, y: 20, width: 200, height: 200 });
    figures.place('mira', frame.id);
    const [operation] = perform.mock.lastCall?.[0] ?? [];
    return operation?.op === 'create' ? { ...operation.props } : null;
  };

  const without = placeWith([frame], () => false);
  const hidden = placeWith([frame, secret], (id) => id === secret.id);
  const counted = placeWith([frame, secret], () => false);

  expect(without).not.toBeNull();
  expect(hidden).toMatchObject({ x: without?.x, y: without?.y });
  expect(counted).not.toMatchObject({ x: without?.x, y: without?.y });
});

const keyOf = (key: string) => ({ key, stopPropagation: vi.fn() });
const press = (event: object) => listeners.get('keydown')?.(event as PointerEvent);

it('WRK-09 AK1: with Escape pressed should end the drag without a change and close nothing else', () => {
  const note = boardObject('note');
  const { figures, engine } = overCanvas(note);
  engine.dropTargetAt.mockReturnValue({ object: note.id, at: { x: 0, y: 0 } });
  figures.drag(crypto.randomUUID(), pointerAt(0, 0));
  const [other, escape] = [keyOf('a'), keyOf('Escape')];

  press(other);
  const isStillShown = preview.mock.lastCall?.[1].length === 1;
  press(escape);

  expect(isStillShown).toBe(true);
  expect(other.stopPropagation).not.toHaveBeenCalled();
  expect(escape.stopPropagation).toHaveBeenCalledOnce();
  expect(preview.mock.lastCall?.[1]).toEqual([]);
  expect(removed).toHaveBeenCalledWith('pointerup', expect.anything());
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK1: with a second finger on the screen should only follow the one that carries', () => {
  const { figures } = overCanvas();
  figures.drag(crypto.randomUUID(), pointerAt(0, 0));
  const before = preview.mock.calls.length;
  const second = { ...pointerAt(300, 200), pointerId: 2 };

  listeners.get('pointermove')?.(second);
  listeners.get('pointerup')?.(second);

  expect(preview.mock.calls).toHaveLength(before);
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK1: with a figure let go beside the canvas should change nothing', () => {
  const { figures } = overCanvas();
  figures.drag(crypto.randomUUID(), pointerAt(0, 0));
  isOver = false;

  listeners.get('pointerup')?.(pointerAt(2000, 0));

  expect(preview.mock.lastCall?.[1]).toEqual([]);
  expect(perform).not.toHaveBeenCalled();
});

it('ZUG-10: with only the right to view should neither carry, hold nor place anybody', () => {
  const note = boardObject('note');
  const { figures, engine } = overCanvas(note);
  mayEdit = false;

  figures.drag(crypto.randomUUID(), pointerAt(0, 0));
  figures.hold(crypto.randomUUID());
  figures.place('mira', null);
  figures.assign('mira', [note.id]);
  figures.previewAll(['mira']);

  expect(preview).not.toHaveBeenCalledWith('figure', [expect.anything()]);
  expect(figures.held.value).toBeNull();
  expect(figures.isPreviewed.value).toBe(false);
  expect(engine.run).not.toHaveBeenCalled();
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-04 AK13: with nobody to be named should not let a name be pulled off', () => {
  assigning = 'unnamed';
  const note = boardObject('note', { assignee: 'mira' });
  const { figures } = overCanvas(note);

  figures.dragOff(note.id, pointerAt(300, 200));

  expect(preview).not.toHaveBeenCalled();
  expect(listeners.has('pointerup')).toBe(false);
});

it('OBJ-09 AK5: with a finger instead of a pointer should show no figure beside the notes', () => {
  const { figures } = overCanvas();
  figures.hold(crypto.randomUUID());

  listeners.get('pointermove')?.({ ...pointerAt(10, 10), pointerType: 'touch' });

  expect(preview).not.toHaveBeenCalled();
});

it('OBJ-09 AK5: with the pointer beside the canvas should show no figure and mark nothing', () => {
  const { figures, engine } = overCanvas(boardObject('note'));
  figures.hold(crypto.randomUUID());
  isOver = false;

  listeners.get('pointermove')?.(pointerAt(2000, 10));

  expect(preview.mock.lastCall?.[1]).toEqual([]);
  expect(engine.markTarget).toHaveBeenLastCalledWith(null);
});

it('WRK-09 AK2: with a person without a figure placed should put it on free space and show it', () => {
  const person = crypto.randomUUID();
  const { figures, engine } = openWithEngine(null, []);
  engine.freePlace.mockReturnValue({ x: 400, y: 100 });

  figures.place(person, null);

  const [created] = perform.mock.lastCall?.[0] ?? [];
  expect(created).toMatchObject({ op: 'create', kind: 'person_figure', props: { person } });
  expect(engine.camera.include).toHaveBeenCalledExactlyOnceWith([created?.object]);
});

it('WRK-09 AK2: with a person whose figure is there should show it and create no second one', () => {
  const known = boardObject('person_figure', { person: 'mira' });
  const { figures, engine } = openWithEngine(null, [known]);

  figures.place('mira', null);

  expect([figures.has('mira'), figures.has('tom')]).toEqual([true, false]);
  expect(engine.camera.include).toHaveBeenCalledExactlyOnceWith([known.id]);
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK2: with a figure put into a frame should move the one that is there', () => {
  const known = boardObject('person_figure', { person: 'mira' });
  const frame = boardObject('frame', { x: 1000, y: 0, width: 800, height: 600 });
  const { figures } = openWithEngine(null, [known, frame]);

  figures.place('mira', frame.id);

  expect(perform.mock.lastCall?.[0]).toMatchObject([
    { op: 'set', object: known.id, props: { parent: frame.id } },
  ]);
});

it('WRK-10 AK2: with nobody to be spread or grouped should show nothing', () => {
  const figures = open(boardObject('note', {}, { id: 'note' }));

  figures.previewGroups([]);
  const withoutGroups = figures.isPreviewed.value;
  figures.previewFrames(new Map([['note', ['mira']]]));

  expect([withoutGroups, figures.isPreviewed.value]).toEqual([false, false]);
});

it('OBJ-09 AK5: with the board left should let go of the person in the hand and stop listening', () => {
  const { figures, engine, unmount } = overCanvas();
  figures.hold(crypto.randomUUID());

  unmount();

  expect(figures.held.value).toBeNull();
  expect(engine.run).toHaveBeenLastCalledWith({ type: 'pick_objects', on: false });
  expect(removed).toHaveBeenCalledWith('pointermove', expect.anything());
});

it('WRK-09 AK1: with the board left during a drag should stop following the pointer', () => {
  const { figures, unmount } = overCanvas();
  figures.drag(crypto.randomUUID(), pointerAt(0, 0));

  unmount();

  expect(preview.mock.lastCall?.[1]).toEqual([]);
  expect(removed).toHaveBeenCalledWith('pointerup', expect.anything());
});
