import {
  emptyTextField,
  kinds,
  plainText,
  type BoardView,
  type Operation,
  type Rect,
  type VisitedView,
} from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  jonas,
  MemoryHiddenNotes,
  mira,
  newId,
  noteProps,
  openTab,
  pass,
  startTab,
  TestServer,
} from '../connection/test-support';
import { whenSaved } from '../connection/saved-objects';
import { framesInOrder } from '../frames/frame-order';
import * as hidingCode from '../rounds/hidden-writing';
import { Desk, type DeskListener } from './desk';
import { boardObject, FakeEngine } from './test-support';

const laptop = { width: 1280, height: 744 };
const phone = { width: 390, height: 788 };
const lastView = { center: { x: 5, y: 6 }, zoom: 2 };
let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

async function openDesk({
  lastView = null as VisitedView | null,
  canvas = laptop,
  linked = null as string | null,
  person = mira,
  /** The engine has drawn the empty canvas before the board arrives. */
  hasDrawn = false,
  boundsOf = (() => null) as (id: string) => Rect | null,
  prepare = (() => undefined) as (engine: FakeEngine, desk: () => Desk) => void,
  open = openTab,
  /** The bars known before the board arrives. */
  obstacles = [] as readonly Rect[],
} = {}) {
  let engine: FakeEngine | undefined;
  const saveView = vi.fn<(view: BoardView) => void>();
  const listener = {
    engineChanged: vi.fn<DeskListener['engineChanged']>(),
    sessionChanged: vi.fn<DeskListener['sessionChanged']>(),
    stepped: vi.fn<DeskListener['stepped']>(),
    committed: vi.fn<DeskListener['committed']>(),
    kept: vi.fn<DeskListener['kept']>(),
    changed: vi.fn<DeskListener['changed']>(),
    revertText: vi.fn<DeskListener['revertText']>(),
    write: vi.fn<DeskListener['write']>(),
    stopWriting: vi.fn<DeskListener['stopWriting']>(),
    linkBroken: vi.fn<DeskListener['linkBroken']>(),
    menu: vi.fn<DeskListener['menu']>(),
    offerTarget: vi.fn<DeskListener['offerTarget']>(),
    nothingBeyond: vi.fn<DeskListener['nothingBeyond']>(),
    check: vi.fn<DeskListener['check']>(),
    chooseAssignee: vi.fn<DeskListener['chooseAssignee']>(),
    takeAssignee: vi.fn<DeskListener['takeAssignee']>(),
    pick: vi.fn<DeskListener['pick']>(),
    duplicate: vi.fn<DeskListener['duplicate']>(),
    mayDelete: vi.fn<DeskListener['mayDelete']>(() => true),
    boardChanged: vi.fn<DeskListener['boardChanged']>(),
    rejected: vi.fn<DeskListener['rejected']>(),
    pictureMissing: vi.fn<DeskListener['pictureMissing']>(),
    workshopMessage: vi.fn<DeskListener['workshopMessage']>(),
    talkMessage: vi.fn<DeskListener['talkMessage']>(),
    comment: vi.fn<DeskListener['comment']>(),
    pin: vi.fn<DeskListener['pin']>(),
    hidden: vi.fn<DeskListener['hidden']>(),
    addedOpenly: vi.fn<DeskListener['addedOpenly']>(),
    placed: vi.fn<DeskListener['placed']>(),
    revealed: vi.fn<DeskListener['revealed']>(),
    unnamed: vi.fn<DeskListener['unnamed']>(),
    storageFailed: vi.fn<DeskListener['storageFailed']>(),
    othersChanged: vi.fn<DeskListener['othersChanged']>(),
  };
  const desk: Desk = new Desk({
    createEngine: (handlers) => {
      engine = new FakeEngine(handlers);
      engine.bounds.mockImplementation(boundsOf);
      prepare(engine, () => desk);
      return engine;
    },
    openSession: async (events) => {
      if (hasDrawn) engine?.show({});
      return (await open(server, { person, events })).session;
    },
    nameOf: ({ name }) => `${name}, as shown`,
    linked,
    lastView,
    canvasSize: () => canvas,
    saveView,
    listener,
  });
  desk.setObstacles(obstacles);
  await desk.open();
  await pass();
  if (engine === undefined) throw new Error('No engine was created');
  return { desk, engine, listener, saveView };
}

function create(engine: FakeEngine, x = 0): string {
  const object = newId();
  const props = noteProps({ x });
  engine.intend({
    type: 'commit',
    operations: [{ op: 'create', object, kind: 'note', props }],
    select: [object],
  });
  return object;
}

it('ZUS-04 AK3: with a note made offline should let requests about it go once it is saved, and none after closing', async () => {
  const { desk, engine } = await openDesk();
  server.disconnect();
  const sent = vi.fn();
  void whenSaved(create(engine), 'waits').then(sent);
  await pass(3_000);
  const whileOffline = sent.mock.calls.length;

  server.isReachable = true;
  await pass(12_000);
  const afterwards = sent.mock.calls.length;
  void whenSaved(create(engine), 'waits').then(sent);
  desk.close();
  await pass(1_000);

  expect([whileOffline, afterwards, sent.mock.calls.length]).toEqual([0, 1, 1]);
});

it('ZFL-02 AK4: with an earlier visit should open where the person was', async () => {
  const { engine } = await openDesk({ lastView });

  expect(engine.camera.jumpTo).toHaveBeenCalledExactlyOnceWith(lastView);
  expect(engine.camera.show).not.toHaveBeenCalled();
});

it('ZFL-02 AK4: with a similar canvas should open with the same middle and zoom', async () => {
  const { engine } = await openDesk({
    lastView: { ...lastView, size: { width: 1440, height: 800 } },
  });

  expect(engine.camera.jumpTo).toHaveBeenCalledExactlyOnceWith(lastView);
});

it.each([
  ['from a phone to a laptop', phone, laptop],
  ['from a laptop to a phone', laptop, phone],
])(
  'ZFL-02 AK4: with the visit moved %s should fit what was in view',
  async (_case, size, canvas) => {
    const { engine: first } = await openDesk();
    const [near, far] = [create(first), create(first, 90_000)];
    await pass();
    const boundsOf = (id: string) => ({
      x: id === near ? 0 : 90_000,
      y: 0,
      width: 200,
      height: 200,
    });
    const visited = { center: { x: 0, y: 0 }, zoom: 0.2, size };

    const { engine } = await openDesk({ lastView: visited, canvas, boundsOf });

    expect(engine.camera.show).toHaveBeenCalledExactlyOnceWith([near]);
    expect(engine.camera.show).not.toHaveBeenCalledWith(expect.arrayContaining([far]));
  },
);

it('ZFL-02 AK4: with little in view on the other canvas should not zoom in beyond the full size', async () => {
  const { engine: first } = await openDesk();
  create(first);
  await pass();
  const boundsOf = () => ({ x: 0, y: 0, width: 200, height: 200 });
  const visited = { center: { x: 100, y: 100 }, zoom: 1.4, size: phone };

  const { engine } = await openDesk({
    lastView: visited,
    boundsOf,
    prepare: ({ camera }) => {
      camera.show.mockImplementation(() => {
        camera.view = { center: { x: 100, y: 100 }, zoom: 1.5 };
      });
    },
  });

  expect(engine.camera.view).toEqual({ center: { x: 100, y: 100 }, zoom: 1 });
});

it('ZFL-02 AK4: with an empty place in view on the other canvas should keep its middle and zoom', async () => {
  const visited = { center: { x: 5_000, y: 0 }, zoom: 0.5, size: phone };

  const { engine } = await openDesk({ lastView: visited });

  expect(engine.camera.show).not.toHaveBeenCalled();
  expect(engine.camera.view).toEqual({ center: { x: 5_000, y: 0 }, zoom: 0.5 });
});

it('ZFL-02 AK4: with only a part of an object in view on the other canvas should show that area', async () => {
  const { engine: first } = await openDesk();
  create(first);
  await pass();
  const boundsOf = () => ({ x: -5_000, y: -5_000, width: 10_000, height: 10_000 });
  const visited = { center: { x: 0, y: 0 }, zoom: 1, size: laptop };

  const { engine } = await openDesk({ lastView: visited, canvas: phone, boundsOf });

  expect(engine.camera.show).not.toHaveBeenCalled();
  expect(engine.camera.view.center).toEqual({ x: 0, y: 0 });
  expect(engine.camera.view.zoom).toBeLessThan(1);
});

it('ZFL-02 AK4: with the bars known only after the fitted view should fit it once more', async () => {
  const { engine: first } = await openDesk();
  const note = create(first);
  await pass();
  const boundsOf = () => ({ x: 0, y: 0, width: 200, height: 200 });
  const visited = { center: { x: 0, y: 0 }, zoom: 0.2, size: phone };
  const { desk, engine } = await openDesk({ lastView: visited, boundsOf });

  desk.setObstacles([{ x: 400, y: 600, width: 460, height: 72 }]);

  expect(engine.camera.show.mock.calls).toEqual([[[note]], [[note]]]);
});

it('ZFL-02 AK4: with the tab closed right after opening should still know the place of the last visit', async () => {
  const { engine, saveView } = await openDesk({ lastView, hasDrawn: true });

  expect(saveView).toHaveBeenCalledExactlyOnceWith(engine.camera.view);
  expect(engine.camera.view).toEqual(lastView);
});

it('ZFL-02 AK5: with a link to an object should open there and not at the last visit', async () => {
  const { engine: first } = await openDesk();
  const note = create(first);
  await pass();

  const { engine, listener } = await openDesk({ linked: note, lastView });

  expect(engine.camera.show).toHaveBeenCalledExactlyOnceWith([note]);
  expect(engine.select).toHaveBeenCalledExactlyOnceWith([note]);
  expect(engine.camera.jumpTo).not.toHaveBeenCalled();
  expect(listener.linkBroken).not.toHaveBeenCalled();
});

it('ZFL-02 AK5: with a link to a deleted object should open as usual and say so', async () => {
  const { engine, listener } = await openDesk({ linked: newId(), lastView });

  expect(engine.camera.jumpTo).toHaveBeenCalledExactlyOnceWith(lastView);
  expect(listener.linkBroken).toHaveBeenCalledOnce();
});

it('ZFL-02 AK4: with the first visit should show everything', async () => {
  const { engine } = await openDesk();

  expect(engine.camera.show).toHaveBeenCalledExactlyOnceWith('all');
});

it('ZFL-02 AK1: with the bars known only after the board should fit everything between them once', async () => {
  const { desk, engine } = await openDesk();
  const toolbar = { x: 400, y: 600, width: 460, height: 72 };
  desk.setObstacles([]);
  desk.setObstacles([toolbar]);

  desk.setObstacles([{ ...toolbar, y: 500, height: 172 }]);

  expect(engine.camera.show.mock.calls).toEqual([['all'], ['all']]);
});

it('ZFL-02 AK1: with the view moved before the bars are known should leave it there', async () => {
  const { desk, engine } = await openDesk();
  engine.camera.view = { center: { x: 900, y: 0 }, zoom: 1 };

  desk.setObstacles([{ x: 400, y: 600, width: 460, height: 72 }]);

  expect(engine.camera.show).toHaveBeenCalledTimes(1);
});

it('with a gesture finished should save it, draw it and select the result', async () => {
  const { engine, listener } = await openDesk();

  const note = create(engine);
  await pass();

  expect(engine.invalidate).toHaveBeenCalledWith(new Set([note]));
  expect(engine.state.selection).toEqual([note]);
  expect(listener.committed).toHaveBeenCalledTimes(1);
  expect(server.board.state.objects.has(note)).toBe(true);
});

it('ZFL-13 AK3: with undo should select what was selected before and bring it into view', async () => {
  const { desk, engine } = await openDesk();
  const first = create(engine);
  engine.intend({
    type: 'commit',
    operations: [{ op: 'set', object: first, props: { x: 500 } }],
    select: [first],
  });
  engine.show({ selection: [] });

  const hasDone = desk.undo();

  expect(hasDone).toBe(true);
  expect(engine.state.selection).toEqual([first]);
  expect(engine.camera.ensureVisible).toHaveBeenLastCalledWith(first);
});

it('ZFL-13 AK2: with an own note someone else has edited should leave it and say so', async () => {
  const { desk, engine, listener } = await openDesk();
  const note = create(engine);
  await pass();
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  other.session.perform({ operations: [{ op: 'set', object: note, props: { color: 'mint' } }] });
  await pass();

  desk.undo();

  expect(listener.kept).toHaveBeenCalledExactlyOnceWith([note]);
  expect(desk.session?.view.get(note)).toBeDefined();
});

it('with nothing left to undo should report that', async () => {
  const { desk } = await openDesk();

  expect(desk.undo()).toBe(false);
});

it('ZUG-10 AK4: with the right to look only should make the canvas read-only', async () => {
  const { engine } = await openDesk({ person: { ...jonas, right: 'view' } });

  expect(engine.update).toHaveBeenCalledWith({ readOnly: true });
});

it('ZUS-02 AK3: with the own pointer hidden should not send it', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { desk, engine } = await openDesk();
  desk.choosePointers({ showOwn: false, others: 'moving' });

  engine.intend({ type: 'presence', pointer: { x: 1, y: 2 }, moving: null, isPointing: false });
  await pass();

  expect(other.session.state.people[0]?.presence.pointer).toBeNull();
});

it.each([
  [true, true],
  [false, undefined],
])(
  'ZUS-12 AK1, AK3: with the own pointer shown: %s should tell the laser pointer: %s',
  async (showOwn, expected) => {
    const other = await openTab(server, { person: jonas, instance: 1 });
    const { desk, engine } = await openDesk();
    desk.choosePointers({ showOwn, others: 'moving' });

    engine.intend({ type: 'presence', pointer: { x: 1, y: 2 }, moving: null, isPointing: true });
    await pass();

    expect(other.session.state.people[0]?.presence.laser).toBe(expected);
  },
);

it('ZUS-02 AK3: with the pointers of others hidden should still show their selection', async () => {
  const { desk, engine } = await openDesk();
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const chosen = newId();
  other.session.showPresence({ pointer: { x: 1, y: 2 }, selection: [chosen] });
  await pass();

  desk.choosePointers({ showOwn: true, others: 'hidden' });

  const [people] = engine.setPeople.mock.lastCall ?? [];
  expect(engine.update).toHaveBeenLastCalledWith({ pointers: 'hidden' });
  expect(people?.[0]?.presence).toMatchObject({ selection: [chosen] });
});

it('WRK-04 AK14: with something selected incognito should tell nobody, also not after it is turned off', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { desk, engine } = await openDesk();
  const [secret, chosen] = [newId(), newId()];
  desk.setQuiet(true);
  engine.show({ selection: [secret], view: { center: { x: 5, y: 5 }, zoom: 2 } });
  engine.intend({ type: 'presence', pointer: { x: 1, y: 2 }, moving: null, isPointing: false });
  await pass();
  desk.setQuiet(false);
  await pass();
  const told = () => other.session.state.people[0]?.presence;
  const before = told();

  engine.intend({ type: 'presence', pointer: { x: 3, y: 4 }, moving: null, isPointing: false });
  await pass();
  const moved = told();
  engine.show({ selection: [chosen] });
  await pass();

  expect([before?.pointer, before?.selection]).toEqual([null, []]);
  expect(moved).toMatchObject({ pointer: { x: 3, y: 4 }, selection: [] });
  expect(told()?.selection).toEqual([chosen]);
});

it('BRD-01 AK1: with a board only opened should remember the visit at once', async () => {
  const { engine, saveView } = await openDesk();
  const view = { center: { x: 9, y: 9 }, zoom: 1 };

  engine.show({ view });

  expect(saveView).toHaveBeenCalledExactlyOnceWith(view);
});

it('ZUS-03 AK1: with the view moved should show it to whoever follows', async () => {
  const { engine } = await openDesk();
  const other = await openTab(server, { person: jonas, instance: 1 });
  const moved = { center: { x: 30, y: 40 }, zoom: 2 };

  engine.show({ view: moved });
  await pass();

  expect(other.session.state.people[0]?.presence.view).toEqual(moved);
});

it('NOT-06 AK1: with one preview ended should keep showing the other', async () => {
  const { desk, engine } = await openDesk();
  const [note, picture] = [boardObject('note'), boardObject('image')];
  desk.preview('list', [note]);
  desk.preview('pictures', [picture]);

  desk.preview('list', []);

  expect(engine.setPreview).toHaveBeenLastCalledWith([picture]);
});

it('with the view moved should remember it after a pause and when the board closes', async () => {
  const { desk, engine, saveView } = await openDesk();
  const moved = { center: { x: 1, y: 1 }, zoom: 1 };
  engine.show({ view: { center: { x: 9, y: 9 }, zoom: 1 } });
  saveView.mockClear();
  engine.show({ view: moved });
  expect(saveView).not.toHaveBeenCalled();
  await pass(2000);
  expect(saveView).toHaveBeenCalledExactlyOnceWith(moved);
  const last = { center: { x: 2, y: 2 }, zoom: 1 };
  engine.show({ view: last });

  desk.close();

  expect(saveView).toHaveBeenLastCalledWith(last);
  expect(engine.destroy).toHaveBeenCalledTimes(1);
});

it('ZUG-06 AK3: with someone else on the board should name them at their pointer as everywhere', async () => {
  const { engine } = await openDesk();

  await openTab(server, { person: jonas, instance: 1 });
  await pass();

  const [people] = engine.setPeople.mock.lastCall ?? [];
  expect(people?.map(({ name }) => name)).toEqual(['Jonas, as shown']);
});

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
  const saveView = vi.fn();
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
    const saved = desk.session?.view.get(id)?.texts.text?.content;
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
  const take = { type: 'take_assignee', object: 'note', pointer: 1, at } as const;

  for (const intent of [offer, choose, take]) engine.intend(intent);
  engine.intend({ type: 'pick', object: 'note' });

  expect(listener.offerTarget).toHaveBeenCalledExactlyOnceWith(offer);
  expect(listener.chooseAssignee).toHaveBeenCalledExactlyOnceWith(choose);
  expect(listener.takeAssignee).toHaveBeenCalledExactlyOnceWith(take);
  expect(listener.pick).toHaveBeenCalledExactlyOnceWith('note');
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
