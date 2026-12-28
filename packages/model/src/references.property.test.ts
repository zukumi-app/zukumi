import { expect, it, vi } from 'vitest';
import { applyEntry } from './apply.ts';
import { entryFieldPattern, type Id } from './base.ts';
import { kindDefinition } from './kinds/index.ts';
import { acceptsField } from './object-changes.ts';
import { compareLayer, type BoardObject, type BoardState } from './objects.ts';
import { referenceValue } from './references.ts';
import { limits } from './limits.ts';
import { holds } from './test-support/world.ts';
import type { BoardSimulation } from './testing.ts';

vi.setConfig({ testTimeout: 60_000 });

function objectsOf(board: BoardSimulation): ReadonlyMap<Id, BoardObject> {
  return board.state.objects;
}

it('OBJ-04 AK7: with any course of events should leave no reference to a missing object', async () => {
  await holds(({ board }) => {
    const objects = objectsOf(board);
    for (const object of objects.values()) {
      for (const reference of kindDefinition(object.kind).references) {
        const target = reference.targetOf(referenceValue(object, reference));
        if (target === null) continue;
        const kind = objects.get(target)?.kind;
        expect(kind).toBeDefined();
        const { abilities } = kindDefinition(kind ?? 'note');
        expect(reference.accepts({ kind: kind ?? 'note', abilities }, object.kind)).toBe(true);
      }
    }
  });
});

it('OBJ-05 AK3: with any course of events should never hold an object in itself', async () => {
  await holds(({ board }) => {
    const objects = objectsOf(board);
    for (const { id, props } of objects.values()) {
      const holders = new Set<Id>();
      let { parent } = props;
      while (parent !== null && !holders.has(parent)) {
        holders.add(parent);
        parent = objects.get(parent)?.props.parent ?? null;
      }
      expect(holders).not.toContain(id);
    }
  });
});

it('B17: with any course of events should keep no text of a removed row or column', async () => {
  await holds(({ board }) => {
    for (const object of objectsOf(board).values()) {
      const lost = Object.keys(object.texts).filter(
        (field) => entryFieldPattern.test(field) && !acceptsField(object, field),
      );
      expect(lost).toEqual([]);
    }
  });
});

it('OBJ-11 AK2: with any course of events should never hang a topic into its own branches', async () => {
  await holds(({ board }) => {
    const objects = objectsOf(board);
    const branchOf = (id: Id): Id | null => {
      const object = objects.get(id);
      return object?.kind === 'mindmap_node' ? object.props.branch : null;
    };
    for (const id of objects.keys()) {
      const above = new Set<Id>();
      for (let next = branchOf(id); next !== null && !above.has(next); next = branchOf(next)) {
        above.add(next);
      }
      expect(above).not.toContain(id);
    }
  });
});

it('ZFL-08 AK3: with any course of events should give every object a layer key of its own', async () => {
  await holds(({ board }) => {
    const orders = [...objectsOf(board).values()].map(({ props }) => props.order);
    expect(new Set(orders).size).toBe(orders.length);
    expect(orders.every((order) => order.length <= limits.orderCharacters)).toBe(true);
  });
});

it('ZFL-08 AK3: with new layer keys from the server should keep the order of the layers', async () => {
  await holds(({ board }) => {
    const { epoch } = board.state;
    let state: BoardState = { epoch, seq: 0, objects: new Map() };
    for (const entry of board.entries) {
      const operations = entry.operations.filter(({ op }) => op !== 'arrange');
      const before = applyEntry(state, { ...entry, operations });
      state = applyEntry(state, entry);
      if (operations.length === entry.operations.length) continue;
      expect(idsByLayer(state.objects)).toEqual(idsByLayer(before.objects));
    }
  });
});

function idsByLayer(objects: ReadonlyMap<Id, BoardObject>): Id[] {
  return [...objects.values()].sort(compareLayer).map(({ id }) => id);
}
