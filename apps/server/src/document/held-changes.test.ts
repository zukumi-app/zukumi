import { randomUUID } from 'node:crypto';
import {
  applyTransaction,
  emptyTextField,
  kinds,
  limits,
  type BoardObject,
  type Entry,
  type ObjectEffect,
} from '@zukumi/model';
import { yjsTextMerger } from '@zukumi/model/text';
import { expect, it } from 'vitest';
import { HeldChanges } from './held-changes.ts';

const object = randomUUID();
const shownAt = '2026-01-01T12:00:00.000Z';
const before = new Date('2026-01-01T11:59:59.000Z');
const anyText: unknown = expect.any(String);

function heldChanges(): HeldChanges {
  const entry: Entry = {
    seq: 1,
    transaction: randomUUID(),
    operations: [{ op: 'delete', object }],
    shownAt,
  };
  return new HeldChanges([entry]);
}

function effect(overrides: Partial<ObjectEffect> = {}): ObjectEffect {
  return {
    object,
    before: undefined,
    after: undefined,
    isOnlyArranged: false,
    get: () => undefined,
    ...overrides,
  };
}

it.each<[string, ObjectEffect, Date, string | null]>([
  ['a held object changed before its time', effect(), before, 'locked_by_round'],
  ['a held object changed from its time on', effect(), new Date(shownAt), null],
  ['another object changed', effect({ object: randomUUID() }), before, null],
])('WRK-06 AK3: with %s should decide by what others would learn', (_, change, now, expected) => {
  const rule = heldChanges().ruleAt(now);

  expect(rule(change)).toBe(expected);
});

/** Notes on neighbouring layers with no room for another one between them. */
function crowdedNotes(ids: readonly string[]): BoardObject[] {
  return ids.map((id, index) => ({
    id,
    kind: 'note',
    props: {
      ...kinds.note.defaults(),
      x: 0,
      y: 0,
      order: `V00000${'0'.repeat(50)}${String(index * 2 + 1)}`,
      author: null,
    },
    texts: { text: emptyTextField(id) },
    createdSeq: 1,
    changedSeqs: {},
  }));
}

it('WRK-06 AK3: with a new object that needs the layer of a held one should save it, because a layer tells nothing about the content', () => {
  const objects = crowdedNotes([object, randomUUID()]);
  const props = { ...kinds.shape.defaults(), x: 0, y: 0, order: `V00000${'0'.repeat(50)}2` };
  const create = { op: 'create', object: randomUUID(), kind: 'shape', props } as const;

  const applied = applyTransaction(
    { epoch: randomUUID(), seq: 1, objects: new Map(objects.map((each) => [each.id, each])) },
    { id: randomUUID(), operations: [create] },
    {
      right: 'edit',
      actor: randomUUID(),
      text: yjsTextMerger,
      deleted: new Map(),
      chain: new Map(),
      media: new Set(),
      accounts: new Set(),
      removedTexts: new Map(),
      rules: [heldChanges().ruleAt(before)],
      objectLimit: limits.objectsPerBoard,
    },
  );

  const operations = 'entry' in applied ? applied.entry.operations : [];
  expect(operations.filter((each) => 'object' in each && each.object === object)).toEqual([
    { op: 'arrange', object, order: anyText },
  ]);
});
