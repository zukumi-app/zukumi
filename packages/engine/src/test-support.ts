import {
  emptyTextField,
  kinds,
  type AnyObjectOf,
  type BoardObject,
  type DocumentView,
  type FreeColor,
  type Id,
  type ObjectKind,
  type PropsByKind,
  type RichText,
  type TextField,
} from '@zukumi/model';
import { exampleObject, objectFromParts } from '@zukumi/model/testing';
import type { SizeOf } from './kinds/kind-view.ts';
import { provideLaterParts } from './later/index.ts';
import * as laterParts from './later/parts.ts';
import { graphemes } from './text/characters.ts';
import type { FlatCanvas, Pencil } from './render/pencil.ts';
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
  baseline: (...[, lineHeight]) => lineHeight * 0.75,
  hasWholeBaselines: true,
  fontScale: 1,
  letterScale: 1,
  language: 'en',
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
  props: Partial<PropsByKind[K]> = {},
  text = '',
): AnyObjectOf<K> {
  return exampleObject(kind, id, props, textsFor(id, kind, text));
}

/** The same with properties that a test puts together, so that their type does not say what they are. */
export function looseObject(id: Id, kind: ObjectKind, props: object, text = ''): BoardObject {
  return objectFromParts(kind, id, props, textsFor(id, kind, text));
}

function textsFor(id: Id, kind: ObjectKind, text: string): Record<string, TextField> {
  return Object.fromEntries(
    kinds[kind].textFields.map((field) => [
      field,
      { ...emptyTextField(id), content: richText(field === 'text' ? text : '') },
    ]),
  );
}

export { changedObject } from './assembled.ts';

/** One property of something a change has saved, whose type nobody knows. */
export function valueIn(whole: unknown, name: string): unknown {
  return typeof whole === 'object' && whole !== null ? Reflect.get(whole, name) : undefined;
}

const quiet = (): void => undefined;

/** Draws nothing, and answers as an empty canvas does. */
export const quietPencil: Pencil = {
  ...{ fillStyle: '', strokeStyle: '', globalAlpha: 1, globalCompositeOperation: 'source-over' },
  ...{ lineCap: 'butt', lineDashOffset: 0, lineJoin: 'miter', lineWidth: 1 },
  ...{ direction: 'ltr', font: '', fontKerning: 'auto', textBaseline: 'alphabetic' },
  ...{ textRendering: 'auto', imageSmoothingQuality: 'low' },
  ...{
    clearRect: quiet,
    beginPath: quiet,
    clip: quiet,
    fill: quiet,
    fillRect: quiet,
    fillText: quiet,
  },
  ...{ putImageData: quiet, rect: quiet, restore: quiet, rotate: quiet, save: quiet },
  ...{ scale: quiet, setLineDash: quiet, setTransform: quiet, stroke: quiet },
  ...{ transform: quiet, translate: quiet, drawImage: quiet },
  createImageData: emptyImage,
  createLinearGradient: () => ({ addColorStop: quiet }),
  getTransform: () => ({ a: 1, e: 0, f: 0 }),
  measureText: () => ({
    ...{ actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 },
    ...{ actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0, width: 0 },
  }),
};

function emptyImage(size: number | ImageData, rows?: number): ImageData {
  const { width, height } = typeof size === 'number' ? { width: size, height: rows ?? 0 } : size;
  const data = new Uint8ClampedArray(4 * width * height);
  return { colorSpace: 'srgb', data, height, width };
}

/** A canvas without a page around it. */
/** For drawings that need no canvas of their own. */
export function noCanvas(): never {
  throw new Error('There is no page to create a canvas on.');
}

export function createSheet(): FlatCanvas {
  const pencil = { ...quietPencil };
  return { width: 0, height: 0, getContext: () => pencil };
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

/** A colour beside those of the design, from its six digits. */
export function mixed(digits: string): FreeColor {
  return `#${digits}`;
}
