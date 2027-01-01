import { emptyTextField, kinds, plainText, type Operation } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  jonas,
  MemoryHiddenNotes,
  newId,
  noteProps,
  openTab,
  pass,
  startTab,
} from '../connection/test-support';
import { framesInOrder } from '../frames/frame-order';
import * as hidingCode from '../rounds/hidden-writing';
import { Desk } from './desk';
import { boardObject, FakeEngine } from './test-support';
import { laptop, server, startServer, openDesk, create } from './test-support/open-desk';

beforeEach(startServer);

it('BAR-05 AK2: with changes of someone else should count their objects, not the own ones', async () => {
  const { engine, listener } = await openDesk();
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  create(engine);
  await pass();
  expect(listener.othersChanged).not.toHaveBeenCalled();

  other.session.perform({
    operations: [newId(), newId()].map((object) => ({
      op: 'create',
      object,
      kind: 'note',
      props: noteProps(),
    })),
  });
  await pass();

  expect(listener.othersChanged).toHaveBeenCalledExactlyOnceWith(2);
});

it('BAR-05 AK2: with a change of someone else while the own connection was cut should show it without counting it', async () => {
  const { desk, listener } = await openDesk();
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  server.disconnect();
  server.isReachable = true;
  other.session.reconnect();
  await pass(100);
  const missed = newId();

  other.session.perform({
    operations: [{ op: 'create', object: missed, kind: 'note', props: noteProps() }],
  });
  await pass(3_000);

  expect(desk.session?.view.get(missed)).toBeDefined();
  expect(listener.othersChanged).not.toHaveBeenCalled();
});

it('ZUS-07 AK1: with the comment tool on an object should name the object, else the place', async () => {
  const { engine, listener } = await openDesk();

  engine.intend({ type: 'comment', at: { x: 1, y: 2 }, object: 'note' });
  engine.intend({ type: 'comment', at: { x: 3, y: 4 }, object: null });

  expect(listener.comment.mock.calls).toEqual([
    [{ type: 'object', object: 'note' }],
    [{ type: 'point', at: { x: 3, y: 4 } }],
  ]);
});

it('ZFL-16 AK1: with copies laid down should tell the page which objects and how far', async () => {
  const { engine, listener } = await openDesk();

  engine.intend({ type: 'duplicate', objects: ['a'], by: { x: 30, y: 0 } });

  expect(listener.duplicate).toHaveBeenCalledExactlyOnceWith(['a'], { x: 30, y: 0 });
});

it('OBJ-01 AK3: with a box pressed on the canvas should pass on which one, and how it shall be', async () => {
  const { engine, listener } = await openDesk();
  const pressed = {
    type: 'check',
    object: 'a',
    field: 'text',
    paragraph: 2,
    checked: true,
  } as const;

  engine.intend(pressed);

  expect(listener.check).toHaveBeenCalledExactlyOnceWith(pressed);
});

it('SVE-04 AK2: with objects deleted before the board was opened should bring them back', async () => {
  const earlier = await openDesk();
  const notes = [create(earlier.engine, 0), create(earlier.engine, 300)];
  earlier.engine.intend({
    type: 'commit',
    operations: notes.map((object) => ({ op: 'delete', object })),
    select: [],
  });
  await pass();
  earlier.desk.close();
  const { desk } = await openDesk({ person: jonas });

  desk.perform(
    notes.map((object) => ({ op: 'restore', object })),
    [],
  );
  await pass();

  expect(notes.map((id) => desk.session?.view.get(id)?.props.x)).toEqual([0, 300]);
});

it('with redo should repeat the step and select what it was about', async () => {
  const { desk, engine } = await openDesk();
  const note = create(engine);
  desk.undo();
  const afterUndo = desk.session?.view.get(note);

  const hasDone = desk.redo();

  expect(hasDone).toBe(true);
  expect(afterUndo).toBeUndefined();
  expect(engine.state.selection).toEqual([note]);
});

it('UX 5.3: with a selected object changed should leave the selection as the person has made it', async () => {
  const { desk, engine } = await openDesk();
  const note = create(engine);
  engine.show({ selection: [note], selectedBy: 'pointer' });
  engine.select.mockClear();

  desk.perform([{ op: 'set', object: note, props: { color: 'mint' } }]);

  expect(engine.select).not.toHaveBeenCalled();
  expect(engine.state).toMatchObject({ selection: [note], selectedBy: 'pointer' });
});

it('with a selected object changed should select it again when that is taken back', async () => {
  const { desk, engine } = await openDesk();
  const note = create(engine);
  desk.perform([{ op: 'set', object: note, props: { color: 'mint' } }]);
  engine.show({ selection: [] });

  desk.undo();

  expect(engine.state.selection).toEqual([note]);
});

it('ZFL-09 AK4: with a deletion that needs an answer should leave the objects until it is given', async () => {
  const { desk, engine, listener } = await openDesk();
  const note = create(engine);
  const remove = () => {
    engine.intend({ type: 'commit', operations: [{ op: 'delete', object: note }], select: [] });
    return true;
  };
  engine.run.mockImplementation(remove);
  listener.mayDelete.mockReturnValue(false);

  remove();

  expect(listener.mayDelete.mock.lastCall?.[0].map(({ id }) => id)).toEqual([note]);
  expect(desk.session?.view.get(note)).toBeDefined();

  desk.delete([note]);

  expect(engine.select).toHaveBeenCalledWith([note]);
  expect(desk.session?.view.get(note)).toBeUndefined();
});

it('ZFL-09 AK4: with a change that deletes nothing should ask nobody', async () => {
  const { engine, listener } = await openDesk();

  create(engine);

  expect(listener.mayDelete).not.toHaveBeenCalled();
});

it('with a command that changes nothing should neither save nor confirm anything', async () => {
  const { desk, engine, listener } = await openDesk();

  desk.perform([]);

  expect(listener.committed).not.toHaveBeenCalled();
  expect(engine.select).not.toHaveBeenCalled();
});

it('with the page left while the board was loading should not stay connected', async () => {
  const stop = vi.fn();
  const saveView = vi.fn<() => void>();
  const desk = new Desk({
    createEngine: (handlers) => new FakeEngine(handlers),
    openSession: async (events) => {
      const { session } = await openTab(server, { events });
      return Object.assign(session, { stop });
    },
    nameOf: ({ name }) => name,
    linked: null,
    lastView: null,
    canvasSize: () => laptop,
    saveView,
    listener: (await openDesk()).listener,
  });
  const opening = desk.open();

  desk.close();
  await opening;

  expect(stop).toHaveBeenCalledTimes(1);
  expect(saveView).not.toHaveBeenCalled();
});

it('with something for the page to do should pass it on as the canvas reports it', async () => {
  const { engine, listener } = await openDesk();
  const object = boardObject('note');
  const write = { type: 'write', object, field: 'text', draft: false, caret: 'end' } as const;
  const menu = { type: 'menu', at: { x: 1, y: 2 }, objects: [object.id] } as const;

  engine.intend(write);
  engine.intend({ ...menu, objects: [...menu.objects] });
  engine.intend({ type: 'stop_writing' });
  engine.intend({ type: 'pin', pin: 'talk-1' });
  engine.intend({ type: 'nothing_beyond', axis: 'y' });

  expect(listener.write).toHaveBeenCalledExactlyOnceWith(write);
  expect(listener.menu).toHaveBeenCalledExactlyOnceWith(menu);
  expect(listener.stopWriting).toHaveBeenCalledTimes(1);
  expect(listener.pin).toHaveBeenCalledExactlyOnceWith('talk-1');
  expect(listener.nothingBeyond).toHaveBeenCalledExactlyOnceWith('y');
});

it('OBJ-04 AK15: with a text the canvas has moved to another place should save it, in one step', async () => {
  const { desk, engine } = await openDesk();
  const [from, to] = [create(engine), newId()];
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Yes' }] }],
  };
  const empty = { type: 'doc' as const, content: [{ type: 'paragraph' as const }] };
  engine.intend({
    type: 'commit',
    operations: [{ op: 'set', object: from, props: { color: 'mint' } }],
    select: [from],
    texts: [{ object: from, field: 'text', content }],
  });
  await pass();
  const textOf = (id: string) => {
    const saved = desk.session?.view.get(id)?.texts['text']?.content;
    return saved === undefined ? null : plainText(saved);
  };

  engine.intend({
    type: 'commit',
    operations: [{ op: 'create', object: to, kind: 'note', props: noteProps() }],
    select: [to],
    texts: [
      { object: to, field: 'text', content },
      { object: from, field: 'text', content: empty },
    ],
  });
  await pass();
  const moved = [textOf(from), textOf(to)];
  desk.undo();
  await pass();

  expect(moved).toEqual(['', 'Yes']);
  expect([textOf(from), textOf(to)]).toEqual(['Yes', null]);
});

it('ZFL-02 AK1: with the bars known before the board should fit everything only once', async () => {
  const toolbar = { x: 400, y: 600, width: 460, height: 72 };
  const { desk, engine } = await openDesk({ obstacles: [toolbar] });

  desk.setObstacles([{ ...toolbar, y: 500 }]);

  expect(engine.camera.show).toHaveBeenCalledExactlyOnceWith('all');
});

it('ZFL-02 AK4: with the board loaded again should not move it under the person', async () => {
  const { engine } = await openDesk();
  const moved = { center: { x: 900, y: 0 }, zoom: 1 };
  engine.camera.view = moved;

  server.board.startNewEpoch();
  await pass(3_000);

  expect(engine.setDocument).toHaveBeenCalledTimes(2);
  expect(engine.camera.show).toHaveBeenCalledExactlyOnceWith('all');
  expect(engine.camera.view).toEqual(moved);
});

it('ZFL-02 AK4: with objects to show that would be too small to read should begin at their corner', async () => {
  const boundsOf = () => ({ x: 0, y: 0, width: 40_000, height: 40_000 });
  const { desk, engine } = await openDesk({ boundsOf });
  const note = create(engine);
  engine.camera.show.mockClear();
  engine.camera.show.mockImplementation(() => {
    engine.camera.view = { center: { x: 20_000, y: 20_000 }, zoom: 0.02 };
  });

  desk.showReadably([note]);

  expect(engine.camera.show.mock.calls).toEqual([[[note]], [[note]]]);
  expect(engine.camera.view.zoom).toBe(0.25);
});

it('OBJ-05 AK2: with a new frame should put it behind all others', async () => {
  const { desk } = await openDesk();
  const [first, second] = [newId(), newId()];
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  desk.perform([{ op: 'create', object: first, kind: 'frame', props }]);

  desk.perform([{ op: 'create', object: second, kind: 'frame', props }]);

  const objects = [first, second].flatMap((id) => desk.session?.view.get(id) ?? []);
  expect(framesInOrder(objects.toReversed()).map(({ id }) => id)).toEqual([first, second]);
});

it('ZFL-13 AK3: with typing taken back should leave the text to its field and the selection alone', async () => {
  const { desk, engine, listener } = await openDesk();
  const object = create(engine);
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Yes' }] }],
  };
  const update = textUpdateFrom(content, emptyTextField(object));
  desk.session?.perform({
    operations: [{ op: 'text', object, field: 'text', generation: object, update }],
    phase: { object, field: 'text', phase: 'typing' },
  });
  engine.select.mockClear();

  const hasDone = desk.undo();

  expect(hasDone).toBe(true);
  expect(listener.revertText).toHaveBeenCalledExactlyOnceWith('typing', 'undo');
  expect(engine.select).not.toHaveBeenCalled();
});

it('ZFL-09 AK4: with an object somebody else has deleted meanwhile should not ask about it', async () => {
  const { engine, listener } = await openDesk();

  engine.intend({ type: 'commit', operations: [{ op: 'delete', object: newId() }], select: [] });

  expect(listener.mayDelete).not.toHaveBeenCalled();
});

it('OBJ-04, WRK-09 AK7: with a choice to offer should pass it on as the canvas reports it', async () => {
  const { engine, listener } = await openDesk();
  const at = { x: 1, y: 2 };
  const connector: Extract<Operation, { op: 'create'; kind: 'connector' }> = {
    op: 'create',
    object: newId(),
    kind: 'connector',
    props: { ...kinds.connector.defaults(), x: 0, y: 0, order: 'V00000' },
  };
  const offer = { type: 'offer_target', at, from: 'note', connector } as const;
  const choose = { type: 'choose_assignee', object: 'note', at } as const;
  const take = { type: 'take_assignee', object: 'note', person: 'mira', pointer: 1, at } as const;

  for (const intent of [offer, choose, take]) engine.intend(intent);
  engine.intend({ type: 'pick', object: 'note' });
  engine.intend({ type: 'give', person: 'mira', object: 'note' });

  expect(listener.offerTarget).toHaveBeenCalledExactlyOnceWith(offer);
  expect(listener.chooseAssignee).toHaveBeenCalledExactlyOnceWith(choose);
  expect(listener.takeAssignee).toHaveBeenCalledExactlyOnceWith(take);
  expect(listener.pick).toHaveBeenCalledExactlyOnceWith('note');
  expect(listener.give).toHaveBeenCalledExactlyOnceWith('mira', 'note');
});

it('WRK-04 AK2: with a hidden note not saved before a reload should tell the canvas from its first moment that nobody else sees it', async () => {
  const hiddenNotes = new MemoryHiddenNotes();
  const note = newId();
  const look = { format: 'normal', scale: 1, color: 'straw' } as const;
  const content = { type: 'doc' as const, content: [{ type: 'paragraph' as const }] };
  hiddenNotes.notes.set(note, {
    draft: { round: newId(), id: note, version: 1, place: { x: 0, y: 0 }, look, content },
    ...{ wasSaved: false, names: 'shown', createdAt: Date.now(), addedAs: null },
  });
  const known: (boolean | undefined)[] = [];
  // As early as possible, with all code there already.
  await import('../rounds/text-field-from');

  await openDesk({
    prepare: (engine, desk) => {
      // The canvas asks as soon as it hears of an object.
      engine.invalidate.mockImplementation((ids) => {
        if (ids.has(note)) known.push(desk().session?.isHidden(note));
      });
    },
    open: (at, options) =>
      startTab(at, {
        ...options,
        hiddenNotes,
        ports: { loadHiding: () => Promise.resolve(hidingCode) },
      }),
  });
  await vi.dynamicImportSettled();
  await pass();

  expect(known.length).toBeGreaterThan(0);
  expect(new Set(known)).toEqual(new Set([true]));
});

it('WRK-04 AK15: with a change that had to wait until after a round without names should pass its round on', async () => {
  const { desk } = await openDesk();
  await pass();
  if (desk.session === null) throw new Error('The board is not open');
  const performed = vi.spyOn(desk.session, 'perform');
  const round = newId();
  desk.setIncognito({ unnamedBy: round });
  const { unnamedBy } = desk;
  desk.setIncognito(null);

  desk.perform(
    [{ op: 'create', object: newId(), kind: 'note', props: noteProps() }],
    [],
    [],
    unnamedBy,
  );

  expect(performed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ unnamedBy: round }));
});
