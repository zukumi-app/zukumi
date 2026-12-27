import type { BoardObject } from '@zukumi/model';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('a scene whose code for some kinds is still loading', () => {
  it.each(boards)('Q-08: with %s should show everything else', (_, objects) => {
    const scene = new engine.Fresh(() => undefined);
    scene.setTextTools(tools);

    scene.load(new TestDocument(note, testObject('shape', 'shape', { x: 900 }), ...objects));

    const shown = placesIn(scene).map(([id]) => id);
    expect(shown).toEqual(expect.arrayContaining(['note', 'shape']));
    expect(shown).not.toContain(objects[0]?.id);
  });

  it.each(boards)('Q-08: with %s should look complete once it is there', async (_, objects) => {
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
    const onMissing = vi.fn();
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
    expect(scene.layers.map(({ texts }) => [...texts.keys()])).toEqual([['text', 'assignee']]);
  });

  it('Q-08: with several such objects should ask for the code once', () => {
    const onMissing = vi.fn();
    const scene = new engine.Fresh(() => undefined, onMissing);

    scene.load(new TestDocument(...boards.flatMap(([, objects]) => objects)));

    expect(onMissing).toHaveBeenCalledTimes(1);
  });

  it('Q-08: with ordinary objects should not ask for it', () => {
    const onMissing = vi.fn();
    const scene = new engine.Fresh(() => undefined, onMissing);

    scene.load(new TestDocument(note, testObject('shape', 'shape')));

    expect(onMissing).not.toHaveBeenCalled();
  });
});

it('Q-08: with an export should know every kind from the beginning', async () => {
  await import('../export/drawing.ts');

  const { areLaterPartsHere } = await import('./index.ts');
  expect(areLaterPartsHere()).toBe(true);
});
