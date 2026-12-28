import type { BoardObject, Id } from '@zukumi/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { type Apart, openDocument, OpenScene } from './open-scene.ts';
import { Scene } from './scene.ts';
import type { SceneObject } from './scene-object.ts';

const idsOf = (entries: readonly SceneObject[]): Id[] => entries.map(({ object }) => object.id);

function shape(id: Id, x: number, y: number): BoardObject {
  return testObject(id, 'shape', { x, y, width: 100, height: 100, order: 'V00001' });
}

/** From the left to the right, over a note in the middle. */
const line = testObject('line', 'connector', {
  route: 'elbow',
  start: { object: 'left', anchor: null, x: 0, y: 0 },
  end: { object: 'right', anchor: null, x: 0, y: 0 },
  order: 'V00002',
});

/** Ids that only this person sees. A test changes them together with the scene. */
let hidden: Set<Id>;
let isRound: boolean;

beforeEach(() => {
  hidden = new Set(['own']);
  isRound = true;
});

function setUp(...objects: BoardObject[]) {
  const document = new TestDocument(...objects);
  const isApart = (id: Id): boolean => isRound && hidden.has(id);
  const scene = new Scene(
    (error) => {
      throw error;
    },
    undefined,
    isApart,
  );
  scene.load(document);
  scene.route(Infinity);
  const apart: Apart = { has: isApart, takesNotes: true };
  const open = new OpenScene(scene, () => (isRound ? apart : null));
  return { document, scene, open, apart };
}

describe('WRK-05 AK3: with an own hidden note', () => {
  const own = testObject('own', 'note', { x: 300, y: 0, groups: ['g'], order: 'V00009' });

  it('should not find it by its id', () => {
    const { open, scene } = setUp(shape('s', 0, 0), own);

    expect(open.get('own')).toBeUndefined();
    expect(open.get('s')).toBe(scene.get('s'));
  });

  it('should leave it out of all layers and out of every area', () => {
    const { open } = setUp(shape('s', 0, 0), own);

    expect(idsOf(open.layers)).toEqual(['s']);
    expect(idsOf(open.within({ x: 0, y: 0, width: 600, height: 600 }))).toEqual(['s']);
  });

  it('should find what lies below it instead', () => {
    const { open } = setUp(shape('s', 350, 50), own);

    expect(open.objectAround({ x: 400, y: 100 }, () => true)?.object.id).toBe('s');
  });

  it('should still only find what is wanted', () => {
    const { open } = setUp(shape('s', 350, 50), own);

    expect(open.objectAround({ x: 400, y: 100 }, ({ kind }) => kind === 'note')).toBeNull();
  });

  it('should not name it as a member of its group', () => {
    const grouped = testObject('n', 'note', { x: 0, y: 0, groups: ['g'], order: 'V00001' });
    const { open } = setUp(grouped, own);

    expect(open.membersOf('g')).toEqual(['n']);
  });

  it('should leave out a connector that only this person sees', () => {
    hidden.add('line');
    const { open } = setUp(shape('left', 0, 0), shape('right', 600, 0), line);

    expect(open.connectorsAt(new Set(['left']))).toEqual([]);
  });

  it('should count it again as soon as everybody sees it', () => {
    const { open, scene } = setUp(shape('s', 0, 0), own);
    const during = idsOf(open.layers);

    isRound = false;
    scene.refresh(['own']);

    expect(during).toEqual(['s']);
    expect(idsOf(open.layers)).toEqual(['s', 'own']);
  });

  it('should leave out one that was open until now', () => {
    const { document, open, scene } = setUp(shape('s', 0, 0));
    document.put(testObject('late', 'note', { x: 300, y: 0, order: 'V00003' }));
    scene.refresh(['late']);
    const before = idsOf(open.layers);

    hidden.add('late');
    scene.refresh(['late']);

    expect(before).toEqual(['s', 'late']);
    expect(idsOf(open.layers)).toEqual(['s']);
  });
});

describe('WRK-05 AK3: with an own hidden note on the way of a connector', () => {
  const own = testObject('own', 'note', { x: 250, y: -50, order: 'V00009' });
  const ends = [shape('left', 0, 0), shape('right', 600, 0)];

  it('should let the connector run as everybody else sees it', () => {
    const { open } = setUp(...ends, line, own);

    expect(open.get('line')?.way).toEqual(setUp(...ends, line).open.get('line')?.way);
  });

  it('should lead it around the note once everybody sees it', () => {
    const { open, scene } = setUp(...ends, line, own);
    const straight = open.get('line')?.rect.height;

    isRound = false;
    scene.refresh(['own']);
    scene.route(Infinity);

    expect(straight).toBe(0);
    expect(open.get('line')?.rect.height).toBeGreaterThan(50);
  });

  it('should lead it straight again once the note is hidden', () => {
    hidden.clear();
    const { open, scene } = setUp(...ends, line, own);
    const around = open.get('line')?.rect.height;

    hidden.add('own');
    scene.refresh(['own']);
    scene.route(Infinity);

    expect(around).toBeGreaterThan(50);
    expect(open.get('line')?.rect.height).toBe(0);
  });
});

describe.each(['open', 'closed'] as const)(
  'WRK-05 AK3: with an own hidden note on top of an %s stack',
  (fan) => {
    const stack = testObject('stack', 'stack', { x: 0, y: 0, fan, order: 'V00001' });
    const inStack = (id: Id, rank: string): BoardObject =>
      testObject(id, 'note', { x: 0, y: 0, parent: 'stack', rank, order: 'V00002' });
    const notes = [inStack('top', 'V00003'), inStack('bottom', 'V00005')];

    it('should show the stack and its notes as everybody else sees them', () => {
      const { open } = setUp(stack, ...notes, inStack('own', 'V00001'));

      const without = setUp(stack, ...notes).open;
      expect(open.layers.map(({ object, rect }) => [object.id, rect])).toEqual(
        without.layers.map(({ object, rect }) => [object.id, rect]),
      );
      expect(open.notesIn('stack').map(({ id }) => id)).toEqual(['top', 'bottom']);
    });

    it('should let the person take the hidden note by itself', () => {
      const own = inStack('own', 'V00001');
      const { scene } = setUp(stack, ...notes, own);

      expect(scene.closedStackOf(own)).toBeNull();
      expect(idsOf(scene.selectable)).toContain('own');
    });
  },
);

describe('with nothing hidden', () => {
  it('should answer like the scene itself', () => {
    isRound = false;
    const { open, scene } = setUp(shape('s', 0, 0), testObject('own', 'note', { x: 300, y: 0 }));

    expect(open.get('own')).toBe(scene.get('own'));
    expect(open.layers).toBe(scene.layers);
  });

  it('should hand on the document as it is', () => {
    const { document } = setUp(shape('s', 0, 0));

    expect(openDocument(document, null)).toBe(document);
  });
});

it('WRK-05 AK3: with an own hidden note should leave it out of the document', () => {
  const { apart, document } = setUp(
    shape('s', 0, 0),
    testObject('own', 'note', { x: 300, y: 0, order: 'V00009' }),
  );

  const open = openDocument(document, apart);

  expect(open.size).toBe(1);
  expect([...open.ids()]).toEqual(['s']);
  expect(open.get('own')).toBeUndefined();
  expect(open.get('s')).toBe(document.get('s'));
});

describe('with what an object says about itself', () => {
  it('should answer for objects everybody sees like the scene', () => {
    const locked = testObject('s', 'shape', { x: 0, y: 0, width: 100, height: 100, locked: true });
    const { open, scene } = setUp(locked, shape('t', 300, 0));
    const free = open.get('t')?.object ?? locked;

    expect([open.isFixed(locked), open.isAnchored(locked), open.isProtected(locked)]).toEqual([
      true,
      true,
      false,
    ]);
    expect([open.isFixed(free), open.isAnchored(free)]).toEqual([false, false]);
    expect(open.revision).toBe(scene.revision);
  });

  it('should name all topics below one, over any number of others', () => {
    const topic = (id: Id, branch: Id | null): BoardObject =>
      testObject(id, 'mindmap_node', { x: 0, y: 0, branch, side: 'right', order: 'V00001' });
    const { open } = setUp(topic('root', null), topic('idea', 'root'), topic('detail', 'idea'));

    expect([...open.topicsBelow('root')]).toEqual(['idea', 'detail']);
  });

  it('should know the font size a note takes by itself, whatever it has agreed on', () => {
    const small = testObject('n', 'note', { x: 0, y: 0, fontSizeLimit: 10 }, 'Ladder');
    const { open, scene } = setUp(small);
    scene.setTextTools({ measure: testMeasure, splitWord: () => [] });

    const size = open.naturalFontSize(small);

    expect(size).toBeGreaterThan(10);
  });
});
