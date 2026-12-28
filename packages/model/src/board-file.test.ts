import { expect, it } from 'vitest';
import {
  fitsBoardFile,
  readBoardFile,
  writeBoardFile,
  type BoardFile,
  type ReadBoardFile,
} from './board-file.ts';
import { kinds } from './kinds/index.ts';
import { limits } from './limits.ts';
import { boardObjectSchema, type BoardObject } from './objects.ts';
import {
  alice,
  boardState,
  idSource,
  noteObject,
  objectOf,
  richText,
  testId,
} from './test-support/factories.ts';
import savedFile from './test-support/board-file-v1.json' with { type: 'json' };
import { applyTransaction } from './apply.ts';
import { cloneOperations } from './text/clone.ts';
import { newTextField } from './text/document.ts';
import { yjsTextMerger } from './text/merger.ts';

const [note, other] = [testId(1), testId(2)];

function written(object: BoardObject, text: string): BoardObject {
  return { ...object, texts: { text: newTextField(object.id, richText(text)) } };
}

function fileWith(objects: readonly BoardObject[]): BoardFile {
  return writeBoardFile({ name: 'Plans', language: 'de', objects, images: {} });
}

function read(content: unknown): Extract<ReadBoardFile, { ok: true }> {
  const result = readBoardFile(content);
  if (!result.ok) throw new Error(`The file was refused: ${result.reason}`);
  return result;
}

/** As if the file had been saved and opened again. */
const reopened = (file: object): unknown => JSON.parse(JSON.stringify(file));

it('SVE-07 AK2: with a board written and read should have the same contents', () => {
  const objects = [
    written(noteObject(note, { x: 40, color: 'mint' }), 'One\nTwo'),
    written(noteObject(other, { groups: [testId(5)] }), 'Three'),
  ];

  const { name, language, objects: found } = read(reopened(fileWith(objects)));

  expect({ name, language }).toEqual({ name: 'Plans', language: 'de' });
  expect(found.map(({ id, kind, props }) => ({ id, kind, props }))).toEqual(
    objects.map(({ id, kind, props }) => ({ id, kind, props: { ...props, author: null } })),
  );
  expect(found.map(({ texts }) => texts['text']?.content)).toEqual(
    objects.map(({ texts }) => texts['text']?.content),
  );
});

/** One of each kind that goes into a file, with another text in every field. */
function everyKind(): BoardObject[] {
  const place = { x: 0, y: 0, order: 'V00000' };
  return Object.entries(kinds)
    .filter(([kind]) => !['hidden_sheet', 'image', 'person_figure'].includes(kind))
    .map(([kind, definition], index) => {
      const id = testId(100 + index);
      const texts = Object.fromEntries(
        definition.textFields.map((field) => [
          field,
          newTextField(id, richText(`${kind} ${field}`)),
        ]),
      );
      const props = { ...definition.defaults(), ...place };
      return boardObjectSchema.parse({ id, kind, props, texts, createdSeq: 1, changedSeqs: {} });
    });
}

it('SVE-07 AK2: with every kind of object should keep its properties and texts', () => {
  const objects = everyKind();
  const contentsOf = ({ id, kind, props, texts }: BoardObject) => ({
    id,
    kind,
    props,
    texts: Object.entries(texts).map(([field, { content }]) => [field, content]),
  });

  const result = read(reopened(fileWith(objects)));

  expect(result).toMatchObject({ unknown: [], damaged: [] });
  expect(result.objects.map(contentsOf)).toEqual(objects.map(contentsOf));
});

it('SVE-07 AK3: with objects of every kind taken over should give each a new id', () => {
  const { objects } = read(reopened(fileWith(everyKind())));

  const { operations } = cloneOperations(objects, {
    newId: idSource(),
    by: { x: 0, y: 0 },
    order: { below: null, above: null },
    origin: 'import',
  });

  const created = operations.flatMap((operation) => (operation.op === 'create' ? operation : []));
  const former = new Set(objects.map(({ id }) => id));
  expect(created.map(({ kind }) => kind).toSorted()).toEqual(
    objects.map(({ kind }) => kind).toSorted(),
  );
  expect(new Set(created.map(({ object }) => object)).size).toBe(objects.length);
  expect(created.filter(({ object }) => former.has(object))).toEqual([]);
});

it('NOT-09 AK4, SVE-07 AK2: with a note from a pad should not tell which one', () => {
  const file = JSON.stringify(fileWith([noteObject(note, { pad: other })]));

  expect(file).not.toContain(other);
});

it('SVE-07 AK2: with the figure of a person should leave it out, because it says who was there', () => {
  const figure = objectOf('person_figure', other, { person: alice });

  const file = fileWith([noteObject(note), figure]);

  expect(file.objects.map(({ kind }) => kind)).toEqual(['note']);
});

it('SVE-07 AK2: with people on the board should name none of them', () => {
  const card = boardObjectSchema.parse({
    id: other,
    kind: 'card',
    props: { ...kinds.card.defaults(), x: 0, y: 0, order: 'V00001', assignee: alice },
    texts: {},
    createdSeq: 1,
    changedSeqs: {},
  });
  const retained = { ...noteObject(note), retained: { author: alice } };
  const shape = objectOf('shape', testId(3), { assignee: alice });

  const file = JSON.stringify(fileWith([retained, card, shape]));

  expect(file).not.toContain(alice);
});

it('SVE-07 AK2: with a file saved by version 1 should still read it', () => {
  const { name, objects, images, unknown, damaged } = read(savedFile);

  expect(name).toBe('Garden party');
  expect(objects.map(({ kind }) => kind)).toEqual(['frame', 'note', 'image']);
  expect(objects[1]).toMatchObject({ props: { parent: objects[0]?.id, color: 'straw' } });
  expect(images.size).toBe(1);
  expect([unknown, damaged]).toEqual([[], []]);
});

it('SVE-07 AK3: with kinds nobody knows should count them and read the rest', () => {
  const file = fileWith([noteObject(note)]);
  const robot = { id: other, kind: 'robot', props: {}, texts: {} };

  const { objects, unknown } = read({
    ...file,
    objects: [...file.objects, robot, { ...robot, id: testId(3) }],
  });

  expect(objects.map(({ id }) => id)).toEqual([note]);
  expect(unknown).toEqual([{ kind: 'robot', count: 2 }]);
});

it.each([
  ['a property out of range', { props: { scale: 99 } }],
  ['an unknown property', { props: { power: 1 } }],
  ['a width for a note', { props: { width: 300 } }],
  ['an unknown text field', { texts: { title: richText('a') } }],
  ['a text that is too long', { texts: { text: richText('a'.repeat(limits.textCharacters + 1)) } }],
  ['a character nobody can store', { texts: { text: richText('a\0b') } }],
  [
    'a link that runs a script',
    {
      texts: {
        text: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'a',
                  marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                },
              ],
            },
          ],
        },
      },
    },
  ],
  ['an id that is none', { id: 'note' }],
])('SVE-07 AK3, NOT-02 AK3: with %s should leave the object out and say so', (_case, change) => {
  const file = fileWith([noteObject(note)]);
  const [object] = file.objects;
  const replaced: { [name: string]: unknown; props?: object } = change;
  const { props = {}, ...rest } = replaced;

  const { objects, damaged } = read({
    ...file,
    objects: [{ ...object, ...rest, props: { ...object?.props, ...props } }],
  });

  expect(objects).toEqual([]);
  expect(damaged).toEqual([{ kind: 'note', count: 1 }]);
});

it('SVE-07 AK3: with an author in the file should not believe it', () => {
  const file = fileWith([noteObject(note)]);
  const [object] = file.objects;

  const { objects } = read({
    ...file,
    objects: [{ ...object, props: { ...object?.props, author: alice } }],
  });

  expect(objects[0]?.props).toMatchObject({ author: null });
});

it('SVE-07 AK3: with an image without its data should leave it out', () => {
  const { objects, damaged } = read({ ...savedFile, images: {} });

  expect(objects.map(({ kind }) => kind)).toEqual(['frame', 'note']);
  expect(damaged).toEqual([{ kind: 'image', count: 1 }]);
});

it.each([
  ['something else', { objects: [] }, 'no_board'],
  ['text', 'zukumi-board', 'no_board'],
  ['a newer version', { ...savedFile, version: 2 }, 'newer_version'],
  [
    'more objects than a board can have',
    { ...savedFile, objects: Array.from({ length: limits.objectsPerBoard + 1 }, () => null) },
    'too_many_objects',
  ],
])('SVE-07 AK3: with %s should refuse the file', (_case, content, reason) => {
  expect(readBoardFile(content)).toEqual({ ok: false, reason });
});

it.each([
  ['as many objects as a board can have', 0, true],
  ['one object more', 1, false],
])('SVE-07 AK2: with %s should know whether the file can be read again', (_case, more, fits) => {
  const notes = Array.from({ length: limits.objectsPerBoard + more }, () => noteObject(note));

  expect(fitsBoardFile(notes)).toBe(fits);
  expect(readBoardFile(fileWith(notes)).ok).toBe(fits);
});

it('SVE-07 AK3: with objects taken over should give them new ids and nobody as author', () => {
  const { objects } = read(savedFile);
  const { operations } = cloneOperations(
    objects.filter(({ kind }) => kind !== 'image'),
    {
      newId: idSource(),
      by: { x: 0, y: 0 },
      order: { below: null, above: null },
      origin: 'import',
    },
  );

  const applied = applyTransaction(
    boardState(),
    { id: testId(0x101), operations },
    {
      right: 'edit',
      actor: alice,
      text: yjsTextMerger,
      deleted: new Map(),
      removedTexts: new Map(),
      media: new Set(),
      accounts: new Set(),
      chain: new Map(),
      rules: [],
      objectLimit: limits.objectsPerBoard,
    },
  );

  if (!('state' in applied)) throw new Error('The import was refused');
  const taken = [...applied.state.objects.values()];
  expect(taken.map(({ id }) => id)).not.toContain(objects[1]?.id);
  expect(taken.find(({ kind }) => kind === 'note')?.props).toMatchObject({
    author: null,
    imported: true,
  });
});

it('SVE-07 AK2: with a card turned into a note should read the note again', () => {
  const card = objectOf('card', note);
  const { texts } = card;
  const converted = { ...noteObject(note), texts: { ...noteObject(note).texts, ...texts } };

  const { objects, damaged } = read(reopened(fileWith([converted])));

  expect(objects.map(({ kind }) => kind)).toEqual(['note']);
  expect(damaged).toEqual([]);
});
