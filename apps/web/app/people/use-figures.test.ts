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
} from './test-support/figures';

/** What makes somebody take care of an object nobody else was added to. */
const added = (person: string) => ({ [assigneeProperty(person)]: { rank: 'V00000' } });

beforeEach(forgetCalls);

afterEach(forgetPage);

beforeEach(beginAnew);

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

it('WRK-09 AK2: with a person dragged onto the board twice should put two figures there', () => {
  const person = crypto.randomUUID();
  const known = boardObject('person_figure', { person });
  const { figures } = overCanvas(known);
  figures.drag(person, pointerAt(300, 200));

  listeners.get('pointerup')?.(pointerAt(300, 200));

  const [created] = perform.mock.lastCall?.[0] ?? [];
  expect(created).toMatchObject({ op: 'create', props: { person } });
  expect(created?.object).not.toBe(known.id);
});

it.each(['note', 'card', 'shape'] as const)(
  'WRK-09 AK1, AK10: with a person dropped on a %s of somebody else should put them in charge as well',
  (kind) => {
    const target = boardObject(kind, { assignee: 'tom' });
    const { figures, engine } = overCanvas(target);
    engine.dropTargetAt.mockReturnValue({ object: target.id, at: { x: 0, y: 0 } });
    figures.drag('mira', pointerAt(0, 0));

    listeners.get('pointerup')?.(pointerAt(0, 0));

    expect(perform).toHaveBeenCalledExactlyOnceWith(
      [{ op: 'set', object: target.id, props: added('mira') }],
      [target.id],
      [],
    );
  },
);

it('WRK-09 AK10: with a person dropped on one of several selected objects should give them all notes, cards and shapes', () => {
  const [note, card] = [boardObject('note'), boardObject('card', { assignee: 'tom' })];
  const shape = boardObject('shape');
  now.chosen = [note, card, shape, boardObject('text')];
  const { figures, engine } = overCanvas(...now.chosen);
  engine.dropTargetAt.mockReturnValue({ object: card.id, at: { x: 0, y: 0 } });
  figures.drag('mira', pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).toHaveBeenCalledExactlyOnceWith(
    [
      { op: 'set', object: note.id, props: added('mira') },
      { op: 'set', object: card.id, props: added('mira') },
      { op: 'set', object: shape.id, props: added('mira') },
    ],
    [note.id, card.id, shape.id],
    [],
  );
});

it('WRK-09 AK10: with a person dropped on a note beside the selected ones should only give them that', () => {
  const [note, selected] = [boardObject('note'), boardObject('note')];
  now.chosen = [selected];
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
    [{ op: 'set', object: first.id, props: added('mira') }],
    [{ op: 'set', object: second.id, props: added('mira') }],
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
  now.assigning = 'unnamed';
  const { figures } = overCanvas();

  figures.hold('mira');

  expect(figures.held.value).toBeNull();
});

it('OBJ-09 AK6: with people put in charge should remember them, the last one first', () => {
  const note = boardObject('note');
  const figures = open(note);

  for (const person of ['tom', 'zoe', 'tom']) figures.assign(person, [note.id]);
  figures.release(null, [note.id]);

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
    figures.dragOff('mira', from.id, pointerAt(0, 0));

    listeners.get('pointerup')?.(pointerAt(0, 0));

    expect(perform).toHaveBeenCalledExactlyOnceWith(
      [
        { op: 'set', object: from.id, props: { assignee: null } },
        { op: 'set', object: onto.id, props: added('mira') },
      ],
      [onto.id],
      [],
    );
  },
);

it('OBJ-09 AK7: with assigning turned off should not take notes and cards for a target', () => {
  now.assigning = 'off';
  const { figures, engine } = overCanvas(boardObject('note'));

  figures.drag('mira', pointerAt(0, 0));

  expect(engine.dropTargetAt.mock.lastCall?.[1]).toEqual(['frame']);
});

it('OBJ-09 AK7: with assigning turned off should still put a figure on free space', () => {
  now.assigning = 'off';
  const person = crypto.randomUUID();
  const { figures } = overCanvas();
  figures.drag(person, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform.mock.lastCall?.[0]).toMatchObject([{ op: 'create', props: { person } }]);
});

it('OBJ-09 AK7: with assigning turned off should let a name be pulled off onto free space', () => {
  now.assigning = 'off';
  const note = boardObject('note', { assignee: 'mira' });
  const { figures } = overCanvas(note);
  figures.dragOff('mira', note.id, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform.mock.lastCall?.[0]).toEqual([
    { op: 'set', object: note.id, props: { assignee: null } },
  ]);
});

it('OBJ-09 AK7: with assigning turned off should not let a name move to another note', () => {
  now.assigning = 'off';
  const [note, other] = [boardObject('note', { assignee: 'mira' }), boardObject('note')];
  const { figures, engine } = overCanvas(note, other);
  engine.dropTargetAt.mockReturnValue({ object: other.id, at: { x: 0, y: 0 } });
  figures.dragOff('mira', note.id, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-09 AK7: with assigning turned off should only take people off and keep nobody in the hand', () => {
  now.assigning = 'off';
  const note = boardObject('note', { assignee: 'tom' });
  const { figures } = overCanvas(note);

  figures.assign('mira', [note.id]);
  figures.hold('mira');
  figures.release(null, [note.id]);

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
  now.assigning = 'unnamed';
  const { figures, engine } = overCanvas(boardObject('note'));

  figures.drag('mira', pointerAt(0, 0));

  expect(engine.dropTargetAt.mock.lastCall?.[1]).toEqual(['frame']);
});

it('WRK-09 AK8: with a name held over free space should show the figure and the note without it', () => {
  const person = crypto.randomUUID();
  const note = boardObject('note', { assignee: person });
  const { figures } = overCanvas(note);

  figures.dragOff(person, note.id, pointerAt(300, 200));

  expect(preview.mock.lastCall?.[1]).toMatchObject([
    { kind: 'person_figure', props: { person } },
    { id: note.id, props: { assignee: null } },
  ]);
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK8: with a name dropped on free space should leave the note to nobody in one step', () => {
  const note = boardObject('note', { assignee: 'mira' });
  const { figures } = overCanvas(note);
  figures.dragOff('mira', note.id, pointerAt(300, 200));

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
  figures.dragOff('mira', note.id, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK8: with the assignment gone during the drag should change nothing', () => {
  const { figures } = overCanvas(boardObject('note', { assignee: null }, { id: 'free' }));
  figures.dragOff('mira', 'free', pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).not.toHaveBeenCalled();
});

it('WRK-09 AK8: with one of several circles dropped on another note should take only this person along', () => {
  const [tom, zoe] = [crypto.randomUUID(), crypto.randomUUID()];
  const from = boardObject('note', { assignee: 'mira', ...added(tom), ...added(zoe) });
  const onto = boardObject('note');
  const { figures, engine } = overCanvas(from, onto);
  engine.dropTargetAt.mockReturnValue({ object: onto.id, at: { x: 0, y: 0 } });
  figures.dragOff(tom, from.id, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform.mock.lastCall?.[0]).toEqual([
    { op: 'set', object: from.id, props: { [assigneeProperty(tom)]: null } },
    { op: 'set', object: onto.id, props: added(tom) },
  ]);
});

it('WRK-09 AK8: with a name dropped on a note that takes nobody more should leave it where it was', () => {
  const ten = Array.from({ length: 10 }, () => added(crypto.randomUUID()));
  const from = boardObject('note', { assignee: 'mira' });
  const onto = boardObject('note', Object.fromEntries(ten.flatMap(Object.entries)));
  const { figures, engine } = overCanvas(from, onto);
  engine.dropTargetAt.mockReturnValue({ object: onto.id, at: { x: 0, y: 0 } });
  figures.dragOff('mira', from.id, pointerAt(0, 0));

  listeners.get('pointerup')?.(pointerAt(0, 0));

  expect(perform).not.toHaveBeenCalled();
});
