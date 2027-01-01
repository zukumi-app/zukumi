import { emptyTextField } from '@zukumi/model';
import { expect, it } from 'vitest';
import { Scene } from '../scene/scene.ts';
import { looseObject, richText, TestDocument, testMeasure } from '../test-support.ts';
import { toSvg } from './svg.ts';

const caption = '00000000-0000-4000-8000-000000000001';
const free = (y: number) => ({ object: null, anchor: null, x: 0, y });

it('OBJ-04 AK21: with one text of a connector looking different should export only this one so', () => {
  const connector = looseObject(
    'c',
    'connector',
    {
      ...{ route: 'straight', start: free(400), end: free(0), fontSize: 16 },
      [`captions/${caption}`]: { at: 0.2, offset: 0, textDirection: 'along', fontSize: 40 },
    },
    'Mitte',
  );
  const further = { ...emptyTextField('c'), content: richText('Anfang') };
  const scene = new Scene((error) => {
    throw error;
  });
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  const texts = { ...connector.texts, [`caption/${caption}`]: further };
  scene.load(new TestDocument({ ...connector, texts }));
  const groups = scene.layers.map((entry) => {
    scene.layOut(entry);
    return scene.groupOf(entry);
  });

  const svg = toSvg(groups, {
    view: { x: -100, y: 0, width: 200, height: 400 },
    ...{ colors: 'css_variables', background: false, title: null, language: 'de' },
    pictureOf: () => '',
  });

  const written = [
    ...svg.matchAll(/(<g transform="rotate[^>]*>)?\s*<text[^>]* font-size="([^"]*)"/g),
  ].map(([, turned, size]) => [size, turned !== undefined]);
  expect(written).toEqual([
    ['40', true],
    ['16', false],
  ]);
});
