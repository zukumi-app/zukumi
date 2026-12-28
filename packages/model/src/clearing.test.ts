import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import { clearContents, tiedToFixed, type Clearing } from './clearing.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import { acceptedBy } from './test-support/applying.ts';
import { alice, noteObject, objectOf, richText, testId } from './test-support/factories.ts';
import { contentUpdate, newTextField } from './text/index.ts';
import { plainText } from './rich-text.ts';

const note = testId(1);
const card = testId(2);
const table = testId(3);
const label = testId(4);
const row = testId(5);
const column = testId(6);
const secondRow = testId(7);

function written(object: BoardObject, field = 'text'): BoardObject {
  const text = newTextField(object.id, richText('Kasse'));
  return { ...object, texts: { ...object.texts, [field]: text } };
}

function clear(objects: readonly BoardObject[], reacted: readonly Id[] = []): Clearing {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const tied = tiedToFixed({ size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() });
  const hasReactions = (id: Id): boolean => reacted.includes(id);
  return clearContents(objects, { tied, hasReactions, contentUpdate });
}

const textIn = (object: BoardObject | undefined, field: string): string =>
  plainText(object?.texts[field]?.content ?? richText('missing'));

/** The object as the server has it afterwards. */
function after(object: BoardObject): BoardObject | undefined {
  const { operations } = clear([object]);
  return acceptedBy([object], operations, { accounts: new Set([alice]) }).state.objects.get(
    object.id,
  );
}

it('WRK-14 AK1: with a note should take its text and labels and leave how it looks', () => {
  const look = { x: 40, y: 50, color: 'mint', scale: 1.4 } as const;
  const object = written(noteObject(note, { ...look, [`labels/${label}`]: 'Idea' }));

  const cleared = after(object);

  expect(Object.values(cleared?.texts ?? {}).map(({ content }) => plainText(content))).toEqual([
    '',
  ]);
  expect(cleared?.props).toMatchObject({ ...look, [`labels/${label}`]: null });
});

it('WRK-14 AK1: with a note somebody takes care of should take who that is together with its labels', () => {
  const look = { x: 40, y: 50, color: 'mint', scale: 1.4 } as const;
  const props = { ...look, assignee: alice, [`labels/${label}`]: 'Idea' };
  const object = written(noteObject(note, props));

  const cleared = after(object);

  expect(object.props).toMatchObject({ assignee: alice });
  expect(cleared?.props).toMatchObject({ ...look, assignee: null, [`labels/${label}`]: null });
  expect(textIn(cleared, 'text')).toBe('');
});

it('WRK-14 AK1, OBJ-14 AK12: with a shape should take who is responsible and leave how it looks', () => {
  const look = { variant: 'diamond', fill: 'mint', width: 300 } as const;
  const object = objectOf('shape', card, { ...look, assignee: alice });

  expect(after(object)?.props).toMatchObject({ ...look, assignee: null });
});

it('WRK-14 AK1: with a card should take who is responsible and leave the day', () => {
  const object = objectOf('card', card, { assignee: alice, due: '2027-01-08' });

  expect(after(object)?.props).toMatchObject({ assignee: null, due: '2027-01-08' });
});

it.each([
  ['a header', true, ['Kasse', '']],
  ['no header', false, ['', '']],
])(
  'WRK-14 AK1: with a table with %s should empty its cells and leave only the names of its columns',
  (_case, header, expected) => {
    const entries = {
      [`rows/${row}`]: { rank: 'V00000', height: 48 },
      [`rows/${secondRow}`]: { rank: 'V00001', height: 48 },
      [`columns/${column}`]: { rank: 'V00000', width: 160 },
    };
    const cells = [row, secondRow].map((id) => `cell/${id}/${column}`);
    const empty = withProps(objectOf('table', table, { header }), entries);
    const object = cells.reduce((filled, cell) => written(filled, cell), empty);

    const cleared = after(object);

    expect(cleared?.props).toMatchObject(entries);
    expect(cells.map((cell) => textIn(cleared, cell))).toEqual(expected);
  },
);

it('WRK-14 AK1: with titles of a frame, lanes and a kanban board should leave all of them', () => {
  const entry = { rank: 'V00000' };
  const titled = (object: BoardObject): BoardObject => written(written(object), `title/${column}`);
  const objects = [
    written(objectOf('frame', note)),
    titled(withProps(objectOf('lanes', card), { [`lanes/${column}`]: { ...entry, size: 200 } })),
    titled(
      withProps(objectOf('kanban', table), { [`columns/${column}`]: { ...entry, width: 264 } }),
    ),
  ];

  const { cleared, kept, operations } = clear(objects);

  expect([...cleared, ...kept, ...operations]).toEqual([]);
});

it('WRK-14 AK1: with a free text should take all of it away instead of leaving something nobody sees', () => {
  const { cleared, emptied, operations } = clear([written(objectOf('text', note))]);

  expect([cleared, emptied, operations]).toEqual([[note], [note], []]);
});

it.each([
  ['a locked connector', { locked: true }, { cleared: [], kept: [note], emptied: [] }],
  ['a protected connector', { protected: true }, { cleared: [], kept: [note], emptied: [] }],
  ['any other connector', {}, { cleared: [note], kept: [], emptied: [note] }],
])(
  'WRK-14 AK3: with a free text at the end of %s should decide by it',
  (_case, props, expected) => {
    const end = { object: note, anchor: null, x: 0, y: 0 };
    const connector = objectOf('connector', card, { end, ...props });

    const { cleared, kept, emptied } = clear([written(objectOf('text', note)), connector]);

    expect({ cleared, kept, emptied }).toEqual(expected);
  },
);

it('WRK-14 AK3: with a note at the end of a locked connector should still empty it', () => {
  const start = { object: note, anchor: null, x: 0, y: 0 };
  const connector = objectOf('connector', card, { start, locked: true });

  expect(clear([written(noteObject(note)), connector]).cleared).toEqual([note]);
});

it('WRK-14 AK2: with only some objects containing something should count those', () => {
  const objects = [written(noteObject(note)), objectOf('card', card), noteObject(table)];

  const { cleared, reactions, contents } = clear(objects, [table]);

  expect(cleared).toEqual([note, table]);
  expect(reactions).toEqual([table]);
  expect(contents).toMatchObject([{ object: note, field: 'text', before: richText('Kasse') }]);
});

it.each([{ locked: true }, { protected: true }])(
  'WRK-14 AK3: with an object that is %o should leave it and count it',
  (props) => {
    const object = withProps(written(noteObject(note)), props);

    const { kept, cleared, operations, reactions } = clear([object], [note]);

    expect(kept).toEqual([note]);
    expect([...cleared, ...operations, ...reactions]).toEqual([]);
  },
);

it('WRK-14 AK3: with a locked object that has no contents should not count it', () => {
  const { kept } = clear([withProps(noteObject(note), { locked: true })]);

  expect(kept).toEqual([]);
});

it('OBJ-04 AK22, WRK-14 AK1: with several texts on a connector should take all of them', () => {
  const entry = `captions/${label}` as const;
  const object = withProps(objectOf('connector', card), { [entry]: { at: 0.2, offset: 0 } });

  const cleared = after(written(written(object), `caption/${label}`));

  expect(textIn(cleared, 'text')).toBe('');
  expect(Object.keys(cleared?.texts ?? {})).toEqual(['text']);
  expect(cleared?.props).toMatchObject({ [entry]: null });
});
