import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import { withContent } from './layers.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';
import { deleteOperations } from './references.ts';
import { emptyTextField } from './rich-text.ts';
import {
  alice,
  bob,
  createNote,
  idSource,
  person,
  richText,
  testId,
  createKindOf,
} from './test-support/factories.ts';
import { Tab } from './test-support/tab.ts';
import { createSimulation } from './testing.ts';
import { textUpdateFrom } from './text/index.ts';

const note = testId(1);
const other = testId(2);
const line = testId(3);
const table = testId(4);
const row = testId(5);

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
  return createKindOf(id, kind, props);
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

const frame = testId(6);

const words = (object: Id, field: string, content: string): Operation => ({
  op: 'text',
  object,
  field,
  generation: object,
  update: textUpdateFrom(richText(content), emptyTextField(object)),
});
const set = (object: Id, props: Record<string, unknown>): Operation => ({
  op: 'set',
  object,
  props,
});
const createFrame = (): Operation => createKindOf(frame, 'frame');
const endAt = (object: Id) => ({ object, anchor: { x: 1, y: 0.5 }, x: 5, y: 6 });
const height = { rank: 'V00000', height: 48 };
const column = { [`columns/${other}`]: { rank: 'V00000', width: 90 } };

it('ZFL-13 AK2: with somebody writing in a new row should keep the row when it is taken back', () => {
  const { mine, theirs, after, seen } = together(create('table', table, column));
  after(() => {
    mine.perform([set(table, { [`rows/${row}`]: height })]);
  });
  after(() => {
    theirs.perform([words(table, `cell/${row}/${other}`, 'Theirs')]);
  });
  after(() => {
    mine.perform([set(table, { [`rows/${row}`]: { ...height, height: 90 } })]);
  });

  after(() => {
    mine.undo();
    mine.undo();
  });

  expect(seen(table)?.texts).toHaveProperty(`cell/${row}/${other}`);
  expect(seen(table)?.props).toHaveProperty(`rows/${row}`, height);
});

it('ZFL-13 AK2: with somebody writing in a new row at the same moment should keep it as well', () => {
  const { mine, theirs, after, seen } = together(create('table', table, column));
  after(() => {
    mine.perform([set(table, { [`rows/${row}`]: height })]);
  });

  after(() => {
    theirs.perform([words(table, `cell/${row}/${other}`, 'Theirs')]);
    theirs.connection?.deliverToServer();
    mine.undo();
  });

  expect(seen(table)?.texts).toHaveProperty(`cell/${row}/${other}`);
});

it('ZFL-13 AK1: with only own words in a new row should still take it back', () => {
  const { mine, after, seen } = together(create('table', table, column));
  after(() => {
    mine.perform([set(table, { [`rows/${row}`]: height })]);
  });
  after(() => {
    mine.submit([words(table, `cell/${row}/${other}`, 'Mine')]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(table)?.props).toHaveProperty(`rows/${row}`, null);
});

it('ZFL-13 AK1: with old words of somebody in a removed row should remove it again', () => {
  const { mine, theirs, after, seen } = together(
    create('table', table, { ...column, [`rows/${row}`]: height }),
  );
  after(() => {
    theirs.perform([words(table, `cell/${row}/${other}`, 'Theirs')]);
  });
  after(() => {
    mine.perform([set(table, { [`rows/${row}`]: null })]);
  });
  after(() => {
    mine.undo();
  });

  after(() => {
    mine.redo();
  });

  expect(seen(table)?.props).toHaveProperty(`rows/${row}`, null);
});

it('ZFL-13 AK2: with a note somebody has changed since should keep its connector on redo', () => {
  const { mine, theirs, after, seen } = together(
    createNote(note),
    create('connector', line, { start: endAt(note) }),
  );
  after(() => {
    mine.perform(deleteOperations(new Set([note]), mine.client));
  });
  after(() => {
    mine.undo();
  });
  after(() => {
    theirs.perform([set(note, { x: 9 })]);
  });

  after(() => {
    mine.redo();
  });

  expect(seen(note)).toBeDefined();
  expect(seen(line)?.props).toMatchObject({ start: endAt(note) });
});

it('ZFL-13 AK2: with a note somebody changes at the same moment should keep its connector', () => {
  const { mine, theirs, after, seen } = together(
    createNote(note),
    create('connector', line, { start: endAt(note) }),
  );
  after(() => {
    mine.perform(deleteOperations(new Set([note]), mine.client));
  });
  after(() => {
    mine.undo();
  });

  after(() => {
    theirs.perform([set(note, { x: 9 })]);
    theirs.connection?.deliverToServer();
    mine.redo();
  });

  expect(seen(note)).toBeDefined();
  expect(seen(line)?.props).toMatchObject({ start: endAt(note) });
});

it('ZFL-13 AK2: with things of somebody else in a new frame should keep it with all of them', () => {
  const { mine, theirs, after, seen } = together();
  after(() => {
    mine.perform([createFrame()]);
  });
  after(() => {
    theirs.perform([
      createNote(note, { parent: frame }),
      create('connector', line, { start: endAt(frame), end: endAt(note) }),
    ]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(frame)).toBeDefined();
  expect(seen(note)?.props.parent).toBe(frame);
  expect(seen(line)?.props).toMatchObject({ start: endAt(frame), end: endAt(note) });
});

it('ZFL-13 AK2: with a note put into a new frame at the same moment should keep the frame', () => {
  const { mine, theirs, after, seen } = together();
  after(() => {
    mine.perform([createFrame()]);
  });

  after(() => {
    theirs.perform([createNote(note, { parent: frame })]);
    theirs.connection?.deliverToServer();
    mine.undo();
  });

  expect(seen(note)?.props.parent).toBe(frame);
});

it('ZFL-13 AK1: with a frame and its note made in one step should take back and repeat both', () => {
  const { mine, after, seen } = together();
  after(() => {
    mine.perform([createFrame(), createNote(note, { parent: frame })]);
  });

  after(() => {
    mine.undo();
  });
  const between = [seen(frame), seen(note)];
  after(() => {
    mine.redo();
  });

  expect(between).toEqual([undefined, undefined]);
  expect(seen(note)?.props.parent).toBe(frame);
});

it('ZFL-13 AK2: with a note somebody has locked since should leave it at its place', () => {
  const { mine, theirs, after, seen } = together(createNote(note, { x: 0 }));
  after(() => {
    mine.perform([set(note, { x: 50 })]);
  });
  after(() => {
    theirs.perform([set(note, { locked: true })]);
  });

  after(() => {
    mine.undo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 50, locked: true });
});

it('ZFL-13 AK2: with a note somebody has locked after undo should leave it on redo', () => {
  const { mine, theirs, after, seen } = together(createNote(note, { x: 0 }));
  after(() => {
    mine.perform([set(note, { x: 50 })]);
  });
  after(() => {
    mine.undo();
  });
  after(() => {
    theirs.perform([set(note, { locked: true })]);
  });

  after(() => {
    mine.redo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 0, locked: true });
});

it('ZFL-13 AK1: with an own lock should take back the lock and then the movement', () => {
  const { mine, after, seen } = together(createNote(note, { x: 0 }));
  after(() => {
    mine.perform([set(note, { x: 50 })]);
  });
  after(() => {
    mine.perform([set(note, { locked: true })]);
  });

  after(() => {
    mine.undo();
    mine.undo();
  });

  expect(seen(note)?.props).toMatchObject({ x: 0, locked: false });
});
