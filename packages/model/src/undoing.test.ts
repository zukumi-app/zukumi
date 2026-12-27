import { expect, it } from 'vitest';
import { type Id } from './base.ts';
import { withContent } from './layers.ts';
import { type BoardObject } from './objects.ts';
import { type CreateOperation, type Operation } from './operations.ts';
import { deleteOperations } from './references.ts';
import { emptyTextField } from './rich-text.ts';
import {
  alice,
  bob,
  createNote,
  idSource,
  objectOf,
  person,
  richText,
  testId,
} from './test-support/factories.ts';
import { Tab } from './test-support/tab.ts';
import { createSimulation } from './testing.ts';
import { textUpdateFrom } from './text/index.ts';

const [note, other, line, table, row] = [1, 2, 3, 4, 5].map(testId) as [Id, Id, Id, Id, Id];

/** Two people with the same board open. Every step reaches both at once. */
function together(...operations: Operation[]): {
  mine: Tab;
  theirs: Tab;
  after: (act: () => void) => void;
  seen: (id: Id) => BoardObject | undefined;
} {
  const options = { newId: idSource(), now: () => 0 };
  const board = createSimulation(options);
  const open = (account: Id): Tab => {
    const tab = new Tab({ board, person: person({ account }), ...options });
    tab.connect(0);
    return tab;
  };
  const [mine, theirs] = [open(alice), open(bob)];
  const deliver = (tab: Tab): boolean =>
    (tab.connection?.deliverToServer() ?? false) || tab.receive();
  const after = (act: () => void): void => {
    act();
    while ([mine, theirs].some(deliver));
  };
  after(() => {
    mine.submit(operations);
  });
  return { mine, theirs, after, seen: (id) => board.state.objects.get(id) };
}

function create(kind: 'connector' | 'table' | 'shape', id: Id, props = {}): Operation {
  return {
    op: 'create',
    object: id,
    kind,
    props: objectOf(kind, id, props).props,
  } as CreateOperation;
}

it('ZFL-13 AK1, OBJ-09 AK1: with a conversion taken back should be the same note at the same place', () => {
  const { mine, after, seen } = together(
    createNote(note, { x: 3.217, scale: 0.77, format: 'wide' }),
  );
  const before = seen(note)?.props;
  after(() => {
    mine.perform([{ op: 'convert', object: note, kind: 'shape' }]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(note)).toMatchObject({ kind: 'note', props: before });
});

it('OBJ-04 AK2: with an object converted should leave its connector attached to it', () => {
  const line = testId(9);
  const start = { object: note, anchor: null, x: 0, y: 0 };
  const { mine, after, seen } = together(createNote(note), create('connector', line, { start }));

  after(() => {
    mine.perform([{ op: 'convert', object: note, kind: 'shape' }]);
  });

  expect(seen(note)?.kind).toBe('shape');
  expect(seen(line)?.props).toMatchObject({ start: { object: note } });
});

it('ZFL-13 AK1: with a conversion repeated should be a shape again', () => {
  const { mine, after, seen } = together(createNote(note));
  after(() => {
    mine.perform([{ op: 'convert', object: note, kind: 'shape' }]);
    mine.undo();
  });

  after(() => {
    mine.redo();
  });

  expect(seen(note)?.kind).toBe('shape');
});

it('ZFL-13 AK2: with a fill someone else has chosen since should keep the colour when taken back', () => {
  const { mine, theirs, after, seen } = together(createNote(note, { color: 'straw' }));
  after(() => {
    mine.perform([{ op: 'convert', object: note, kind: 'shape' }]);
  });
  after(() => {
    theirs.perform([{ op: 'set', object: note, props: { fill: 'sky' } }]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(note)).toMatchObject({ kind: 'note', props: { color: 'sky' } });
});

it('ZFL-13 AK2: with an object someone else has converted since should leave its kind alone', () => {
  const { mine, theirs, after, seen } = together(create('shape', note));
  after(() => {
    mine.perform([{ op: 'convert', object: note, kind: 'note' }]);
  });
  after(() => {
    theirs.perform([{ op: 'convert', object: note, kind: 'card' }]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(note)?.kind).toBe('card');
});

it('ZFL-13 AK1, OBJ-04 AK7: with a deleted note brought back should connect it again', () => {
  const start = { object: note, anchor: null, x: 0, y: 0 };
  const { mine, after, seen } = together(createNote(note), create('connector', line, { start }));
  after(() => {
    mine.perform(deleteOperations(withContent([note], mine.client), mine.client));
  });

  after(() => {
    mine.undo();
  });

  expect(seen(line)?.props).toMatchObject({ start });
});

it('ZFL-13 AK1: with a connector put to another object should put it back', () => {
  const [start, end] = [note, other].map((object) => ({ object, anchor: null, x: 0, y: 0 }));
  const { mine, after, seen } = together(
    createNote(note),
    createNote(other),
    create('connector', line, { start }),
  );
  after(() => {
    mine.perform([{ op: 'set', object: line, props: { start: end } }]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(line)?.props).toMatchObject({ start });
});

it('ZFL-13 AK1, OBJ-08 AK1: with a new row taken back should remove it', () => {
  const { mine, after, seen } = together(create('table', table));
  const name = `rows/${row}`;
  after(() => {
    mine.perform([{ op: 'set', object: table, props: { [name]: { rank: 'V00000', height: 48 } } }]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toMatchObject({ [name]: null });
});

it('OBJ-08 AK1: with a removed row taken back should show its text to everybody again', () => {
  const props = {
    [`rows/${row}`]: { rank: 'V00000', height: 48 },
    [`columns/${other}`]: { rank: 'V00000', width: 90 },
  };
  const { mine, theirs, after, seen } = together(create('table', table, props));
  const cell = `cell/${row}/${other}`;
  const content = richText('Kasse');
  const update = textUpdateFrom(content, emptyTextField(table));
  const writing = { op: 'text', object: table, field: cell, generation: table, update } as const;
  after(() => {
    mine.submit([writing], [{ object: table, field: cell, content }]);
  });
  after(() => {
    mine.perform([{ op: 'set', object: table, props: { [`rows/${row}`]: null } }]);
  });

  after(() => {
    mine.undo();
  });

  expect(theirs.client.get(table)?.texts[cell]?.content).toEqual(content);
  expect(seen(table)?.texts[cell]?.content).toEqual(content);
});

it('OBJ-04 AK18: with a new text on a connector taken back should repeat it with its words', () => {
  const { mine, theirs, after, seen } = together(create('connector', line));
  const field = `caption/${other}`;
  const update = textUpdateFrom(richText('Yes'), emptyTextField(line));
  const place = { [`captions/${other}`]: { at: 0.5, offset: 0 } };
  after(() => {
    mine.perform([
      { op: 'set', object: line, props: place },
      { op: 'text', object: line, field, generation: line, update },
    ]);
  });
  after(() => {
    mine.undo();
  });
  const textsWithout = Object.keys(seen(line)?.texts ?? {});

  after(() => {
    mine.redo();
  });

  expect(textsWithout).toEqual(['text']);
  expect(theirs.client.get(line)?.texts[field]?.content).toEqual(richText('Yes'));
  expect(seen(line)?.props).toMatchObject(place);
});
