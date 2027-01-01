import { beforeEach, expect, it, vi } from 'vitest';
import { fullSize } from '@zukumi/model/service';
import { jonas, newId, noteProps, openTab, pass } from '../connection/test-support';
import { whenSaved } from '../connection/saved-objects';
import type { Desk } from './desk';
import { boardObject } from './test-support';
import {
  laptop,
  phone,
  lastView,
  server,
  startServer,
  openDesk,
  create,
} from './test-support/open-desk';

beforeEach(startServer);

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

  expect(engine.camera.view).toEqual({ center: { x: 100, y: 100 }, zoom: fullSize });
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
  ['shown', true, { x: 3, y: 4 }],
  ['hidden', false, null],
])(
  'ZUS-12 AK1, AK3: with the own pointer %s should tell the laser pointer only while the person draws',
  async (_case, showOwn, afterwards) => {
    const other = await openTab(server, { person: jonas, instance: 1 });
    const { desk, engine } = await openDesk();
    desk.choosePointers({ showOwn, others: 'moving' });
    const told = () => other.session.state.people[0]?.presence;

    engine.intend({ type: 'presence', pointer: { x: 1, y: 2 }, moving: null, isPointing: true });
    await pass();
    const drawing = told();
    engine.intend({ type: 'presence', pointer: { x: 3, y: 4 }, moving: null, isPointing: false });
    await pass();

    expect(drawing).toMatchObject({ pointer: { x: 1, y: 2 }, laser: true });
    expect(told()?.pointer).toEqual(afterwards);
    expect(told()).not.toHaveProperty('laser');
  },
);

it('ZUS-12 AK4: with the own pointer hidden should tell nobody about the laser pointer during Incognito', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { desk, engine } = await openDesk();
  desk.choosePointers({ showOwn: false, others: 'hidden' });
  desk.setIncognito({});

  engine.intend({ type: 'presence', pointer: { x: 1, y: 2 }, moving: null, isPointing: true });
  await pass();

  expect(other.session.state.people[0]?.presence.pointer).toBeNull();
  expect(other.session.state.people[0]?.presence).not.toHaveProperty('laser');
});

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

it('WRK-04 AK14: with something selected incognito should tell nobody, also not after it has ended', async () => {
  const other = await openTab(server, { person: jonas, instance: 1 });
  const { desk, engine } = await openDesk();
  const [secret, chosen] = [newId(), newId()];
  desk.setIncognito({});
  engine.show({ selection: [secret], view: { center: { x: 5, y: 5 }, zoom: 2 } });
  engine.intend({ type: 'presence', pointer: { x: 1, y: 2 }, moving: null, isPointing: false });
  await pass();
  desk.setIncognito(null);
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

  engine.show({ view, goal: view });

  expect(saveView).toHaveBeenCalledExactlyOnceWith(view);
});

it('ZUS-03 AK1: with the view moved should show it to whoever follows', async () => {
  const { engine } = await openDesk();
  const other = await openTab(server, { person: jonas, instance: 1 });
  const moved = { center: { x: 30, y: 40 }, zoom: 2 };

  engine.show({ view: moved, goal: moved });
  await pass();

  expect(other.session.state.people[0]?.presence.view).toEqual(moved);
});

it('ZUS-03 AK1: with the view gliding should show and remember only where it leads', async () => {
  const { engine, saveView } = await openDesk();
  const other = await openTab(server, { person: jonas, instance: 1 });
  const goal = { center: { x: 30, y: 40 }, zoom: 2 };
  engine.show({ view: { center: { x: 9, y: 9 }, zoom: 1 }, goal });
  await pass(2000);
  saveView.mockClear();

  engine.show({ view: { center: { x: 20, y: 25 }, zoom: 1.5 }, goal });
  await pass(2000);

  expect(other.session.state.people[0]?.presence.view).toEqual(goal);
  expect(saveView).not.toHaveBeenCalled();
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
  engine.show({
    view: { center: { x: 9, y: 9 }, zoom: 1 },
    goal: { center: { x: 9, y: 9 }, zoom: 1 },
  });
  saveView.mockClear();
  engine.show({ view: moved, goal: moved });
  expect(saveView).not.toHaveBeenCalled();
  await pass(2000);
  expect(saveView).toHaveBeenCalledExactlyOnceWith(moved);
  const last = { center: { x: 2, y: 2 }, zoom: 1 };
  engine.show({ view: last, goal: last });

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

it('BRD-05: with a board just opened should give the canvas its objects only once', async () => {
  const { engine: first } = await openDesk();
  const note = create(first);
  await pass();

  const { engine, listener } = await openDesk();

  expect(engine.setDocument).toHaveBeenCalledOnce();
  expect(engine.invalidate).not.toHaveBeenCalled();
  expect(listener.changed).toHaveBeenCalledExactlyOnceWith(new Set([note]));
});

it('BRD-05: with something inserted before the board is there should add it afterwards', async () => {
  const object = newId();
  let opening: (() => Desk) | undefined;

  const { desk, engine, listener } = await openDesk({
    open: (...given) => {
      opening?.().perform([{ op: 'create', object, kind: 'note', props: noteProps() }], [object]);
      return openTab(...given);
    },
    prepare: (_engine, current) => {
      opening = current;
    },
  });

  expect(desk.session?.view.get(object)).toBeDefined();
  expect(engine.select).toHaveBeenLastCalledWith([object]);
  expect(listener.committed).toHaveBeenCalledOnce();
});
