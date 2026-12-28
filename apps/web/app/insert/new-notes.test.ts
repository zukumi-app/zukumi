import { kinds, type BoardObject, type DocumentView, type Id, without } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { blockSize, newNotes, type NoteSurroundings } from './new-notes';
import { creationsOf, previewOf } from './new-texts';

const defaults = without(kinds.note.defaults(), 'author');
const template = { kind: 'note', props: { ...defaults, color: 'mint' } } as const;
const rows = [
  ['Bread', 'Milk'],
  ['', 'Salt\nPepper'],
];

function surroundings(...objects: BoardObject[]): NoteSurroundings {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const view: DocumentView = {
    size: byId.size,
    get: (id: Id) => byId.get(id),
    ids: () => byId.keys(),
  };
  return { template, view, above: 'V00000', newId: () => crypto.randomUUID() };
}

it('NOT-06 AK1: with rows of texts should lay a note for each side by side', () => {
  const notes = newNotes(rows, { x: 10, y: 20 }, surroundings());

  expect(notes.map(({ operation: { props } }) => props)).toMatchObject([
    { x: 10, y: 20, color: 'mint' },
    { x: 230, y: 20 },
    { x: 230, y: 240 },
  ]);
  expect(blockSize(rows, template)).toEqual({ width: 420, height: 420 });
});

it.each(['normal', 'wide'] as const)(
  'NOT-02 AK3: with a list inserted should give every note the format "%s" and no size of its own',
  (format) => {
    const chosen = { ...template, props: { ...template.props, format } };

    const notes = newNotes(rows, { x: 0, y: 0 }, { ...surroundings(), template: chosen });

    for (const { operation } of notes) {
      expect(operation.props).toMatchObject({ format });
      expect(kinds.note.createSchema.safeParse(operation.props).success).toBe(true);
      expect(operation.props).not.toHaveProperty('width');
    }
  },
);

it('NOT-06 AK1: with several notes should stack them in reading order', () => {
  const orders = newNotes(rows, { x: 0, y: 0 }, surroundings()).map(
    ({ operation }) => operation.props.order,
  );

  expect(orders).toEqual(orders.toSorted());
  expect(new Set(['V00000', ...orders]).size).toBe(4);
});

it('OBJ-05 AK1: with free space within a frame should belong to it', () => {
  const frame = boardObject('frame', { x: 0, y: 0 });

  const [first] = newNotes([['Bread']], { x: 100, y: 100 }, surroundings(frame));

  expect(first?.operation.props.parent).toBe(frame.id);
});

it('NOT-06 AK1: with a preview should show the texts without saving anything', () => {
  const notes = newNotes(rows, { x: 0, y: 0 }, surroundings());

  const preview = previewOf(notes);

  expect(preview.map(({ id }) => id)).toEqual(notes.map(({ operation }) => operation.object));
  expect(preview[2]?.texts['text']?.content.content).toHaveLength(2);
});

it('NOT-06 AK2: with the list confirmed should create all notes with their texts', () => {
  const notes = newNotes(rows, { x: 0, y: 0 }, surroundings());

  const { operations, texts } = creationsOf(notes, () => 'AAA=');

  expect(operations.map(({ op }) => op)).toEqual([
    'create',
    'text',
    'create',
    'text',
    'create',
    'text',
  ]);
  expect(texts.map(({ object }) => object)).toEqual(notes.map(({ operation }) => operation.object));
});
