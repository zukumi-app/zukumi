import {
  columnTitleField,
  type BoardObject,
  type CardProps,
  type Id,
  type KanbanProps,
  type MindmapNodeProps,
} from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import { landingsOf, withPlacesInHolders, withPlacesOutside } from '../board/dropping.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

const [todo, done] = [
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
];
const width = 264;

const columns = {
  [`columns/${todo}`]: { rank: 'V00000', width },
  [`columns/${done}`]: { rank: 'V00001', width },
} as Pick<KanbanProps, `columns/${string}`>;
const kanban = testObject('kanban', 'kanban', { x: 100, y: 50, ...columns });

function card(id: Id, column: Id, rank: string, props: Partial<CardProps> = {}): BoardObject {
  return testObject(id, 'card', { parent: 'kanban', slot: { column, rank }, ...props }, id);
}

function topic(id: Id, branch: Id | null, props: Partial<MindmapNodeProps> = {}): BoardObject {
  return testObject(id, 'mindmap_node', { branch, ...props }, id);
}

function sceneWith(...objects: BoardObject[]) {
  const document = new TestDocument(...objects);
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(document);
  const change = (...changed: BoardObject[]): void => {
    for (const object of changed) document.put(object);
    scene.refresh(changed.map(({ id }) => id));
  };
  const remove = (id: Id): void => {
    document.remove(id);
    scene.refresh([id]);
  };
  const rectOf = (id: Id) => {
    const rect = scene.get(id)?.rect;
    if (rect === undefined) throw new Error(`${id} is not to be seen`);
    return rect;
  };
  return { scene, change, remove, rectOf };
}

/** What laying one object down there writes. */
function dropped(scene: Scene, id: Id, by: { x: number; y: number }): unknown {
  const move = { op: 'set', object: id, props: {} } as const;
  const [operation] = withPlacesInHolders([move], scene, [id], by);
  return operation?.op === 'set' ? operation.props : null;
}

describe('kanban', () => {
  it('OBJ-10 AK1: with cards in a column should stack them by their rank', () => {
    const { rectOf } = sceneWith(kanban, card('b', todo, 'V00002'), card('a', todo, 'V00001'));

    const [first, second] = [rectOf('a'), rectOf('b')];

    expect(first.x).toBe(second.x);
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    expect(first.width).toBeLessThan(width);
  });

  it('OBJ-10 AK1: with a card moved to another column should close the gap it leaves', () => {
    const { change, rectOf } = sceneWith(
      kanban,
      card('a', todo, 'V00001'),
      card('b', todo, 'V00002'),
    );
    const top = rectOf('a').y;

    change(card('a', done, 'V00001'));

    expect(rectOf('b').y).toBe(top);
    expect(rectOf('a').x).toBeGreaterThan(rectOf('b').x + width - 1);
  });

  it('OBJ-10: with a card of a column that is gone should show it in the first one', () => {
    const { rectOf } = sceneWith(kanban, card('a', 'gone', 'V00001'), card('b', todo, 'V00002'));

    expect(rectOf('a').x).toBe(rectOf('b').x);
  });

  it('OBJ-10: with more cards than have room should grow, and shrink again', () => {
    const cards = Array.from({ length: 8 }, (_, index) =>
      card(`card-${String(index)}`, todo, `V0000${String(index)}`),
    );
    const { scene, remove } = sceneWith(kanban, ...cards);
    const before = scene.get('kanban')?.rect.height ?? 0;

    for (const { id } of cards) remove(id);

    expect(before).toBeGreaterThan(480);
    expect(scene.get('kanban')?.rect.height).toBe(480);
  });

  it('OBJ-10: with a moved kanban should take its cards along', () => {
    const { change, rectOf } = sceneWith(kanban, card('a', todo, 'V00001'));
    const before = rectOf('a');

    change({ ...kanban, props: { ...kanban.props, x: 400 } } as BoardObject);

    expect(rectOf('a').x).toBe(before.x + 300);
  });

  it('OBJ-10 AK1: with a point on the title of a column should mean this title', () => {
    const { scene } = sceneWith(kanban);
    const entry = scene.get('kanban');

    const field = entry && scene.fieldAt(entry, { x: 100 + width + 60, y: 50 + 70 });

    expect(field).toBe(columnTitleField(done));
  });

  it('OBJ-10 AK1: with a card laid down between two others should get a rank between them', () => {
    const { scene, rectOf } = sceneWith(
      kanban,
      card('a', todo, 'V00001'),
      card('b', todo, 'V00002'),
      testObject('new', 'card', { x: 2_000, y: 0 }),
    );
    const [from, to] = [rectOf('new'), rectOf('b')];

    const props = dropped(scene, 'new', { x: to.x - from.x, y: to.y - 60 - from.y });

    expect(props).toMatchObject({ parent: 'kanban', slot: { column: todo } });
    const { rank } = (props as { slot: { rank: string } }).slot;
    expect(rank > 'V00001' && rank < 'V00002').toBe(true);
  });

  it('OBJ-10: with a card pulled out should lie where it was let go', () => {
    const { scene, rectOf } = sceneWith(kanban, card('a', todo, 'V00001'));
    const { x, y } = rectOf('a');

    const props = dropped(scene, 'a', { x: 2_000, y: 10 });

    expect(props).toEqual({ parent: null, slot: null, x: x + 2_000, y: y + 10 });
  });
});

describe('where a card would land', () => {
  const landings = (
    { scene, rectOf }: ReturnType<typeof sceneWith>,
    id: Id,
    to: { x: number; y: number },
    held: readonly Id[] = [id],
  ) => {
    const { x, y } = rectOf(id);
    return landingsOf(new Set(held), { x: to.x - x, y: to.y - y }, scene);
  };
  const free = testObject('new', 'card', { x: 2_000, y: 0 });

  it('OBJ-10 AK1: with a card held between two others should point between them', () => {
    const cards = [card('a', todo, 'V00001'), card('b', todo, 'V00002')];
    const setting = sceneWith(kanban, ...cards, free);
    const [a, b] = [setting.rectOf('a'), setting.rectOf('b')];

    const [landing, ...others] = landings(setting, 'new', { x: b.x, y: b.y - 60 });

    expect(others).toEqual([]);
    expect(landing?.at).toBeGreaterThan(a.y + a.height);
    expect(landing?.at).toBeLessThan(b.y);
    expect([landing?.from, landing?.to]).toEqual([a.x, a.x + a.width]);
  });

  it('OBJ-10 AK1: with a card held over an empty column should point below its title', () => {
    const setting = sceneWith(kanban, card('a', todo, 'V00001'), free);
    const a = setting.rectOf('a');

    const [landing] = landings(setting, 'new', { x: a.x + width, y: a.y + 200 });

    expect(landing?.at).toBeLessThan(a.y);
    expect(landing?.from).toBeGreaterThan(a.x + a.width);
  });

  it('OBJ-10 AK1: with a card held beside the kanban should point nowhere', () => {
    const setting = sceneWith(kanban, card('a', todo, 'V00001'));

    expect(landings(setting, 'a', { x: 3_000, y: 0 })).toEqual([]);
  });

  it.each([
    ['over a kanban', 0],
    ['far away from it', 5_000],
  ])('Q-02, OBJ-10 AK1: with many cards held %s should go through the board only once', (_, y) => {
    const cards = Array.from({ length: 50 }, (_card, index) =>
      testObject(`card-${String(index)}`, 'card', { x: 200, y: 200 + y }),
    );
    const { scene } = sceneWith(kanban, ...cards);
    const layers = vi.spyOn(scene, 'layers', 'get');

    landingsOf(new Set(cards.map(({ id }) => id)), { x: 0, y: 0 }, scene);

    expect(layers).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['only a note', ['note']],
    ['the kanban with its cards', ['kanban', 'a']],
  ])('Q-01, OBJ-10: with %s held should not look for a place', (_case, held) => {
    const note = testObject('note', 'note', { x: 200, y: 200 });
    const { scene } = sceneWith(kanban, card('a', todo, 'V00001'), note);
    const layers = vi.spyOn(scene, 'layers', 'get');

    expect(landingsOf(new Set(held), { x: 0, y: 0 }, scene)).toEqual([]);

    expect(layers).not.toHaveBeenCalled();
  });

  it('OBJ-10: with the whole kanban held should point nowhere', () => {
    const setting = sceneWith(kanban, card('a', todo, 'V00001'));

    expect(landings(setting, 'a', { x: 200, y: 200 }, ['kanban', 'a'])).toEqual([]);
  });
});

it('OBJ-10: with a deleted kanban should leave its cards where they were seen', () => {
  const { scene, rectOf } = sceneWith(kanban, card('a', todo, 'V00001'));
  const { x, y } = rectOf('a');
  const detached = { op: 'set', object: 'a', props: { parent: null } } as const;

  const operations = withPlacesOutside([detached], scene, new Set(['kanban']));

  expect(operations).toEqual([{ ...detached, props: { parent: null, slot: null, x, y } }]);
});

describe('mind map', () => {
  const root = topic('root', null, { x: 500, y: 300 });

  it('OBJ-11 AK1: with subtopics should arrange them beside their topic, wherever they were', () => {
    const { rectOf } = sceneWith(
      root,
      topic('a', 'root', { x: -900, rank: 'V00001' }),
      topic('b', 'root', { rank: 'V00002' }),
      topic('left', 'root', { side: 'left' }),
    );

    const [middle, a, b, left] = ['root', 'a', 'b', 'left'].map(rectOf);

    expect(a?.x).toBeGreaterThan((middle?.x ?? 0) + (middle?.width ?? 0));
    expect(b?.y).toBeGreaterThan(a?.y ?? 0);
    expect((left?.x ?? 0) + (left?.width ?? 0)).toBeLessThan(middle?.x ?? 0);
  });

  it('OBJ-11 AK2: with a collapsed topic should hide what belongs to it and say how much', () => {
    const { scene, change } = sceneWith(root, topic('a', 'root'), topic('b', 'a'), topic('c', 'b'));

    change(topic('a', 'root', { collapsed: true }));

    expect(scene.layers.map(({ object }) => object.id).sort()).toEqual(['a', 'root']);
    const entry = scene.get('a');
    if (entry !== undefined) scene.layOut(entry);
    const words = entry === undefined ? [] : scene.groupOf(entry).items;
    expect(words.flatMap((item) => (item.type === 'text' ? item.text.paragraphs : []))).toEqual([
      'a',
      '2',
    ]);
  });

  it('OBJ-11 AK2: with an opened topic should show everything again', () => {
    const { scene, change } = sceneWith(
      root,
      topic('a', 'root', { collapsed: true }),
      topic('b', 'a'),
    );

    change(topic('a', 'root'));

    expect(scene.get('b')).toBeDefined();
  });

  it('OBJ-11 AK2: with another branch should move with everything below it', () => {
    const { change, rectOf } = sceneWith(
      root,
      topic('a', 'root', { rank: 'V00001' }),
      topic('b', 'root', { rank: 'V00002' }),
      topic('c', 'b'),
    );

    change(topic('b', 'a', { rank: 'V00002' }));

    expect(rectOf('b').x).toBeGreaterThan(rectOf('a').x);
    expect(rectOf('c').x).toBeGreaterThan(rectOf('b').x);
  });

  it('OBJ-11: with a circle of topics should still show all of them', () => {
    const { scene } = sceneWith(topic('a', 'b'), topic('b', 'a'));

    expect(scene.layers.length).toBeGreaterThan(0);
  });

  it('OBJ-11 AK2: with a topic laid down on another one should belong to it', () => {
    const { scene, rectOf } = sceneWith(
      root,
      topic('a', 'root', { rank: 'V00001' }),
      topic('b', 'root', { rank: 'V00002' }),
    );
    const [from, to] = [rectOf('b'), rectOf('a')];

    const props = dropped(scene, 'b', { x: to.x - from.x, y: to.y - from.y });

    expect(props).toMatchObject({ branch: 'a' });
  });

  it('OBJ-11 AK1: with a topic pulled across the root should change the side', () => {
    const { scene } = sceneWith(root, topic('a', 'root'));

    expect(dropped(scene, 'a', { x: -400, y: 0 })).toMatchObject({ branch: 'root', side: 'left' });
  });

  it('OBJ-11 AK2: with a topic laid down on its own subtopic should not belong to it', () => {
    const { scene, rectOf } = sceneWith(root, topic('a', 'root'), topic('b', 'a'));
    const [from, to] = [rectOf('a'), rectOf('b')];

    const props = dropped(scene, 'a', { x: to.x - from.x, y: to.y - from.y });

    expect(props).toMatchObject({ branch: 'root' });
  });
});
