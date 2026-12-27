import {
  emptyTextField,
  kinds,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectKind,
  type RichText,
} from '@zukumi/model';
import type { SizeOf } from './kinds/kind-view.ts';
import { provideLaterParts } from './later/index.ts';
import * as laterParts from './later/parts.ts';
import { graphemes } from './text/characters.ts';
import type { TextMeasure } from './text/index.ts';

// Only tests about loading go without them.
provideLaterParts(laterParts);

/** For views whose places do not depend on their texts. */
export const nothingLaidOut: SizeOf = () => ({ width: 0, height: 0 });

/** Every character is half as wide as it is high, close to the average of the board font. */
export const testMeasure: TextMeasure = {
  width: halfAsWideAsHigh,
  advance: halfAsWideAsHigh,
  snap: (distance) => distance,
  baseline: (_fontSize, lineHeight) => lineHeight * 0.75,
  hasWholeBaselines: true,
  fontScale: 1,
};

function halfAsWideAsHigh(text: string, fontSize: number): number {
  return (graphemes(text).length * fontSize) / 2;
}

export function richText(text: string): RichText {
  return {
    type: 'doc',
    content: text
      .split('\n')
      .map((line) =>
        line === ''
          ? { type: 'paragraph' }
          : { type: 'paragraph', content: [{ type: 'text', text: line }] },
      ),
  };
}

/** An object with the usual properties of its kind, except for the given ones. */
export function testObject<K extends ObjectKind>(
  id: Id,
  kind: K,
  props: Partial<Extract<BoardObject, { kind: K }>['props']> = {},
  text = '',
): BoardObject {
  // Kind and properties belong together, which the compiler cannot follow through the defaults.
  return {
    id,
    kind,
    props: { x: 0, y: 0, order: 'V00000', ...kinds[kind].defaults(), ...props },
    texts: Object.fromEntries(
      kinds[kind].textFields.map((field) => [
        field,
        { ...emptyTextField(id), content: richText(field === 'text' ? text : '') },
      ]),
    ),
    createdSeq: 1,
    changedSeqs: {},
  } as unknown as BoardObject;
}

/** A document that a test can change directly. */
export class TestDocument implements DocumentView {
  readonly #objects = new Map<Id, BoardObject>();

  constructor(...objects: BoardObject[]) {
    for (const object of objects) this.put(object);
  }

  get size(): number {
    return this.#objects.size;
  }

  get(id: Id): BoardObject | undefined {
    return this.#objects.get(id);
  }

  ids(): Iterable<Id> {
    return this.#objects.keys();
  }

  put(object: BoardObject): void {
    this.#objects.set(object.id, object);
  }

  remove(id: Id): void {
    this.#objects.delete(id);
  }
}
