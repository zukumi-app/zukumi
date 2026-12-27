import {
  shapeVariants,
  type BoardObject,
  type ConnectorEnd,
  type ConnectorProps,
  type Id,
  type Point,
} from '@zukumi/model';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isSameLine, touches } from '../connectors/route.ts';
import { contactOf } from '../kinds/connecting.ts';
import { grow } from '../geometry.ts';
import { TestDocument, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

const note = (id: Id, x: number, y: number): BoardObject => testObject(id, 'note', { x, y });

/** Finds its side by itself, unless a place is chosen. */
const at = (object: Id, anchor: Point | null = null): ConnectorEnd => ({
  object,
  anchor,
  x: 0,
  y: 0,
});

function connector(
  id: Id,
  start: ConnectorEnd,
  end: ConnectorEnd,
  route: ConnectorProps['route'] = 'straight',
): BoardObject {
  return testObject(id, 'connector', { start, end, route });
}

function sceneOf(document: TestDocument): Scene {
  const scene = new Scene(() => undefined);
  scene.load(document);
  scene.route(Infinity);
  return scene;
}

/** Where a connector ends. */
function lastOf(scene: Scene, id: Id): readonly unknown[] | undefined {
  return scene.get(id)?.way.at(-1)?.slice(-2);
}

/** Three notes in a column on the left, all connected with one on the right. */
const [target, ...sources] = [
  note('t', 900, 300),
  note('a', 0, 0),
  note('b', 0, 300),
  note('c', 0, 600),
] as const;
const toTarget = ['a', 'b', 'c'].map((id) => connector(`${id}-t`, at(id), at('t')));

describe('ends of connectors at the same side', () => {
  it.each(['straight', 'curved', 'elbow'] as const)(
    'OBJ-04 AK12: with several automatic ends and the way "%s" should put all of them in the middle of the side',
    (route) => {
      const there = ['a', 'b', 'c'].map((id) => connector(`${id}-t`, at(id), at('t'), route));
      const back = ['a', 'b', 'c'].map((id) => connector(`t-${id}`, at('t'), at(id), route));

      const scene = sceneOf(new TestDocument(target, ...sources, ...there, ...back));

      expect(there.map(({ id }) => lastOf(scene, id))).toEqual(there.map(() => [900, 400]));
      expect(back.map(({ id }) => scene.get(id)?.way[0])).toEqual(back.map(() => ['M', 900, 400]));
    },
  );

  it('OBJ-04 AK12: with any shape should put all automatic ends at the same point of its outline', () => {
    const ends = shapeVariants.map((variant) => {
      const shape = testObject('t', 'shape', { x: 900, y: 300, width: 200, height: 200, variant });
      const scene = sceneOf(new TestDocument(shape, ...sources, ...toTarget));
      const entry = scene.get('t');
      if (entry === undefined) throw new Error('The shape is not there');
      const { x, y } = contactOf(entry, 'left');
      return toTarget.map(({ id }) => {
        const [endX = 0, endY = 0] = (lastOf(scene, id) ?? []) as number[];
        return Math.hypot(endX - x, endY - y);
      });
    });

    expect(Math.max(...ends.flat())).toBeLessThan(1e-6);
  });

  it('OBJ-04 AK12: with one of them deleted should leave the others where they are', () => {
    const document = new TestDocument(target, ...sources, ...toTarget);
    const scene = sceneOf(document);
    document.remove('b-t');

    scene.refresh(['b-t']);

    expect(['a-t', 'c-t'].map((id) => lastOf(scene, id))).toEqual([
      [900, 400],
      [900, 400],
    ]);
  });

  it.each([0.5, 0.56, 0.9])(
    'OBJ-04 AK12: with an end put at %d of the side should leave it there and the others in the middle',
    (share) => {
      const chosen = connector('c-t', at('c'), at('t', { x: 0, y: share }));
      const document = new TestDocument(target, ...sources, ...toTarget.slice(0, 2), chosen);

      const scene = sceneOf(document);

      expect(lastOf(scene, 'c-t')).toEqual([900, 300 + share * 200]);
      expect(lastOf(scene, 'a-t')).toEqual([900, 400]);
      expect(lastOf(scene, 'b-t')).toEqual([900, 400]);
    },
  );

  it('OBJ-04 AK11: with the object taken past the other one should change the side by itself', () => {
    const document = new TestDocument(
      target,
      note('a', 0, 300),
      connector('a-t', at('a'), at('t')),
    );
    const scene = sceneOf(document);
    document.put(note('a', 1800, 300));

    scene.refresh(['a']);

    expect(lastOf(scene, 'a-t')).toEqual([1100, 400]);
  });

  it('OBJ-04 AK3: with an object on its way should show what holds once it lies there', () => {
    const document = new TestDocument(target, ...sources, ...toTarget);
    const scene = sceneOf(document);
    const by = { x: 0, y: 900 };
    const following = scene.connectorsWith(new Set(['a']));

    const shown = scene.shiftedGroupsOf(following, (id) => (id === 'a' ? by : { x: 0, y: 0 }));

    document.put(note('a', 0, 900));
    scene.refresh(['a']);
    const later = scene.connectorsWith(new Set(['a'])).map((entry) => scene.groupOf(entry));
    expect(shown.map(({ object }) => object)).toEqual(['a-t']);
    expect(shown.map(({ items }) => items)).toEqual(later.map(({ items }) => items));
  });

  it('OBJ-04 AK12: with any changes should end up as if it had been loaded like that', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const place = fc.integer({ min: 0, max: 6 }).map((step) => step * 170);
    const change = fc.oneof(
      fc.record({
        kind: fc.constant('note' as const),
        id: fc.constantFrom(...ids),
        x: place,
        y: place,
      }),
      fc.record({
        kind: fc.constant('connector' as const),
        id: fc.constantFrom('k', 'l', 'm', 'n', 'o'),
        from: fc.constantFrom(...ids),
        to: fc.constantFrom(...ids),
        anchor: fc.option(fc.record({ x: fc.constant(1), y: fc.constantFrom(0.2, 0.5) }), {
          nil: null,
        }),
      }),
      fc.record({ kind: fc.constant('gone' as const), id: fc.constantFrom('a', 'k', 'l', 'm') }),
    );

    fc.assert(
      fc.property(fc.array(change, { minLength: 4, maxLength: 24 }), (changes) => {
        const document = new TestDocument(...ids.map((id, index) => note(id, index * 340, 0)));
        const scene = sceneOf(document);
        for (const each of changes) {
          if (each.kind === 'note') document.put(note(each.id, each.x, each.y));
          else if (each.kind === 'gone') document.remove(each.id);
          else document.put(connector(each.id, at(each.from), at(each.to, each.anchor), 'elbow'));
          scene.refresh([each.id]);
        }
        scene.route(Infinity);

        const fresh = sceneOf(document);

        const waysOf = (of: Scene) =>
          ['k', 'l', 'm', 'n', 'o'].map((id) => of.get(id)?.way.map((command) => [...command]));
        expect(waysOf(scene)).toEqual(waysOf(fresh));
      }),
      { seed: 20_261_224, numRuns: 150 },
    );
  });
});

describe('connectors with the same ends', () => {
  const pair = [note('a', 0, 0), target];

  it.each(['straight', 'curved', 'elbow'] as const)(
    'OBJ-04 AK12: with the way "%s" should cover each other all along',
    (route) => {
      const [one, two] = [
        connector('one', at('a'), at('t'), route),
        connector('two', at('a'), at('t'), route),
      ];

      const scene = sceneOf(new TestDocument(...pair, one, two));

      expect(scene.get('one')?.way).toEqual(scene.get('two')?.way);
    },
  );

  it('OBJ-04 AK12: with one put elsewhere on the edge should run apart, and keep its place', () => {
    const own = connector('own', at('a', { x: 1, y: 0.2 }), at('t', { x: 0, y: 0.9 }), 'elbow');
    const usual = connector('usual', at('a'), at('t'), 'elbow');

    const scene = sceneOf(new TestDocument(...pair, own, usual));

    expect([scene.get('own')?.way[0], lastOf(scene, 'own')]).toEqual([
      ['M', 200, 40],
      [900, 480],
    ]);
    expect([scene.get('usual')?.way[0], lastOf(scene, 'usual')]).toEqual([
      ['M', 200, 100],
      [900, 400],
    ]);
  });

  it('OBJ-04 AK12: with several on the same line should name them from top to bottom', () => {
    const ends = [
      { id: 'one', start: at('a'), end: at('t') },
      { id: 'back', start: at('t'), end: at('a') },
      { id: 'curve', start: at('a'), end: at('t'), route: 'curved' },
      { id: 'beside', start: at('a'), end: at('t', { x: 0, y: 0.6 }) },
      { id: 'three', start: at('a'), end: at('t') },
    ] as const;
    const lines = ends.map(({ id, ...props }, index) =>
      testObject(id, 'connector', {
        route: 'straight',
        ...props,
        order: `V0000${String(index + 1)}`,
      }),
    );
    const scene = sceneOf(new TestDocument(...pair, ...lines));

    expect(scene.onSameLine('one')).toEqual(['three', 'back', 'one']);
    expect(scene.onSameLine('curve')).toEqual(['curve']);
    expect(scene.onSameLine('t')).toEqual([]);
  });

  it('with ways that only share an end should not count as the same line', () => {
    const scene = sceneOf(new TestDocument(target, ...sources, ...toTarget));
    const [one = [], other = []] = ['a-t', 'b-t'].map((id) => scene.get(id)?.way);

    expect(isSameLine(one, other)).toBe(false);
  });
});

describe('right angles at the objects they connect', () => {
  it.each<[string, Point]>([
    ['top', { x: 0.5, y: 0 }],
    ['right', { x: 1, y: 0.5 }],
    ['bottom', { x: 0.5, y: 1 }],
    ['a corner', { x: 1, y: 1 }],
  ])(
    'OBJ-04 AK12: with a chosen place at the far side (%s) should go around the object',
    (_, anchor) => {
      const end = connector('c', at('a'), at('t', anchor), 'elbow');

      const scene = sceneOf(new TestDocument(target, note('a', 0, 300), end));

      // The line itself may touch the outline where it ends.
      const inside = grow({ x: 900, y: 300, width: 200, height: 200 }, -2);
      expect(touches(scene.get('c')?.way ?? [], inside)).toBe(false);
    },
  );

  it('OBJ-04 AK12: with a frame around the other end should run within the frame', () => {
    const frame = testObject('f', 'frame', { x: -100, y: -100, width: 1500, height: 900 });
    const end = connector('c', at('a'), at('f', { x: 1, y: 0.5 }), 'elbow');

    const scene = sceneOf(new TestDocument(frame, note('a', 0, 300), end));

    expect(lastOf(scene, 'c')).toEqual([1400, 350]);
  });
});
