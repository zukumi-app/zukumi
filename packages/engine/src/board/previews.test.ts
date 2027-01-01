import type { TurnedRect } from '@zukumi/model';
import { describe, expect, it } from 'vitest';
import type { ObjectTemplate } from '../contract.ts';
import { asShown, fittedTo } from '../kinds/reshapes.ts';
import { Scene } from '../scene/scene.ts';
import { TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Previews } from './previews.ts';

const template: ObjectTemplate = {
  kind: 'note',
  props: { format: 'normal', scale: 1, color: 'mint' },
};

const noteBox: TurnedRect = {
  x: 0,
  y: 0,
  width: 200,
  height: 200,
  rotation: 0,
  turnsAround: 'center',
};

function shapeOf(width: number, height: number): ObjectTemplate {
  return {
    kind: 'shape',
    props: {
      variant: 'rectangle',
      width,
      height,
      fill: 'mint',
      stroke: 'ink',
      strokeWidth: 2,
      strokeStyle: 'solid',
      opacity: 1,
      align: 'center',
    },
  };
}

function setUp(): { previews: Previews; scene: Scene } {
  const scene = new Scene(() => undefined);
  scene.load(new TestDocument(testObject('a', 'note')));
  return { previews: new Previews(scene, () => 'new'), scene };
}

it('ZFL-10 AK2: with a new object in the hand should show it in its real size', () => {
  const { previews, scene } = setUp();

  previews.offer(template, { x: 500, y: 400 });

  expect(scene.get('new')?.rect).toEqual({ x: 400, y: 300, width: 200, height: 200 });
});

it('with the pointer moving on should report the way and keep the object', () => {
  const { previews } = setUp();
  previews.offer(template, { x: 500, y: 400 });

  const next = previews.offer(template, { x: 530, y: 390 });

  expect(next).toEqual({ object: 'new', isNew: false, by: { x: 30, y: -10 } });
});

it('ZFL-10 AK3: with a withdrawn object should leave nothing', () => {
  const { previews, scene } = setUp();
  previews.offer(template, { x: 500, y: 400 });

  previews.withdraw();

  expect(scene.get('new')).toBeUndefined();
  expect(previews.offered).toBeNull();
});

it('with a shape being drawn should show it in its current size as one object', () => {
  const { previews, scene } = setUp();
  previews.draw(shapeOf(60, 30), { x: 10, y: 20 });

  previews.draw(shapeOf(90, 40), { x: 10, y: 20 });

  expect(scene.get('new')?.rect).toEqual({ x: 10, y: 20, width: 90, height: 40 });
  expect(scene.layers).toHaveLength(2);
});

it('with a tool waiting should draw its object half transparent, but not on the board', () => {
  const { previews, scene } = setUp();

  const { bounds, opacity } = previews.ghostOf(shapeOf(60, 30));

  expect(bounds).toEqual({ x: -30, y: -15, width: 60, height: 30 });
  expect(opacity).toBe(0.5);
  expect(scene.layers).toHaveLength(1);
});

it('NOT-06 AK1: with objects waiting for a confirmation should only draw them', () => {
  const { previews, scene } = setUp();

  previews.announce([testObject('b', 'note', { x: 300 })]);

  const { groups, places } = previews.announced;
  expect(groups).toMatchObject([{ object: 'b', opacity: 0.5 }]);
  expect(places.get('b')).toEqual({ x: 300, y: 0, width: 200, height: 200 });
  expect(scene.layers).toHaveLength(1);
});

it('NOT-07: with a preview of a note should not name an author', () => {
  const { previews, scene } = setUp();
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.setCaptionTools({
    language: 'de',
    personName: () => null,
    noteAuthor: () => 'Person A',
  });

  previews.announce([testObject('b', 'note', { author: 'p1' }, 'Kasse')]);

  const texts = previews.announced.groups.flatMap(({ items }) =>
    items.filter(({ type }) => type === 'text'),
  );
  expect(texts).toHaveLength(1);
});

it('NOT-06 AK1: with the confirmation given should show nothing any more', () => {
  const { previews } = setUp();
  previews.announce([testObject('b', 'note')]);

  previews.announce([]);

  expect(previews.announced.groups).toEqual([]);
});

it('NOT-03 AK1: with a resized note should save scale and position together', () => {
  const { previews, scene } = setUp();
  previews.reshape(
    'a',
    { ...noteBox, x: -20, y: -20, width: 240, height: 240 },
    { asShown, fittedTo },
  );
  const shown = scene.get('a')?.rect.width;

  const operations = previews.finishReshape();

  expect(shown).toBe(240);
  expect(operations).toEqual([{ op: 'set', object: 'a', props: { x: -20, y: -20, scale: 1.2 } }]);
  expect(scene.get('a')?.rect.width).toBe(200);
});

describe('a shape that is higher than it was made, because of its text', () => {
  /** 200 wide and made 60 high. Its text needs more than twice as much. */
  function setUpShape() {
    const text = 'One two three four five six seven eight nine ten eleven twelve '.repeat(2);
    const scene = new Scene(() => undefined);
    scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
    scene.load(
      new TestDocument(testObject('a', 'shape', { width: 200, height: 60, y: 100 }, text)),
    );
    const shown = () => scene.get('a')?.box ?? noteBox;
    return { previews: new Previews(scene, () => 'new'), shown, before: shown() };
  }

  it('OBJ-14 AK11: with only its width changed should not save the height of the text', () => {
    const { previews, shown, before } = setUpShape();

    previews.reshape('a', { ...before, width: 400 }, { asShown, fittedTo });

    expect(shown().height).toBeLessThan(before.height);
    expect(previews.finishReshape()).toEqual([{ op: 'set', object: 'a', props: { width: 400 } }]);
  });

  it('OBJ-14 AK11: with the upper edge brought down too far should keep the lower one', () => {
    const { previews, shown, before } = setUpShape();

    previews.reshape(
      'a',
      { ...before, y: before.y + 50, height: before.height - 50 },
      { asShown, fittedTo },
    );

    expect(shown()).toMatchObject({ y: before.y, height: before.height });
  });
});

it('ZFL-06: with a turned note should save only its angle', () => {
  const { previews } = setUp();
  previews.reshape('a', { ...noteBox, rotation: 44.99999 }, { asShown, fittedTo });

  expect(previews.finishReshape()).toEqual([{ op: 'set', object: 'a', props: { rotation: 45 } }]);
});

it('with an angle just below a full turn should save an upright object', () => {
  const { previews } = setUp();
  previews.reshape('a', { ...noteBox, x: 5, rotation: 359.99999 }, { asShown, fittedTo });

  expect(previews.finishReshape()).toEqual([{ op: 'set', object: 'a', props: { x: 5 } }]);
});

it('with nothing changed should save nothing', () => {
  const { previews } = setUp();
  previews.reshape('a', noteBox, { asShown, fittedTo });

  expect(previews.finishReshape()).toEqual([]);
});

it('with a look tried out should show it, and the old one again afterwards', () => {
  const { previews, scene } = setUp();
  const document = new TestDocument(testObject('a', 'note'));
  const colorNow = () => {
    const object = scene.get('a')?.object;
    return object?.kind === 'note' ? object.props.color : null;
  };
  const before = colorNow();

  previews.tryOut([{ op: 'set', object: 'a', props: { color: 'mint' } }], document);
  expect(colorNow()).toBe('mint');
  previews.tryOut([{ op: 'set', object: 'gone', props: { color: 'mint' } }], document);

  expect(colorNow()).toBe(before);
});
