import { expect, it } from 'vitest';
import { type BoardClient } from './client/index.ts';
import { type QueuedTransaction } from './client/queue.ts';
import { createHistory, reverseOperations, type History, type HistoryStep } from './history.ts';
import { limits } from './limits.ts';
import { type BoardObject } from './objects.ts';
import { type Operation, type Overruled } from './operations.ts';
import { withText } from './object-changes.ts';
import {
  createNote,
  epoch,
  noteObject,
  richText,
  testId,
  transaction,
} from './test-support/factories.ts';

const note = testId(1);
const other = testId(2);
const phase = testId(0x50);
const id = testId(0x101);

function view(
  objects: readonly BoardObject[],
  waiting: readonly Operation[] = [],
): Pick<BoardClient, 'get' | 'pending'> {
  const pending: QueuedTransaction[] = [
    {
      transaction: transaction(testId(0x300), ...waiting),
      base: { epoch, seq: 0 },
      createdAt: 0,
      texts: [],
      conditional: false,
      own: {},
    },
  ];
  return { pending, get: (wanted) => objects.find((object) => object.id === wanted) };
}

function step(overrides: Partial<HistoryStep> = {}): HistoryStep {
  return { undo: [], redo: [], selectBefore: [], selectAfter: [], ...overrides };
}

function setX(x: number): { op: 'set'; object: string; props: { x: number } } {
  return { op: 'set', object: note, props: { x } };
}

/** The person has moved the note from 0 to 1, saved with the number 11. */
function movedNote(overruled: Overruled[] = []): History {
  const history = createHistory();
  history.record(
    step({ undo: [setX(0)], redo: [setX(1)], selectBefore: [other], selectAfter: [note] }),
  );
  history.settle(transaction(id, setX(1)), {
    transaction: id,
    status: 'accepted',
    seq: 11,
    overruled,
    previous: { [note]: 1 },
  });
  return history;
}

const moved = noteObject(note, { x: 1 }, { changedSeqs: { x: 11 } });

it('WRK-05 AK3: with objects to forget should drop every step that names one of them', () => {
  const history = movedNote();
  const third = testId(3);
  history.record(step({ undo: [{ op: 'delete', object: third }], redo: [] }));

  history.forget(new Set([note]));

  expect(history.serialize()).not.toContain(note);
  expect(history.serialize()).toContain(third);
});

it('with nothing recorded should have nothing to undo or redo', () => {
  const history = createHistory();

  expect([history.undo(view([])), history.redo(view([]))]).toEqual([null, null]);
});

it('with an own change should set the old value and return to the old selection', () => {
  expect(movedNote().undo(view([moved]))).toEqual({
    type: 'operations',
    operations: [{ ...setX(0), ifUnchangedSince: { x: 11 } }],
    texts: [],
    select: [other],
    keptObjects: [],
  });
});

it('with a change taken back should repeat it with its selection', () => {
  const history = movedNote();
  history.undo(view([moved]));
  const back = noteObject(note, { x: 0 }, { changedSeqs: { x: 11 } });

  expect(history.redo(view([back]))).toMatchObject({
    operations: [{ props: { x: 1 } }],
    select: [note],
  });
});

it('ZFL-13 AK2: with a newer value of someone else should leave it', () => {
  const changed = noteObject(note, { x: 9 }, { changedSeqs: { x: 12 } });

  expect(movedNote().undo(view([changed]))).toBeNull();
});

it('ZFL-13 AK2: with an own change that was overruled should not touch the value', () => {
  const history = movedNote([{ object: note, props: ['x'], cause: 'changed' }]);
  const foreign = noteObject(note, { x: 9 }, { changedSeqs: { x: 10 } });

  expect(history.undo(view([foreign]))).toBeNull();
});

it('with a rejected change should have nothing to undo', () => {
  const history = createHistory();
  history.record(step({ undo: [setX(0)], redo: [setX(1)] }));

  history.settle(transaction(id, setX(1)), {
    transaction: id,
    status: 'rejected',
    reason: 'invalid',
  });

  expect(history.undo(view([noteObject(note, { x: 3 })]))).toBeNull();
});

it('with a change that has no answer yet should set a condition only the answer can fulfil', () => {
  const history = createHistory();
  history.record(step({ undo: [setX(0)], redo: [setX(1)] }));

  const action = history.undo(view([noteObject(note, { x: 1 })], [setX(1)]));

  expect(action).toMatchObject({ operations: [{ ifUnchangedSince: { x: 0 } }] });
});

it('with the old value already there should not write it again', () => {
  const back = noteObject(note, { x: 0 }, { changedSeqs: { x: 11 } });

  expect(movedNote().undo(view([back]))).toBeNull();
});

it('with an object that is gone should skip the step', () => {
  expect(movedNote().undo(view([]))).toBeNull();
});

function createdNote(): History {
  const history = createHistory();
  history.record(
    step({
      undo: [{ op: 'delete', object: note }],
      redo: [{ op: 'restore', object: note }],
    }),
  );
  history.settle(transaction(id, createNote(note)), {
    transaction: id,
    status: 'accepted',
    seq: 11,
    overruled: [],
    previous: {},
  });
  return history;
}

it('ZFL-13 AK2: with an own object nobody has touched should delete it', () => {
  const object = noteObject(note, {}, { createdSeq: 11 });

  expect(createdNote().undo(view([object]))).toMatchObject({
    operations: [{ op: 'delete', object: note, ifUnchangedSince: 11 }],
  });
});

it('ZFL-13 AK2: with an own object someone else has edited should keep it and say so', () => {
  const object = noteObject(note, {}, { createdSeq: 11, changedSeqs: { 'text:text': 12 } });

  expect(createdNote().undo(view([object]))).toEqual({
    type: 'operations',
    operations: [],
    texts: [],
    select: [],
    keptObjects: [note],
  });
});

it('with an object that was kept should have nothing to redo', () => {
  const history = createdNote();
  const object = noteObject(note, {}, { createdSeq: 11, changedSeqs: { x: 12 } });
  history.undo(view([object]));

  expect(history.redo(view([object]))).toBeNull();
});

function deletedNote(overruled: Overruled[] = []): History {
  const history = createHistory();
  history.record(
    step({
      undo: [{ op: 'restore', object: note }],
      redo: [{ op: 'delete', object: note }],
    }),
  );
  history.settle(transaction(id, { op: 'delete', object: note }), {
    transaction: id,
    status: 'accepted',
    seq: 11,
    overruled,
    previous: {},
  });
  return history;
}

it('ZFL-13 AK2: with an own deletion should restore the object', () => {
  expect(deletedNote().undo(view([]))).toMatchObject({
    operations: [{ op: 'restore', object: note }],
  });
});

it('ZFL-13 AK2: with a deletion someone else was faster with should not restore the object', () => {
  expect(deletedNote([{ object: note, cause: 'deleted' }]).undo(view([]))).toBeNull();
});

// Whether the own deletion or that of someone else counts is known with the answer. Until then the
// board client shows the object and holds the restoration back, or drops it.
it('with an own deletion on its way should ask for the object at once', () => {
  const history = createHistory();
  history.record(step({ undo: [{ op: 'restore', object: note }] }));

  expect(history.undo(view([], [{ op: 'delete', object: note }]))).toMatchObject({
    operations: [{ op: 'restore' }],
  });
});

it('with an object restored by the person should not restore it again after another deletion', () => {
  const history = deletedNote();
  history.settle(transaction(id, { op: 'restore', object: note }), {
    transaction: id,
    status: 'accepted',
    seq: 12,
    overruled: [],
    previous: {},
  });

  expect(history.undo(view([]))).toBeNull();
});

it('with an object that is there should not restore it', () => {
  expect(deletedNote().undo(view([noteObject(note)]))).toBeNull();
});

const writing = { object: note, field: 'text', phase };

it('ZFL-13 AK1: with several texts of one phase should take them back as one step', () => {
  const history = createHistory();
  history.record(step({ text: writing }));
  history.record(step({ text: writing, selectAfter: [note] }));

  const actions = [history.undo(view([moved])), history.undo(view([moved]))];

  expect(actions).toEqual([{ type: 'text', ...writing }, null]);
});

it('ZFL-13 AK1: with an object created while writing should take back both as one step', () => {
  const history = createHistory();
  history.record(
    step({
      undo: [{ op: 'delete', object: note }],
      redo: [{ op: 'restore', object: note }],
      text: writing,
    }),
  );
  history.record(step({ text: writing }));

  const action = history.undo(view([noteObject(note)], [createNote(note)]));

  expect(action).toMatchObject({ type: 'operations', operations: [{ op: 'delete' }] });
});

it('with text in an object that is gone should skip the step', () => {
  const history = createHistory();
  history.record(step({ text: writing }));

  expect(history.undo(view([]))).toBeNull();
});

it('ZFL-13 AK1: with more than 200 steps should keep the newest 200', () => {
  const history = createHistory();
  for (let count = 0; count <= limits.historySteps; count += 1) {
    history.record(step({ text: { ...writing, phase: testId(0x1000 + count) } }));
  }
  const actions = Array.from({ length: limits.historySteps + 1 }, () =>
    history.undo(view([moved])),
  );

  expect(limits.historySteps).toBeGreaterThanOrEqual(200);
  expect(actions.filter((action) => action !== null)).toHaveLength(limits.historySteps);
  expect(actions[0]).toMatchObject({ phase: testId(0x1000 + limits.historySteps) });
});

it('with a new step after undo should forget what could be repeated', () => {
  const history = movedNote();
  history.undo(view([moved]));

  history.record(step({ text: writing }));

  expect(history.redo(view([moved]))).toBeNull();
});

it('with a stored history should undo the same step', () => {
  const restored = createHistory(movedNote().serialize());

  expect(restored.undo(view([moved]))).toEqual(movedNote().undo(view([moved])));
});

it('ZFL-13 AK4: with more steps than there is room for should store the newest ones', () => {
  const history = movedNote();
  const moves = [other, testId(3)].map((object) => ({ op: 'delete' as const, object }));
  for (const move of moves) history.record(step({ undo: [move], redo: [move] }));

  const stored = JSON.parse(history.serialize(4)) as { undo: HistoryStep[]; own: object };

  expect(stored.undo.map(({ undo }) => undo)).toEqual(moves.map((move) => [move]));
  expect(stored.own).toEqual({});
  expect(createHistory(history.serialize(1)).undo(view([moved]))).toBeNull();
  expect(history.serialize(6)).toBe(history.serialize());
});

it('with a stored deletion should still know that it was an own one', () => {
  const restored = createHistory(deletedNote().serialize());

  expect(restored.undo(view([]))).toMatchObject({ operations: [{ op: 'restore' }] });
});

it('with text steps should store only the others', () => {
  const history = movedNote();
  history.record(step({ text: writing }));

  const restored = createHistory(history.serialize());

  expect(restored.undo(view([moved]))).toMatchObject({ type: 'operations' });
});

it('ZFL-13 AK2: with an origin the stored history cannot prove should keep the object', () => {
  const stored = JSON.parse(createdNote().serialize()) as { own: Record<string, number> };
  const own = Object.fromEntries(
    Object.entries(stored.own).filter(([key]) => !key.includes('/run:')),
  );
  const history = createHistory(JSON.stringify({ ...stored, own }));
  const object = noteObject(note, {}, { createdSeq: 11 });

  expect(history.undo(view([object]))).toMatchObject({ operations: [], keptObjects: [note] });
});

/** The person has replaced a word in two notes at once. */
function replacedWord(): History {
  const history = createHistory();
  const change = { field: 'text', before: richText('Till'), after: richText('Desk') };
  history.record(
    step({
      contents: [
        { object: note, ...change },
        { object: other, ...change },
      ],
      selectBefore: [note],
      selectAfter: [note, other],
    }),
  );
  return history;
}

const withContent = (object: string, content: string): BoardObject =>
  withText(noteObject(object), 'text', {
    generation: object,
    content: richText(content),
    state: '',
  });

it('SVE-01 AK3: with a word replaced in several texts should bring all of them back in one step', () => {
  const history = replacedWord();

  const action = history.undo(view([withContent(note, 'Desk'), withContent(other, 'Desk')]));

  expect(action).toEqual({
    type: 'operations',
    operations: [],
    texts: [
      { object: note, field: 'text', content: richText('Till') },
      { object: other, field: 'text', content: richText('Till') },
    ],
    select: [note],
    keptObjects: [],
  });
});

it('SVE-01 AK3: with a replacement taken back should repeat it', () => {
  const history = replacedWord();
  history.undo(view([withContent(note, 'Desk'), withContent(other, 'Desk')]));

  const action = history.redo(view([withContent(note, 'Till'), withContent(other, 'Till')]));

  expect(action).toMatchObject({
    texts: [{ content: richText('Desk') }, { content: richText('Desk') }],
    select: [note, other],
  });
});

it('SVE-01 AK3, ZFL-13 AK2: with a text changed since should leave it and say so', () => {
  const history = replacedWord();

  const action = history.undo(view([withContent(note, 'Desk 2'), withContent(other, 'Desk')]));

  expect(action).toMatchObject({ texts: [{ object: other }], keptObjects: [note] });
});

it('with the object of a replaced text gone should have nothing to say about it', () => {
  expect(replacedWord().undo(view([]))).toBeNull();
});

it('with a page loaded again should have forgotten replaced texts', () => {
  const history = createHistory(replacedWord().serialize());

  expect(history.undo(view([withContent(note, 'Desk')]))).toBeNull();
});

it('WRK-05 AK3: with an object to forget should drop the replacement that names it', () => {
  const history = replacedWord();

  history.forget(new Set([other]));

  expect(history.undo(view([withContent(note, 'Desk')]))).toBeNull();
});

it.each(['{"steps":[]}', 'null', '', '{'])(
  'with the unreadable stored history "%s" should start empty',
  (serialized) => {
    expect(createHistory(serialized).undo(view([moved]))).toBeNull();
  },
);

it('with work on other objects should store only numbers the steps need', () => {
  const history = movedNote();
  history.settle(transaction(id, { op: 'set', object: other, props: { x: 1 } }), {
    transaction: id,
    status: 'accepted',
    seq: 12,
    overruled: [],
    previous: { [other]: 1 },
  });

  const serialized = history.serialize();

  expect(serialized).toContain(`${note}/x`);
  expect(serialized).not.toContain(`${other}/`);
});

it('WRK-14 AK2: with only something beside the document in a step should still take it back', () => {
  const history = createHistory();
  const aside = { undo: () => undefined, redo: () => undefined };
  history.record(step({ aside, selectBefore: [note] }));

  const action = history.undo(view([noteObject(note)]));

  expect(action).toMatchObject({ type: 'operations', operations: [], select: [note], aside });
});

it('WRK-14 AK2: with labels and texts in one step should not store half of it', () => {
  const history = replacedWord();
  const colored = (color: string) => [{ op: 'set' as const, object: note, props: { color } }];
  const contents = [
    { object: note, field: 'text', before: richText('Till'), after: richText('Desk') },
  ];
  history.record(step({ undo: colored('straw'), redo: colored('mint'), contents }));

  const restored = createHistory(history.serialize());

  expect(restored.undo(view([noteObject(note, { color: 'mint' })]))).toBeNull();
});

it('with a gesture should return the operations that reverse and repeat it', () => {
  const created = testId(3);
  const operations: Operation[] = [
    { op: 'set', object: note, props: { x: 5, color: 'mint' } },
    { op: 'delete', object: other },
    createNote(created),
    { op: 'set', object: created, props: { x: 5 } },
    { op: 'text', object: note, field: 'text', generation: note, update: '' },
    { op: 'set', object: testId(4), props: { x: 5 } },
  ];

  const { undo, redo } = reverseOperations(operations, view([noteObject(note)]));

  expect(undo).toEqual([
    { op: 'delete', object: created },
    { op: 'restore', object: other },
    { op: 'set', object: note, props: { x: 0, color: 'straw' } },
  ]);
  expect(redo).toEqual([
    { op: 'set', object: note, props: { x: 5, color: 'mint' } },
    { op: 'delete', object: other },
    { op: 'restore', object: created },
  ]);
});

it('with a restoration should reverse it by a deletion', () => {
  expect(reverseOperations([{ op: 'restore', object: note }], view([]))).toEqual({
    undo: [{ op: 'delete', object: note }],
    redo: [{ op: 'restore', object: note }],
  });
});
