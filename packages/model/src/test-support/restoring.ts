import { expect } from 'vitest';
import type { Id } from '../base.ts';
import { restoreOperations, type NewText } from '../copy.ts';
import { kindDefinition } from '../kinds/index.ts';
import type { BoardObject, BoardState } from '../objects.ts';
import { referenceValue } from '../references.ts';
import { applyServerChange, type ServerChange } from '../server-change.ts';
import { newTextField } from '../text/document.ts';
import { testId } from './factories.ts';

export const generation = testId(0x99);
export const newText: NewText = (_id, _field, content) => newTextField(generation, content);
export const nothingHidden = { hidden: new Set<Id>(), newText };

/** What people see of the objects, by id. */
export function contentsOf(objects: Iterable<BoardObject>): Map<Id, unknown> {
  return new Map(
    [...objects]
      .map(({ id, kind, props, texts }): [Id, unknown] => [
        id,
        { kind, props, texts: Object.entries(texts).map(([name, { content }]) => [name, content]) },
      ])
      .toSorted(([a], [b]) => (a < b ? -1 : 1)),
  );
}

export function restored(
  state: BoardState,
  version: readonly BoardObject[],
  options = nothingHidden,
): ServerChange {
  const operations = restoreOperations(state, version, options);
  return applyServerChange(state, operations, { transaction: testId(0x101) });
}

export function expectNoLooseEnds(objects: ReadonlyMap<Id, BoardObject>): void {
  for (const object of objects.values()) {
    for (const reference of kindDefinition(object.kind).references) {
      const target = reference.targetOf(referenceValue(object, reference));
      expect(target === null || objects.has(target)).toBe(true);
    }
  }
}
