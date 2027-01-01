import { kinds, orderBetween, type BoardObject, type Id, type ShapeProps } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testObject, valueIn } from '../test-support.ts';
import { arrangeOperations, type ArrangeCommand } from './arrange-commands.ts';
import { range } from '../range.ts';

const template = {
  kind: 'frame',
  props: {
    width: 960,
    height: 540,
    density: 'regular',
    fill: 'none',
    position: 'V00000',
    corners: 'slight',
    cornersAt: 'all',
    lineColor: 'usual',
    edgeTop: 'smooth',
    edgeRight: 'smooth',
    edgeBottom: 'smooth',
    edgeLeft: 'smooth',
  },
} as const;

function box(id: Id, x: number, y: number, props: Partial<ShapeProps> = {}): BoardObject {
  return testObject(id, 'shape', { x, y, width: 100, height: 100, ...props });
}

function frame(
  id: Id,
  [x, y]: readonly [number, number],
  side: number,
  parent: Id | null = null,
): BoardObject {
  return testObject(id, 'frame', { x, y, width: side, height: side, parent });
}

/** Selects everything but the given objects. The objects lie on each other in this order. */
function operationsFor(
  command: ArrangeCommand,
  objects: readonly BoardObject[],
  { except = [], opened = 0 }: { except?: readonly Id[]; opened?: number } = {},
): ReturnType<typeof arrangeOperations> {
  let order: string | null = null;
  for (const object of objects) {
    order = orderBetween(order, null);
    object.props.order = order;
  }
  const scene = new Scene((error) => {
    throw error;
  });
  scene.load(new TestDocument(...objects));
  const selected = new Set(objects.map(({ id }) => id).filter((id) => !except.includes(id)));
  return arrangeOperations(command, selected, scene, opened);
}

/** The properties a command sets, by object. */
function changesOf(...input: Parameters<typeof operationsFor>): Record<Id, unknown> {
  return Object.fromEntries(
    operationsFor(...input).map((operation) => [
      operation.object,
      operation.op === 'set' ? operation.props : operation,
    ]),
  );
}

it('ZFL-08 AK1: with "align" should write only the axis that changes', () => {
  const objects = [box('a', 0, 0), box('b', 30, 200)];

  expect(changesOf({ type: 'align', to: 'left' }, objects)).toEqual({ b: { x: 0 } });
});

it('ZFL-08 AK1, OBJ-14 AK8: with "distribute" should move the middle object', () => {
  const objects = [box('a', 0, 0), box('b', 110, 0), box('c', 400, 0)];

  expect(changesOf({ type: 'distribute', along: 'x' }, objects)).toEqual({ b: { x: 200 } });
});

it('ZFL-08 AK5: with "grid" should place the selection in rows and columns', () => {
  const objects = [box('a', 0, 0), box('b', 150, 10), box('c', 0, 300)];

  expect(changesOf({ type: 'grid', columns: 2, gap: 20 }, objects)).toEqual({
    b: { x: 120, y: 0 },
    c: { y: 120 },
  });
});

it('OBJ-05 AK1: with a frame should move everything in it as well', () => {
  const objects = [
    box('top', 0, 0),
    frame('frame', [50, 500], 400),
    frame('inner', [60, 510], 200, 'frame'),
    box('shape', 70, 520, { parent: 'inner' }),
  ];

  const changes = changesOf({ type: 'align', to: 'left' }, objects, {
    except: ['inner', 'shape'],
  });

  expect(changes).toEqual({ frame: { x: 0 }, inner: { x: 10 }, shape: { x: 20 } });
});

it('OBJ-05 AK1: with a move out of a frame should no longer belong to it', () => {
  const objects = [
    box('a', 0, 0),
    frame('frame', [200, 200], 300),
    box('b', 250, 250, { parent: 'frame' }),
  ];

  const changes = changesOf({ type: 'align', to: 'left' }, objects, { except: ['frame'] });

  expect(changes).toEqual({ b: { x: 0, parent: null } });
});

it('OBJ-05 AK1: with a move into a frame should belong to it', () => {
  const objects = [frame('frame', [-50, 300], 400), box('a', 0, 0), box('b', 900, 350)];

  const changes = changesOf({ type: 'align', to: 'left' }, objects, { except: ['frame'] });

  expect(changes).toEqual({ b: { x: 0, parent: 'frame' } });
});

it('ZFL-08 AK1: with a turned object should line up its outer edge', () => {
  const turned = box('b', 40, 200, { width: 200, height: 100, rotation: 90 });

  // Turned it reaches from 90 to 190.
  expect(changesOf({ type: 'align', to: 'left' }, [box('a', 0, 0), turned])).toEqual({
    b: { x: -50 },
  });
});

it.each([
  ['locked', { locked: true }],
  ['protected', { protected: true }],
])('ZFL-09 AK1, AK2: with a %s object should leave it where it is', (_name, property) => {
  const fixed = box('a', 0, 0, property);

  const changes = changesOf({ type: 'align', to: 'left' }, [
    fixed,
    box('b', 30, 0),
    box('c', 60, 0),
  ]);

  expect(changes).toEqual({ c: { x: 30 } });
});

describe('layers', () => {
  const stack = (): BoardObject[] => [box('a', 0, 0), box('b', 50, 0), box('c', 900, 0)];

  it('ZFL-08 AK3: with "to_front" should pass the overlapping object only', () => {
    const objects = stack();

    const changes = changesOf({ type: 'to_front' }, objects, { except: ['b', 'c'] });

    const order = String(valueIn(changes['a'], 'order'));
    const [, second, third] = objects.map(({ props }) => props.order);
    expect((second ?? '') < order && order < (third ?? '')).toBe(true);
  });

  it('ZFL-09 AK1: with a locked object should not change its layer', () => {
    const objects = [box('a', 0, 0, { locked: true }), box('b', 50, 0)];

    expect(changesOf({ type: 'to_top' }, objects, { except: ['b'] })).toEqual({});
  });
});

describe('frame around the selection', () => {
  it('OBJ-05 AK4: with two objects should create a frame that holds them', () => {
    const objects = [box('a', 0, 0), box('b', 200, 100), box('aside', 900, 900)];

    const [create, ...others] = operationsFor({ type: 'frame', id: 'new', template }, objects, {
      except: ['aside'],
    });

    expect(create).toMatchObject({
      op: 'create',
      object: 'new',
      kind: 'frame',
      props: { x: -40, y: -40, width: 380, height: 280, parent: null, fill: 'none' },
    });
    expect(others).toEqual([
      { op: 'set', object: 'a', props: { parent: 'new' } },
      { op: 'set', object: 'b', props: { parent: 'new' } },
    ]);
  });

  it('OBJ-05 AK2: with other frames should come last in their list', () => {
    const objects = [frame('first', [900, 900], 100), box('a', 0, 0)];

    const [create] = operationsFor({ type: 'frame', id: 'new', template }, objects, {
      except: ['first'],
    });

    const position =
      create?.op === 'create' && create.kind === 'frame' ? create.props.position : '';
    expect(position > template.props.position).toBe(true);
  });

  it('OBJ-05 AK4: with a new frame should write exactly what the model accepts', () => {
    const [create] = operationsFor({ type: 'frame', id: 'new', template }, [box('a', 0, 0)]);

    const props = create?.op === 'create' ? create.props : null;
    expect(kinds.frame.createSchema.safeParse(props)).toMatchObject({ success: true });
  });
});

describe('groups', () => {
  it('ZFL-08 AK2: with a group in the selection should put it into the new one', () => {
    const objects = [box('a', 0, 0, { groups: ['old'] }), box('b', 0, 0)];

    expect(changesOf({ type: 'group', id: 'new' }, objects)).toEqual({
      a: { groups: ['new', 'old'] },
      b: { groups: ['new'] },
    });
  });

  it('ZFL-08 AK2: with an opened group should group within it', () => {
    const inside = { groups: ['outer'] };
    const objects = [box('a', 0, 0, inside), box('b', 0, 0, inside)];

    expect(changesOf({ type: 'group', id: 'new' }, objects, { opened: 1 })).toEqual({
      a: { groups: ['outer', 'new'] },
      b: { groups: ['outer', 'new'] },
    });
  });

  it('ZFL-08 AK2: with a single object should not make a group', () => {
    expect(changesOf({ type: 'group', id: 'new' }, [box('a', 0, 0)])).toEqual({});
  });

  it('ZFL-08 AK2: with groups nested as deeply as possible should add no further one', () => {
    const deepest = { groups: range(8).map((index) => String(index)) };

    const changes = changesOf({ type: 'group', id: 'new' }, [
      box('a', 0, 0, deepest),
      box('b', 0, 0),
    ]);

    expect(changes).toEqual({});
  });

  it('ZFL-08 AK2: with "ungroup" should dissolve the outermost group for all members', () => {
    const objects = [
      box('a', 0, 0, { groups: ['outer', 'inner'] }),
      box('b', 0, 0, { groups: ['outer'] }),
      box('c', 0, 0, { groups: ['other'] }),
    ];

    expect(changesOf({ type: 'ungroup' }, objects, { except: ['b', 'c'] })).toEqual({
      a: { groups: ['inner'] },
      b: { groups: [] },
    });
  });
});

describe('locking', () => {
  const objects = (): BoardObject[] => [box('a', 0, 0), box('b', 0, 0, { locked: true })];

  it('ZFL-09 AK1: with "lock" should lock what is not locked yet', () => {
    expect(changesOf({ type: 'lock' }, objects())).toEqual({ a: { locked: true } });
  });

  it('ZFL-09 AK1: with "unlock" should unlock locked objects', () => {
    expect(changesOf({ type: 'unlock' }, objects())).toEqual({ b: { locked: false } });
  });

  it('ZFL-09 AK2: with a protected object should neither lock nor unlock it', () => {
    const fixed = [
      box('a', 0, 0, { protected: true }),
      box('b', 0, 0, { protected: true, locked: true }),
    ];

    const changes = [changesOf({ type: 'lock' }, fixed), changesOf({ type: 'unlock' }, fixed)];

    expect(changes).toEqual([{}, {}]);
  });
});
