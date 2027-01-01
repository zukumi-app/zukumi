import { describe, expect, it } from 'vitest';
import type { Id } from './base.ts';
import { contentRows, type ContentRow } from './content-rows.ts';
import { cellField, columnsOf, rowsOf, tableOf } from './kinds/table.ts';
import { kinds } from './kinds/index.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import { emptyTextField } from './rich-text.ts';
import { alice, bob, idSource, objectOf, richText, testId } from './test-support/factories.ts';

const [a, b, c] = [testId(1), testId(2), testId(3)];

function written(object: BoardObject, texts: Readonly<Record<string, string>>): BoardObject {
  const fields: BoardObject['texts'] = Object.fromEntries(
    Object.entries(texts).map(([field, text]) => [
      field,
      { ...emptyTextField(object.id), content: richText(...text.split('\n')) },
    ]),
  );
  return { ...object, texts: { ...object.texts, ...fields } };
}

function rowsIn(
  objects: readonly BoardObject[],
  votes: ReadonlyMap<Id, number> = new Map(),
): ContentRow[] {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return contentRows(objects, { get: (id) => byId.get(id), votes });
}

describe('columns', () => {
  it('SVE-07 AK1: with a note should name its text, frame, colour, labels and votes', () => {
    const label = `labels/${testId(9)}` as const;
    const rows = rowsIn(
      [
        written(objectOf('frame', a), { text: 'Halle' }),
        written(withProps(objectOf('note', b, { parent: a, color: 'mint' }), { [label]: 'Dach' }), {
          text: 'Holz\nLeim',
        }),
      ],
      new Map([[b, 3]]),
    );

    expect(rows).toEqual([
      {
        object: b,
        kind: 'note',
        text: 'Holz\nLeim',
        description: '',
        frame: 'Halle',
        color: 'mint',
        labels: ['Dach'],
        votes: 3,
        assignees: [],
        due: null,
        done: null,
      },
    ]);
  });

  it('SVE-07 AK1: with a card should name who takes care of it, and until when', () => {
    const card = objectOf('card', a, {
      ...{ assignee: alice, [`assignees/${bob}`]: { rank: 'V00000' } },
      due: '2027-01-31',
      done: true,
    });

    const [row] = rowsIn([written(card, { text: 'Dach decken', description: 'Vor dem Winter' })]);

    expect(row).toMatchObject({
      text: 'Dach decken',
      description: 'Vor dem Winter',
      assignees: [alice, bob],
      due: '2027-01-31',
      done: true,
    });
  });
});

describe('columns', () => {
  it.each(['note', 'shape'] as const)(
    'SVE-07 AK1, OBJ-14 AK12: with a %s should name who takes care of it',
    (kind) => {
      const [row] = rowsIn([written(objectOf(kind, a, { assignee: alice }), { text: 'Dach' })]);

      expect(row).toMatchObject({ kind, text: 'Dach', assignees: [alice], due: null, done: null });
    },
  );

  it('SVE-07 AK1: with a card on a kanban board in a frame should name this frame', () => {
    const rows = rowsIn([
      written(objectOf('frame', a), { text: 'Halle' }),
      objectOf('kanban', b, { parent: a }),
      written(objectOf('card', c, { parent: b }), { text: 'Dach' }),
    ]);

    expect(rows.map(({ text, frame }) => [text, frame])).toEqual([['Dach', 'Halle']]);
  });

  it('SVE-07 AK1: with a table should give every written cell a row, line by line', () => {
    const table = objectOf('table', a, tableOf(2, 2, idSource()));
    if (table.kind !== 'table') throw new Error('This is a table.');
    const [first, second] = rowsOf(table.props);
    const [left, right] = columnsOf(table.props);
    if (first === undefined || second === undefined || left === undefined || right === undefined) {
      throw new Error('It has four cells.');
    }

    const rows = rowsIn([
      written(table, {
        [cellField(second.id, left.id)]: 'drei',
        [cellField(first.id, right.id)]: 'zwei',
        [cellField(first.id, left.id)]: 'eins',
      }),
    ]);

    expect(rows.map(({ text }) => text)).toEqual(['eins', 'zwei', 'drei']);
  });
});

it('SVE-07 AK1: with objects without any words should leave them out', () => {
  expect(rowsIn([objectOf('note', a), objectOf('shape', b), objectOf('sticker', c)])).toEqual([]);
});

it('SVE-07 AK1: with a described image should repeat its description', () => {
  const [row] = rowsIn([objectOf('image', a, { media: b, alternative: 'Plan der Halle' })]);

  expect(row?.text).toBe('Plan der Halle');
});

it('NOT-07 AK4: with a note somebody has written should say nothing about the writer', () => {
  const note = written(objectOf('note', a), { text: 'Holz' });

  expect(JSON.stringify(rowsIn([note]))).not.toContain(alice);
});

it('WRK-04 AK2: with the sheet of a hidden note should have nothing to tell', () => {
  // Only the server creates it, so it is made from a note here.
  const { props, ...note } = objectOf('note', a);
  const place = { x: props.x, y: props.y, order: props.order };
  const sheet: BoardObject = {
    ...note,
    kind: 'hidden_sheet',
    props: { ...kinds.hidden_sheet.defaults(), ...place },
    texts: {},
  };

  expect(rowsIn([sheet])).toEqual([]);
});

it('OBJ-04 AK22: with several texts on a connector should give each a row, along the way', () => {
  const entry = `captions/${b}` as const;
  const object = objectOf('connector', a, { [entry]: { at: 0.1, offset: 0 } });

  const rows = rowsIn([written(object, { text: 'Middle', [`caption/${b}`]: 'Start' })]);

  expect(rows.map(({ text }) => text)).toEqual(['Start', 'Middle']);
});
