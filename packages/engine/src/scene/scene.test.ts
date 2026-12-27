import type { BoardObject, Mark, RichText } from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import type { SplitWord, TextMeasure } from '../text/index.ts';
import { Scene } from './scene.ts';

const wholeWords: SplitWord = () => [];

function sceneOf(
  document: TestDocument,
  onError: (error: unknown) => void = () => undefined,
): Scene {
  const scene = new Scene(onError);
  scene.setTextTools({ measure: testMeasure, splitWord: wholeWords });
  scene.load(document);
  return scene;
}

const idsOf = (scene: Scene): string[] => scene.layers.map(({ object }) => object.id);

describe('scene', () => {
  it('with several objects should stack them by their order', () => {
    const scene = sceneOf(
      new TestDocument(
        testObject('top', 'note', { order: 'V00002' }),
        testObject('bottom', 'note', { order: 'V00001' }),
      ),
    );

    expect(idsOf(scene)).toEqual(['bottom', 'top']);
  });

  it('with a new layer for an object should stack it anew', () => {
    const document = new TestDocument(
      testObject('a', 'note', { order: 'V00001' }),
      testObject('b', 'note', { order: 'V00002' }),
    );
    const scene = sceneOf(document);
    expect(idsOf(scene)).toEqual(['a', 'b']);

    document.put(testObject('a', 'note', { order: 'V00003' }));
    scene.refresh(['a']);

    expect(idsOf(scene)).toEqual(['b', 'a']);
  });

  it('ZFL-11 AK3: with an object that is not on the board should tell its real size', () => {
    const scene = sceneOf(new TestDocument());

    const { width, height } = scene.sizeOf(testObject('card', 'card'));

    expect(width).toBe(240);
    expect(height).toBeGreaterThan(0);
    expect(height).toBeLessThan(width);
    expect(idsOf(scene)).toEqual([]);
  });

  it('with overlapping objects should find the upper one', () => {
    const scene = sceneOf(
      new TestDocument(
        testObject('below', 'note', { order: 'V00001' }),
        testObject('above', 'note', { order: 'V00002', x: 100 }),
      ),
    );

    expect(scene.objectAt({ x: 150, y: 50 }, 0)?.object.id).toBe('above');
  });

  it('ZFL-04 AK4: with a point inside an empty shape should reach what lies within', () => {
    const scene = sceneOf(
      new TestDocument(
        testObject('note', 'note', { order: 'V00001', scale: 0.5 }),
        testObject('frame', 'shape', {
          order: 'V00002',
          fill: 'none',
          x: -100,
          y: -100,
          width: 400,
          height: 400,
        }),
      ),
    );

    expect(scene.objectAt({ x: 50, y: 50 }, 6)?.object.id).toBe('note');
    expect(scene.objectAt({ x: -100, y: 50 }, 6)?.object.id).toBe('frame');
  });

  it('ZFL-06: with a turned object should find it where it lies now', () => {
    const scene = sceneOf(
      new TestDocument(testObject('a', 'shape', { width: 200, height: 40, rotation: 90 })),
    );

    // Its middle stays at 100, 20, and it reaches from -80 to 120 now.
    expect(scene.get('a')?.rect).toEqual({
      x: expect.closeTo(80, 9) as number,
      y: expect.closeTo(-80, 9) as number,
      width: expect.closeTo(40, 9) as number,
      height: expect.closeTo(200, 9) as number,
    });
    expect(scene.objectAt({ x: 100, y: 110 }, 0)?.object.id).toBe('a');
    expect(scene.objectAt({ x: 10, y: 20 }, 0)).toBeNull();
  });

  it('with growing free text should grow the object', () => {
    const document = new TestDocument(
      testObject('a', 'text', { width: 100, fontSize: 20 }, 'eins'),
    );
    const scene = sceneOf(document);
    const before = scene.get('a')?.rect.height;

    document.put(testObject('a', 'text', { width: 100, fontSize: 20 }, 'eins zwei drei vier'));
    scene.refresh(['a']);

    expect([before, scene.get('a')?.rect.height]).toEqual([26, 52]);
  });

  it('ZFL-15 AK3: with an object that cannot be drawn should replace only this one', () => {
    const onError = vi.fn();
    const broken = testObject('broken', 'shape', { variant: 'unknown' as 'diamond' });
    const scene = sceneOf(new TestDocument(broken, testObject('fine', 'note')), onError);

    const [placeholder, fine] = ['broken', 'fine'].map((id) => {
      const entry = scene.get(id);
      return entry === undefined ? null : scene.groupOf(entry);
    });

    expect(placeholder?.items).toMatchObject([{ type: 'path', stroke: { style: 'dashed' } }]);
    expect(fine?.items[0]).toMatchObject({ type: 'paper' });
    expect(onError).toHaveBeenCalledOnce();
  });

  /** Lays out every text but those with this word in it. */
  function sceneWithout(word: string, onError: () => void, ...objects: BoardObject[]): Scene {
    const scene = new Scene(onError);
    const width = (...run: Parameters<TextMeasure['width']>): number => {
      if (run[0].includes(word)) throw new Error('This text cannot be measured');
      return testMeasure.width(...run);
    };
    scene.setTextTools({ measure: { ...testMeasure, width }, splitWord: wholeWords });
    scene.load(new TestDocument(...objects));
    return scene;
  }

  it('ZFL-15 AK3: with a text that cannot be laid out should go on with the others and not try again', () => {
    const onError = vi.fn();
    const scene = sceneWithout(
      'broken',
      onError,
      testObject('broken', 'note', {}, 'broken'),
      testObject('fine', 'note', {}, 'Hallo'),
    );

    const attempts = [1, 2].map(() => scene.layers.map((entry) => scene.layOut(entry)));

    const [broken, fine] = scene.layers.map((entry) => scene.groupOf(entry));
    expect(attempts).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(onError).toHaveBeenCalledOnce();
    expect(broken?.items.length).toBeGreaterThan(0);
    expect(fine?.items.map(({ type }) => type)).toEqual(['paper', 'text']);
  });

  it('ZFL-15 AK3: with an object that cannot be placed should show all others and report it', () => {
    const onError = vi.fn();

    const scene = sceneWithout(
      'broken',
      onError,
      testObject('broken', 'text', {}, 'broken'),
      testObject('fine', 'note', {}, 'Hallo'),
    );

    expect(idsOf(scene)).toEqual(['fine']);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('ZFL-15 AK3: with a mind map that cannot be arranged should show all others and report it', () => {
    const onError = vi.fn();
    const topic = testObject('topic', 'mindmap_node', { branch: 'topic' });

    const scene = sceneOf(new TestDocument(topic, testObject('fine', 'note')), onError);

    expect(idsOf(scene)).toContain('fine');
    expect(onError).toHaveBeenCalledOnce();
  });

  it('with a text nobody looked at yet should draw the object without it', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'note', {}, 'Hallo')));
    const entry = scene.get('a');
    if (entry === undefined) throw new Error('The note is missing.');
    const before = scene.groupOf(entry).items.map(({ type }) => type);

    scene.layOut(entry);

    const after = scene.groupOf(entry).items.map(({ type }) => type);
    expect({ before, after }).toEqual({ before: ['paper'], after: ['paper', 'text'] });
  });

  it('with a moved object should keep its laid out text', () => {
    const width = vi.fn<TextMeasure['width']>((...run) => testMeasure.width(...run));
    const measure = { ...testMeasure, width };
    const document = new TestDocument(testObject('a', 'note', {}, 'Hallo'));
    const scene = new Scene(() => undefined);
    scene.setTextTools({ measure, splitWord: wholeWords });
    scene.load(document);
    const entry = scene.get('a');
    if (entry !== undefined) scene.layOut(entry);
    width.mockClear();

    document.put(testObject('a', 'note', { x: 500 }, 'Hallo'));
    scene.refresh(['a']);
    const moved = scene.get('a');
    if (moved !== undefined) scene.layOut(moved);

    expect(width).not.toHaveBeenCalled();
    expect(moved?.rect.x).toBe(500);
  });

  it('with a writing field open should not draw its text', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'note', {}, 'Hallo')));

    scene.setWriting({ object: 'a', field: 'text', content: richText('Hallo du') });

    const entry = scene.get('a');
    if (entry === undefined) throw new Error('The note is missing.');
    scene.layOut(entry);
    expect(scene.groupOf(entry).items.map(({ type }) => type)).toEqual(['paper']);
  });

  it('OBJ-01 AK3: with a list being written should keep its markers on the canvas', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'note', {}, 'Hallo')));
    const content: RichText = {
      type: 'doc',
      content: ['Holz', 'Leim'].map((text) => ({
        type: 'paragraph',
        attrs: { list: 'number', level: 0 },
        content: [{ type: 'text', text }],
      })),
    };

    scene.setWriting({ object: 'a', field: 'text', content });

    const entry = scene.get('a');
    const items = entry === undefined ? [] : scene.groupOf(entry).items;
    const texts = items.flatMap((item) => (item.type === 'text' ? item.text : []));
    expect(texts.map(({ isWritten }) => isWritten)).toEqual([true]);
    expect(texts[0]?.layout.lines.map(({ marker }) => marker?.text)).toEqual(['1.', '2.']);
  });

  it('OBJ-01 AK3: with italic letters in a text should ask for their font', () => {
    const onItalic = vi.fn();
    const scene = new Scene(() => undefined);
    scene.setTextTools({ measure: testMeasure, splitWord: wholeWords, onItalic });
    scene.load(new TestDocument(testObject('a', 'note', {}, 'Hallo')));
    const write = (marks: Mark[]): void => {
      const content = [{ type: 'text' as const, text: 'Hallo', marks }];
      scene.placeText(testObject('a', 'note', {}), 'text', {
        type: 'doc',
        content: [{ type: 'paragraph', content }],
      });
    };

    write([{ type: 'bold' }]);
    const afterBold = onItalic.mock.calls.length;
    write([{ type: 'italic' }]);

    expect([afterBold, onItalic.mock.calls.length]).toEqual([0, 1]);
  });

  it('OBJ-02 AK1: with writing in free text should grow with the content', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'text', { width: 40, fontSize: 20 })));

    scene.setWriting({ object: 'a', field: 'text', content: richText('zwanzig Zeichen lang') });

    expect(scene.get('a')?.rect.width).toBe(200);
  });

  it('with an override should show it, and the document again afterwards', () => {
    const scene = sceneOf(new TestDocument(testObject('a', 'note', { x: 10 })));

    scene.override('a', testObject('a', 'note', { x: 99 }));
    const during = scene.get('a')?.rect.x;
    scene.override('a', null);

    expect([during, scene.get('a')?.rect.x]).toEqual([99, 10]);
  });
});
