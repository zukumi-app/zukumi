import { afterEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { applyTransaction, type AppliedTransaction } from '../apply.ts';
import { limits } from '../limits.ts';
import type { Operation } from '../operations.ts';
import { emptyTextField, plainText, type RichText, type TextField } from '../rich-text.ts';
import {
  alice,
  boardState,
  noteObject,
  richText,
  testId,
  transaction,
} from '../test-support/factories.ts';
import { applyTo } from '../test-support/applying.ts';
import {
  comparisonsDuring,
  crafted,
  firstCharacter,
  itemsPassedDuring,
  observed,
  type Place,
} from '../test-support/crafting.ts';
import { insertText } from '../test-support/typing.ts';
import { openTextDoc, textFragment, textUpdateFrom, yjsTextMerger } from './index.ts';

vi.setConfig({ testTimeout: 60_000 });

const note = testId(1);
const empty = emptyTextField(note);

afterEach(() => {
  vi.restoreAllMocks();
});

function save(field: TextField, updates: readonly string[]): AppliedTransaction {
  const state = boardState([{ ...noteObject(note), texts: { text: field } }]);
  const operations = updates.map((update): Operation => ({
    op: 'text',
    object: note,
    field: 'text',
    generation: field.generation,
    update,
  }));
  return applyTransaction(state, transaction(testId(9), ...operations), {
    right: 'edit',
    actor: alice,
    text: yjsTextMerger,
    deleted: new Map(),
    chain: new Map(),
    rules: [],
    media: new Set(),
    accounts: new Set(),
    removedTexts: new Map(),
    objectLimit: limits.objectsPerBoard,
  });
}

function savedField(field: TextField, update: string): TextField | null {
  const outcome = save(field, [update]);
  return 'state' in outcome ? (outcome.state.objects.get(note)?.texts['text'] ?? null) : null;
}

function written(...paragraphs: string[]): TextField {
  const field = savedField(empty, textUpdateFrom(richText(...paragraphs), empty));
  if (field === null) throw new Error('The text was refused');
  return field;
}

const length = 5_500;
const attacks: [string, Place][] = [
  [
    'no left neighbour',
    ({ at }, index, shift) => ({ origin: null, rightOrigin: at(shift + index) }),
  ],
  [
    'the same left neighbour',
    ({ at }, index, shift) => ({ origin: at(0), rightOrigin: at(2 + shift + index) }),
  ],
  [
    'a far right neighbour',
    ({ at }, index, shift) => ({ origin: at(shift + index), rightOrigin: at(length - 1) }),
  ],
  [
    'no right neighbour',
    ({ at }, index, shift) => ({ origin: at(shift + index), rightOrigin: null }),
  ],
  [
    'two chains side by side',
    ({ at, own }, index, shift) => ({
      origin: null,
      rightOrigin: index < 2 ? at(shift + index * 9) : own(index - 2),
    }),
  ],
];
const sessions = [1, 4_000_000_000];

it.each(attacks.flatMap(([name, place]) => sessions.map((session) => ({ name, place, session }))))(
  'B19: with thousands of items that have $name should compare few, session $session',
  ({ place, session }) => {
    const field = written('x'.repeat(length));
    const update = crafted(field, 2_800, { start: firstCharacter(field), session, place });

    const comparisons = comparisonsDuring(() => {
      save(field, [update]);
    });

    expect(Uint8Array.fromBase64(update).length).toBeLessThan(limits.textUpdateBytes);
    expect(comparisons).toBeLessThanOrEqual(limits.textSteps);
  },
);

it.each(attacks.flatMap(([name, place]) => [1, -1].map((step) => ({ name, place, step }))))(
  'B19: with many small updates that have $name should stay cheap to open, sessions in steps of $step',
  ({ place, step }) => {
    let field = written('x'.repeat(length));
    const start = firstCharacter(field);
    let accepted = 0;
    let most = 0;
    for (let round = 1; round <= 60; round += 1) {
      const session = 2_000_000_000 + round * step;
      const update = crafted(field, 40, { start, session, place, shift: round * 80 });
      const before = field;
      const { comparisons, outcome: next } = observed(() => savedField(before, update));
      most = Math.max(most, comparisons);
      if (next === null) break;
      field = next;
      accepted += 1;
    }

    expect(accepted).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(limits.textSteps);
    expect(
      comparisonsDuring(() => {
        openTextDoc(field);
      }),
    ).toBeLessThanOrEqual(limits.textSteps);
  },
);

it('B19: with two texts that are each just cheap enough should refuse them in one transaction', () => {
  const field = written('x'.repeat(length));
  const [, place = () => ({ origin: null, rightOrigin: null })] = attacks[0] ?? [];
  const start = firstCharacter(field);
  const update = crafted(field, 120, { start, session: 5, place });
  const objects = [note, testId(2)].map((id) => ({ ...noteObject(id), texts: { text: field } }));
  const operations = objects.map(({ id }): Operation => ({
    op: 'text',
    object: id,
    field: 'text',
    generation: field.generation,
    update,
  }));

  const outcomes = [operations.slice(0, 1), operations.slice(1), operations].map(
    (each) => applyTo(objects, each).result,
  );

  expect(outcomes).toMatchObject([
    { status: 'accepted' },
    { status: 'accepted' },
    { status: 'rejected', reason: 'limit_reached' },
  ]);
});

it('OBJ-01 AK4: with hundreds of lines each written above the last one should accept them', () => {
  let field = empty;
  for (let line = 0; line < 350; line += 1) {
    const doc = openTextDoc(field);
    const updates: string[] = [];
    doc.on('update', (update: Uint8Array) => {
      updates.push(update.toBase64());
    });
    doc.transact(() => {
      const paragraph = new Y.XmlElement('paragraph');
      textFragment(doc).insert(0, [paragraph]);
      paragraph.insert(0, [new Y.XmlText('line')]);
    });
    field = savedField(field, updates[0] ?? '') ?? field;
  }

  expect(field.content.content).toHaveLength(351);
});

it('B19: with items of several sessions in one update should refuse it', () => {
  const [one, two] = ['a', 'b'].map((character) => {
    const doc = openTextDoc(empty);
    insertText(textFragment(doc), character);
    return Y.encodeStateAsUpdate(doc);
  });
  if (one === undefined || two === undefined) throw new Error('unreachable');

  const { result } = save(empty, [Y.mergeUpdates([one, two]).toBase64()]);

  expect(result).toMatchObject({ status: 'rejected', reason: 'invalid' });
});

it('B19: with many updates of one text in a transaction should open the text only once', () => {
  const field = written('x'.repeat(100));
  const doc = openTextDoc(field);
  const updates: string[] = [];
  doc.on('update', (update: Uint8Array) => {
    updates.push(update.toBase64());
  });
  for (let index = 0; index < limits.textUpdatesPerTransaction; index += 1) {
    insertText(textFragment(doc), 'y', { offset: 100 + index });
  }
  const decode = vi.spyOn(Uint8Array, 'fromBase64');

  const outcome = save(field, updates);

  const opened = decode.mock.calls.filter(([text]) => text === field.state);
  expect(outcome.result.status).toBe('accepted');
  expect(opened).toHaveLength(1);
  expect('entry' in outcome && outcome.entry.operations).toHaveLength(1);
});

it('B19: with too many text updates in a transaction should refuse it without opening the text', () => {
  const update = textUpdateFrom(richText('a'), empty);
  const updates = Array.from({ length: limits.textUpdatesPerTransaction + 1 }, () => update);
  const decode = vi.spyOn(Uint8Array, 'fromBase64');

  const { result } = save(empty, updates);

  expect(result).toMatchObject({ status: 'rejected', reason: 'limit_reached' });
  expect(decode).not.toHaveBeenCalled();
});

it('OBJ-01 AK4: with six people writing at once for a long time should accept every update', () => {
  let seed = 7;
  const random = (limit: number): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % limit;
  };
  let field = empty;
  const people = Array.from({ length: 6 }, () => ({ doc: openTextDoc(empty), unsent: [''] }));
  for (const person of people) {
    person.unsent = [];
    person.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'others') person.unsent.push(update.toBase64());
    });
  }
  const refused: string[] = [];

  for (let edit = 0; edit < 800; edit += 1) {
    const person = people[random(people.length)];
    if (person === undefined) continue;
    const paragraphs = textFragment(person.doc);
    if (random(25) === 0)
      paragraphs.insert(random(paragraphs.length + 1), [new Y.XmlElement('paragraph')]);
    else insertText(paragraphs, 'ab', { paragraph: random(100), offset: random(40) });
    if (random(10) > 0) continue;
    for (const update of person.unsent.splice(0)) {
      const next = savedField(field, update);
      if (next === null) refused.push(update);
      else field = next;
      for (const { doc } of people) Y.applyUpdate(doc, Uint8Array.fromBase64(update), 'others');
    }
  }

  expect(refused).toEqual([]);
  expect(plainText(field.content).length).toBeGreaterThan(1_000);
});

/** Every other character is bold, so that each one is a piece of its own. */
function checkered(characters: number): RichText {
  const content = Array.from({ length: characters }, (_, index) => ({
    type: 'text' as const,
    text: String(index % 10),
    ...(index % 2 === 0 && { marks: [{ type: 'bold' as const }] }),
  }));
  return { type: 'doc', content: [{ type: 'paragraph', content }] };
}

it('B8: with four times as many pieces in a text should take about four times the work to build it', () => {
  const [short, long] = [500, 2_000].map((pieces) =>
    itemsPassedDuring(() => {
      textUpdateFrom(checkered(pieces), empty);
    }),
  );

  expect(short).toBeGreaterThan(500);
  expect((long ?? NaN) / (short ?? NaN)).toBeLessThan(5);
});

it('B8: with a look of its own for every character should build exactly that text', () => {
  const content = checkered(2_000);

  expect(savedField(empty, textUpdateFrom(content, empty))?.content).toEqual(content);
});
