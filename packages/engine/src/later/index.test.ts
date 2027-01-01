import type { BoardObject, ObjectOf } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';

const tools = { measure: testMeasure, splitWord: () => [] };
const note = testObject('note', 'note');
/** Every way in which one object of a later kind arranges others, and the ones that stand alone. */
const boards: [string, BoardObject[]][] = [
  [
    'a kanban board with a card',
    [
      testObject('kanban', 'kanban', { x: 400 }),
      testObject('card', 'card', { parent: 'kanban' }, 'Drill'),
    ],
  ],
  [
    'a stack with notes',
    [
      testObject('stack', 'stack', { x: 400, fan: 'open' }),
      testObject('first', 'note', { parent: 'stack', rank: 'V1' }),
      testObject('second', 'note', { parent: 'stack', rank: 'V2' }),
    ],
  ],
  [
    'a mind map with a topic below',
    [
      testObject('root', 'mindmap_node', { x: 400 }, 'Workshop'),
      testObject('topic', 'mindmap_node', { branch: 'root', order: 'V1' }, 'Wood'),
    ],
  ],
  ['a covered note', [testObject('sheet', 'hidden_sheet', { x: 400 })]],
  ['a table', [testObject('table', 'table', { x: 400 })]],
  [
    'a connector at a mind map',
    [
      testObject('root', 'mindmap_node', { x: 400 }, 'Workshop'),
      testObject('connector', 'connector', {
        start: { object: 'root', anchor: { x: 0.5, y: 1 }, x: 0, y: 0 },
        end: { object: null, anchor: null, x: 700, y: 700 },
      }),
    ],
  ],
  ['swimlanes', [testObject('lanes', 'lanes', { x: 400 })]],
  ['a pad', [testObject('pad', 'pad', { x: 400 })]],
  ['a link card', [testObject('link', 'link_card', { x: 400 })]],
  ['a figure', [testObject('figure', 'person_figure', { x: 400 })]],
];

function placesIn(scene: Scene) {
  return scene.layers.map(({ object, rect }) => [object.id, rect]);
}

/** As the engine is right after opening. */
async function engineWithoutParts() {
  vi.resetModules();
  const [{ Scene: Fresh }, { loadLaterParts }] = await Promise.all([
    import('../scene/scene.ts'),
    import('./index.ts'),
  ]);
  return { Fresh, loadLaterParts };
}
let engine: Awaited<ReturnType<typeof engineWithoutParts>>;

beforeEach(async () => {
  engine = await engineWithoutParts();
});

it.each(boards)('Q-08: with %s should show everything else', (...[, objects]) => {
  const scene = new engine.Fresh(() => undefined);
  scene.setTextTools(tools);

  scene.load(new TestDocument(note, testObject('shape', 'shape', { x: 900 }), ...objects));

  const shown = placesIn(scene).map(([id]) => id);
  expect(shown).toEqual(expect.arrayContaining(['note', 'shape']));
  expect(shown).not.toContain(objects[0]?.id);
});

it.each(boards)('Q-08: with %s should look complete once it is there', async (...[, objects]) => {
  const document = new TestDocument(note, ...objects);
  const complete = new Scene(() => undefined);
  complete.setTextTools(tools);
  complete.load(document);
  const scene = new engine.Fresh(() => undefined);
  scene.setTextTools(tools);
  scene.load(document);

  await engine.loadLaterParts();
  scene.refresh(scene.takeMissing());

  expect(placesIn(scene)).toEqual(placesIn(complete));
});

it('Q-08: with a note somebody takes care of should show it at once and ask for the figure', () => {
  const onMissing = vi.fn<(...given: unknown[]) => void>();
  const scene = new engine.Fresh(() => undefined, onMissing);

  scene.load(new TestDocument(testObject('note', 'note', { assignee: 'mira' })));

  expect(placesIn(scene).map(([id]) => id)).toEqual(['note']);
  expect(onMissing).toHaveBeenCalledTimes(1);
  expect([...scene.takeMissing()]).toEqual(['note']);
});

it('Q-08, OBJ-14 AK12: with a shape somebody takes care of should name them once it is there', async () => {
  const scene = new engine.Fresh(() => undefined);
  scene.setTextTools(tools);
  scene.setCaptionTools({ language: 'en', personName: () => 'Mira' });
  scene.load(new TestDocument(testObject('shape', 'shape', { assignee: 'mira' })));
  for (const entry of scene.layers) scene.layOut(entry);
  const before = scene.layers.map(({ texts }) => [...texts.keys()]);

  await engine.loadLaterParts();
  scene.refresh(scene.takeMissing());

  for (const entry of scene.layers) scene.layOut(entry);
  expect(before).toEqual([['text']]);
  expect(scene.layers.map(({ texts }) => [...texts.keys()])).toEqual([['text', 'assignee/0']]);
});

const straight = (look: Partial<ObjectOf<'connector'>['props']>): BoardObject =>
  testObject('connector', 'connector', {
    route: 'straight',
    start: { object: null, anchor: null, x: 0, y: 0 },
    end: { object: null, anchor: null, x: 400, y: 200 },
    ...look,
  });

it.each([
  ['a double line', testObject('shape', 'shape', { strokeStyle: 'double' })],
  ['a line with teeth', testObject('shape', 'shape', { strokeStyle: 'zigzag' })],
  ['a double side', testObject('frame', 'frame', { edgeTop: 'double' })],
  ['a double connector', straight({ strokeStyle: 'double' })],
  ['a connector with teeth', straight({ strokeStyle: 'zigzag' })],
  ['a double connector that jumps', straight({ strokeStyle: 'double', jumpsLines: true })],
  ['a connector with teeth that jumps', straight({ strokeStyle: 'zigzag', jumpsLines: true })],
  ['a double connector in a curve', straight({ strokeStyle: 'double', route: 'curved' })],
])('Q-08, OBJ-03 AK1: with %s should draw it once it can', async (_case, object) => {
  const scene = new engine.Fresh(() => undefined);
  scene.load(new TestDocument(object));
  const drawn = () => JSON.stringify(scene.layers.map((entry) => scene.groupOf(entry)));
  const before = drawn();

  await engine.loadLaterParts();
  scene.refresh(scene.takeMissing());

  expect(drawn().length).toBeGreaterThan(before.length);
});

it('Q-08: with several such objects should ask for the code once', () => {
  const onMissing = vi.fn<(...given: unknown[]) => void>();
  const scene = new engine.Fresh(() => undefined, onMissing);

  scene.load(new TestDocument(...boards.flatMap(([, objects]) => objects)));

  expect(onMissing).toHaveBeenCalledTimes(1);
});

it('Q-08: with ordinary objects should not ask for it', () => {
  const onMissing = vi.fn<(...given: unknown[]) => void>();
  const scene = new engine.Fresh(() => undefined, onMissing);

  scene.load(new TestDocument(note, testObject('shape', 'shape')));

  expect(onMissing).not.toHaveBeenCalled();
});

it('Q-08: with an export should know every kind from the beginning', async () => {
  await import('../export/drawing.ts');

  const { areLaterPartsHere } = await import('./index.ts');
  expect(areLaterPartsHere()).toBe(true);
});

it('Q-08, OBJ-04 AK3: with a connector around a note should run straight until the way can be searched', async () => {
  const onMissing = vi.fn<(...given: unknown[]) => void>();
  const scene = new engine.Fresh(() => undefined, onMissing);
  const free = { object: null, anchor: null, y: 50 };
  const connector = testObject('connector', 'connector', {
    ...{ route: 'elbow', start: { ...free, x: -300 }, end: { ...free, x: 600 } },
  });
  scene.load(new TestDocument(note, connector));
  scene.route(Infinity);
  const before = scene.get('connector')?.way;

  await engine.loadLaterParts();
  scene.refresh(scene.takeMissing());
  scene.route(Infinity);

  expect(onMissing).toHaveBeenCalledTimes(1);
  expect(before).toEqual([
    ['M', -300, 50],
    ['L', 600, 50],
  ]);
  expect(scene.get('connector')?.way.length).toBeGreaterThan(2);
});

it('Q-08, OBJ-04 AK3: with straight connectors across each other should make the bow once it can', async () => {
  const onMissing = vi.fn<(...given: unknown[]) => void>();
  const scene = new engine.Fresh(() => undefined, onMissing);
  const free = { object: null, anchor: null };
  const [lower, upper] = [
    testObject('lower', 'connector', {
      ...{ route: 'straight', order: 'V1' },
      ...{ start: { ...free, x: 0, y: -200 }, end: { ...free, x: 0, y: 200 } },
    }),
    testObject('upper', 'connector', {
      ...{ route: 'straight', order: 'V2' },
      ...{ start: { ...free, x: -200, y: 0 }, end: { ...free, x: 200, y: 0 } },
    }),
  ];
  scene.load(new TestDocument(lower, upper));
  const drawn = () => JSON.stringify(scene.layers.map((entry) => scene.groupOf(entry)));
  const before = drawn();

  await engine.loadLaterParts();
  scene.refresh(scene.takeMissing());

  expect(onMissing).toHaveBeenCalledTimes(1);
  expect(before).not.toContain('"C"');
  expect(drawn()).toContain('"C"');
});

it('Q-08, OBJ-04 AK3: with a way that cannot be searched yet should offer nothing to bend it by', async () => {
  const scene = new engine.Fresh(() => undefined);
  const free = { object: null, anchor: null };
  const connector = testObject('connector', 'connector', {
    ...{ route: 'elbow', bend: 40 },
    ...{ start: { ...free, x: 0, y: 0 }, end: { ...free, x: 600, y: 300 } },
  });
  scene.load(new TestDocument(connector));
  const before = scene.lineGripsOf(connector);

  await engine.loadLaterParts();
  scene.refresh(scene.takeMissing());

  expect(before).toBeNull();
  expect(scene.lineGripsOf(connector)).not.toBeNull();
});
