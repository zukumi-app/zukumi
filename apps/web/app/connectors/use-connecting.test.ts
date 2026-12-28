import type { Intent } from '@zukumi/engine';
import type { BoardObject, Id, Operation } from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed } from 'vue';
import type { Desk } from '../board/desk';
import { boardObject, FakeEngine } from '../board/test-support';
import { newId } from '../connection/test-support';
import { templatesFrom } from '../toolbar/templates';
import { useConnecting } from './use-connecting';

const templates = templatesFrom(completePreferences().toolDefaults);
const write = vi.fn<() => void>();

let objects: Map<Id, BoardObject>;
let engine: FakeEngine;
let perform: ReturnType<typeof vi.fn<Desk['perform']>>;

beforeEach(() => {
  vi.resetAllMocks();
});

const shape = (x = 0) => boardObject('shape', { x }, { id: newId(), text: 'Start' });

let hidden: Id | null = null;

/** Opens a board on which all objects but the last `others` are selected. */
function open(all: BoardObject[], { mayEdit = true, others = 0 } = {}) {
  objects = new Map(all.map((object) => [object.id, object]));
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.bounds.mockReturnValue({ x: 0, y: 0, width: 180, height: 120 });
  perform = vi.fn<Desk['perform']>((operations) => {
    for (const operation of operations) {
      if (operation.op !== 'create') continue;
      const { kind, props, object: id } = operation;
      objects.set(id, boardObject(kind, props, { id }));
    }
  });
  const view = {
    size: objects.size,
    get: (id: Id) => objects.get(id),
    ids: () => objects.keys(),
  };
  const desk = { engine, session: { view }, perform };
  return useConnecting({
    desk: () => desk,
    selected: computed(() => all.slice(0, all.length - others)),
    mayEdit: computed(() => mayEdit),
    templates: () => templates,
    write,
    isHidden: (object) => object === hidden,
  });
}

const created = (): Operation[] =>
  perform.mock.calls.flatMap(([operations]) => operations.filter(({ op }) => op === 'create'));

/** A connector from the object that somebody has let go over empty canvas. */
function openEnd(from: BoardObject): Extract<Intent, { type: 'offer_target' }> {
  const end = { anchor: null, y: 60 };
  const connector = {
    op: 'create',
    object: newId(),
    kind: 'connector',
    props: {
      ...templates.connector.props,
      x: 0,
      y: 0,
      order: 'V00001',
      start: { ...end, object: from.id, x: 180 },
      end: { ...end, object: null, x: 400 },
    },
  } as const;
  return { type: 'offer_target', from: from.id, connector, at: { x: 0, y: 0 } };
}

it('OBJ-04 AK6: with two objects selected should connect them at once', () => {
  const [from, to] = [shape(), shape(400)];
  const { connect, search } = open([from, to]);

  connect();

  expect(created()).toMatchObject([
    { kind: 'connector', props: { start: { object: from.id }, end: { object: to.id } } },
  ]);
  expect(search.value).toBeNull();
});

it('OBJ-04 AK6: with one object selected should ask for the other one', () => {
  const from = shape();
  const { connect, search } = open([from]);

  connect();

  expect(search.value).toEqual({ start: from.id });
  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-04 AK6: with the keyboard on the button should open the search, not wait for a click', () => {
  const { point, search } = open([shape()]);

  point({ detail: 0 });

  expect(search.value).not.toBeNull();
  expect(engine.startConnecting).not.toHaveBeenCalled();
});

it('OBJ-04: with a click on the button should let the next click choose the other object', () => {
  const from = shape();
  const { point } = open([from]);

  point({ detail: 1 });

  expect(engine.startConnecting).toHaveBeenCalledWith(from.id);
});

it('ZUG-10: with the right to view should neither offer nor make a connection', () => {
  const { connect, canConnect, canFollow } = open([shape(), shape(400)], { mayEdit: false });

  connect();

  expect(canConnect.value).toBe(false);
  expect(canFollow.value).toBe(false);
  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-04 AK14: with several objects selected should offer no object that follows', () => {
  expect(open([shape()]).canFollow.value).toBe(true);
  expect(open([shape(), shape(400)]).canFollow.value).toBe(false);
});

it('with three objects selected should not offer to connect them', () => {
  expect(open([shape(), shape(400), shape(800)]).canConnect.value).toBe(false);
});

it('OBJ-04 AK4: with a connector let go over nothing should show it before it is saved', () => {
  const from = shape();
  const { show, offer } = open([from]);

  show(openEnd(from));

  expect(offer.value).not.toBeNull();
  expect(engine.setDraft).toHaveBeenCalledWith(expect.objectContaining({ kind: 'connector' }));
  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-04 AK4: with a note chosen should create and connect it in one step and write in it', async () => {
  const from = shape();
  const { show, choose } = open([from]);
  show(openEnd(from));

  await choose('note');

  expect(perform).toHaveBeenCalledOnce();
  const [note, connector] = created();
  expect(note).toMatchObject({ kind: 'note', props: { x: 400 } });
  expect(connector).toMatchObject({ kind: 'connector', props: { end: { object: note?.object } } });
  const written: unknown = expect.objectContaining({ id: note?.object });
  expect(write).toHaveBeenCalledWith(expect.objectContaining({ object: written }));
});

it('OBJ-04 AK4: with the offer left should keep the connector with a free end', () => {
  const from = shape();
  const { show, leave, offer } = open([from]);
  show(openEnd(from));

  leave();

  expect(created()).toMatchObject([{ kind: 'connector', props: { end: { object: null } } }]);
  expect(offer.value).toBeNull();
  expect(engine.setDraft).toHaveBeenLastCalledWith(null);
});

it('with the first object deleted by someone else in the meantime should create nothing', async () => {
  const from = shape();
  const { show, choose } = open([from]);
  show(openEnd(from));
  objects.delete(from.id);

  await choose('same');

  expect(perform).not.toHaveBeenCalled();
});

it('WRK-05 AK3: with an own hidden note selected should offer no connector', () => {
  const note = shape();
  hidden = note.id;

  const { canConnect, canFollow } = open([note]);
  const offered = [canConnect.value, canFollow.value];

  hidden = null;
  expect(offered).toEqual([false, false]);
});
