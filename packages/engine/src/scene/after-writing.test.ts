import {
  cellField,
  emptyTextField,
  type BoardObject,
  type Mark,
  type ObjectKind,
  type RichText,
} from '@zukumi/model';
import { objectFromParts } from '@zukumi/model/testing';
import { expect, it } from 'vitest';
import { ids, table } from '../board/test-support/tables.ts';
import type { DrawGroup } from '../kinds/draw-item.ts';
import { richText, TestDocument, testMeasure, testObject } from '../test-support.ts';
import { Scene } from './scene.ts';

const words = 'on foot';
const free = (x: number) => ({ object: null, anchor: null, x, y: 0 });
const own: readonly Mark[] = [
  { type: 'color', attrs: { color: 'brick' } },
  { type: 'size', attrs: { share: 1.5 } },
];
const marked: RichText = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'on ' },
        { type: 'text', text: 'foot', marks: [...own] },
      ],
    },
  ],
};
const contents = [
  ['plain words', richText(words)],
  ['words of their own colour and size', marked],
] as const;

const withText = (object: BoardObject, field: string, content: RichText): BoardObject => {
  const text = object.texts[field] ?? emptyTextField(object.id);
  const texts = { ...object.texts, [field]: { ...text, content } };
  return objectFromParts(object.kind, object.id, object.props, texts);
};

const line = { route: 'straight', start: free(0), end: free(900) } as const;
const usual = (kind: ObjectKind) => [kind, testObject('a', kind), 'text'] as const;
const written = [
  ...(['note', 'shape', 'text', 'mindmap_node', 'frame'] as const).map(usual),
  ['connector', testObject('a', 'connector', line), 'text'] as const,
  ['card', testObject('a', 'card'), 'text'] as const,
  ['card with a description', testObject('a', 'card'), 'description'] as const,
  ['table', { ...table(), id: 'a' }, cellField(ids.r1, ids.c1)] as const,
];
const cases = written.flatMap(([name, object, field]) =>
  contents.map(([look, content]) => ({
    name: `${name} and ${look}`,
    object: withText(object, field, content),
    field,
    content,
  })),
);

function setUp(...objects: BoardObject[]) {
  const scene = new Scene(() => undefined);
  scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  scene.load(new TestDocument(...objects));
  const drawn = (id = 'a'): DrawGroup | null => {
    const entry = scene.get(id);
    if (entry === undefined) return null;
    scene.layOut(entry);
    return scene.groupOf(entry);
  };
  return { scene, drawn };
}

it.each(cases)(
  'OBJ-01: with $name written in and left unchanged should show it again',
  ({ object, field, content }) => {
    const { scene, drawn } = setUp(object);
    const before = drawn();
    scene.setWriting({ object: 'a', field, content });
    const meanwhile = drawn();

    scene.setWriting(null);

    expect(meanwhile).not.toEqual(before);
    expect(drawn()).toEqual(before);
  },
);

it('OBJ-04: with another field opened at once should show the text of the first one again', () => {
  const connector = withText(testObject('a', 'connector', line), 'text', marked);
  const { scene, drawn } = setUp(connector, testObject('b', 'note', { y: 900 }, words));
  const before = drawn();
  scene.setWriting({ object: 'a', field: 'text', content: marked });
  drawn();

  scene.setWriting({ object: 'b', field: 'text', content: richText(words) });

  expect(drawn()).toEqual(before);
});
