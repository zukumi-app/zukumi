import { tokens } from '@zukumi/design';
import type { ObjectTemplate } from '@zukumi/engine';
import {
  holderFinder,
  newObject,
  objectSize,
  orderRun,
  type DocumentView,
  type Id,
  type Point,
} from '@zukumi/model';
import type { PlannedObject } from './new-texts';
import type { NoteRows } from './note-rows';

type NoteTemplate = ObjectTemplate<'note'>;
interface Size {
  readonly width: number;
  readonly height: number;
}

export interface NoteSurroundings {
  readonly template: NoteTemplate;
  readonly view: DocumentView;
  /** The notes lie above this layer. */
  readonly above: string | null;
  newId: () => Id;
}

const { gap } = tokens.boardObjects.series;

/** Size of all rows together. */
export function blockSize(rows: NoteRows, template: NoteTemplate): Size {
  const { width, height } = noteSize(template);
  const columns = Math.max(0, ...rows.map(({ length }) => length));
  return {
    width: columns * (width + gap) - gap,
    height: rows.length * (height + gap) - gap,
  };
}

/** Notes side by side from the top left corner, each held by the frame it lies in. */
export function newNotes(
  rows: NoteRows,
  corner: Point,
  { template, view, above, newId }: NoteSurroundings,
): PlannedObject[] {
  const size = noteSize(template);
  const [left, top] = [Math.round(corner.x), Math.round(corner.y)];
  const placed = rows.flatMap((row, down) =>
    row.flatMap((text, along) => {
      const x = left + along * (size.width + gap);
      const y = top + down * (size.height + gap);
      return text === '' ? [] : [{ text, box: { x, y, ...size } }];
    }),
  );
  const orders = orderRun(above, null, placed.length);
  const holderOf = holderFinder(view);
  return placed.map(({ text, box }, index) => {
    const object = newId();
    const props = {
      ...template.props,
      x: box.x,
      y: box.y,
      order: orders[index] ?? '',
      parent: holderOf(box, new Set([object])),
    };
    return { operation: { op: 'create', object, kind: 'note', props }, texts: { text } };
  });
}

function noteSize(template: NoteTemplate): Size {
  const props = { ...template.props, x: 0, y: 0, order: 'V00000' };
  const note = newObject(
    { op: 'create', object: crypto.randomUUID(), kind: 'note', props },
    null,
    0,
  );
  if (note === null) throw new Error('The template of a note is not valid');
  const { width, height } = objectSize(note);
  return { width, height: height === 'content' ? width : height };
}
