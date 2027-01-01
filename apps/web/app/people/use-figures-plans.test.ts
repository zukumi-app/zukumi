import type { BoardObject } from '@zukumi/model';
import { assigneeProperty } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import {
  perform,
  preview,
  forgetCalls,
  forgetPage,
  now,
  beginAnew,
  openWithEngine,
  open,
  removed,
  listeners,
  overCanvas,
  pointerAt,
  keyOf,
  press,
} from './test-support/figures';

/** What makes somebody take care of an object nobody else was added to. */
const added = (person: string) => ({ [assigneeProperty(person)]: { rank: 'V00000' } });

beforeEach(forgetCalls);

afterEach(forgetPage);

beforeEach(beginAnew);

it('WRK-09 AK7: with a person chosen for several objects should change those that differ in one step', () => {
  const [note, card] = [boardObject('note'), boardObject('card', { assignee: 'tom' })];
  const done = boardObject('note', { assignee: 'mira' });
  const figures = open(note, card, done);

  figures.assign('mira', [note.id, card.id, done.id]);

  expect(perform).toHaveBeenCalledOnce();
  expect(perform.mock.lastCall?.[0]).toEqual([
    { op: 'set', object: note.id, props: added('mira') },
    { op: 'set', object: card.id, props: added('mira') },
  ]);
});

it('WRK-04 AK13: with nobody to be named should put nobody in charge', () => {
  now.assigning = 'unnamed';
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
  now.isOver = false;

  listeners.get('pointerup')?.(pointerAt(2000, 0));

  expect(preview.mock.lastCall?.[1]).toEqual([]);
  expect(perform).not.toHaveBeenCalled();
});

it('ZUG-10: with only the right to view should neither carry, hold nor place anybody', () => {
  const note = boardObject('note');
  const { figures, engine } = overCanvas(note);
  now.mayEdit = false;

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
  now.assigning = 'unnamed';
  const note = boardObject('note', { assignee: 'mira' });
  const { figures } = overCanvas(note);

  figures.dragOff('mira', note.id, pointerAt(300, 200));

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
  now.isOver = false;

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

it('WRK-09 AK2: with a person whose figure is there should put another one beside it', () => {
  const known = boardObject('person_figure', { person: 'mira' });
  const { figures, engine } = openWithEngine(null, [known]);

  engine.freePlace.mockReturnValue({ x: 400, y: 100 });
  figures.place('mira', null);

  const [created] = perform.mock.lastCall?.[0] ?? [];
  expect(created).toMatchObject({ op: 'create', props: { person: 'mira' } });
  expect(created?.object).not.toBe(known.id);
  expect(engine.camera.include).toHaveBeenCalledExactlyOnceWith([created?.object]);
});

it('WRK-09 AK2: with a figure put into a frame should leave the one that is there', () => {
  const known = boardObject('person_figure', { person: 'mira' });
  const frame = boardObject('frame', { x: 1000, y: 0, width: 800, height: 600 });
  const { figures } = openWithEngine(null, [known, frame]);

  figures.place('mira', frame.id);

  expect(perform.mock.lastCall?.[0]).toMatchObject([
    { op: 'create', props: { person: 'mira', parent: frame.id } },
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
