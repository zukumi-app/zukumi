import { plainText, textOf, type Id, type Point } from '@zukumi/model';
import { fullSize } from '@zukumi/model/service';
import { draftOf } from '../writing/begun-texts';
import { objectOnBoard, type WritingContext } from '../writing/writing-context';
import type { WritingBoard } from '../writing/writing-contract';
import type { WritingInvitation } from '../writing/writing-invitation';
import type { CarriedField } from './carried';
import { greatestSize, onPage } from './text-size';

/** The note on the board that a text from the overview has become. */
export interface SettledNote {
  readonly id: Id;
  readonly text: () => string;
  readonly isWriting: () => boolean;
}

const noteSide = onPage(200);
const margin = 8;

/**
 * Lays the note on the board where the person has seen it, and lets them write on in the same field.
 * Whoever has turned to something else keeps the focus, and only the text goes to the board.
 */
export function openOnBoard(
  field: CarriedField,
  corner: Point | null,
  context: WritingContext,
  invitation: WritingInvitation,
): SettledNote | null {
  const { desk, early, surroundings } = context;
  const note = desk === null ? null : invitation.newNote(desk);
  if (desk === null || early === null || note === null || !surroundings.mayEdit.value) return null;
  const at = corner === null ? null : placeOf(corner, desk, context);
  const object = { ...note, props: { ...note.props, ...at, fontSizeLimit: greatestSize } };
  context.invitation.value = object.id;
  if (document.activeElement === field.element || invitation.takesFocus()) {
    early.begin(
      { type: 'write', object, field: 'text', draft: true, caret: 'end' },
      true,
      null,
      field,
    );
    surroundings.begun.write([...context.begun, ...early.begun]);
  } else {
    const text = field.element.value + surroundings.earlyKeys.text;
    surroundings.earlyKeys.close();
    if (text !== '')
      context.begun = [
        ...context.begun,
        { object: object.id, field: 'text', text, draft: draftOf(object) },
      ];
    surroundings.begun.write(context.begun);
    field.close();
  }
  return settledIn(object.id, context);
}

/** Where the note lies on the board, which opens at the size the overview has shown it in. */
function placeOf(corner: Point, { engine }: WritingBoard, context: WritingContext): Point {
  engine.camera.jumpTo({ ...engine.camera.view, zoom: fullSize });
  return engine.dropTargetAt(onCanvas(corner, context), []).at;
}

/** As a whole on the canvas, also if that is smaller than the page before. */
function onCanvas(corner: Point, { surroundings }: WritingContext): Point {
  const canvas = surroundings.parent.value?.getBoundingClientRect();
  if (canvas === undefined) return corner;
  const within = (at: number, room: number): number =>
    Math.max(margin, Math.min(at, room - noteSide - margin));
  return {
    x: within(corner.x - canvas.left, canvas.width),
    y: within(corner.y - canvas.top, canvas.height),
  };
}

function settledIn(id: Id, context: WritingContext): SettledNote {
  return {
    id,
    text: () => {
      const note = objectOnBoard(context, id);
      const text = note === undefined ? undefined : textOf(note, 'text');
      return text === undefined ? '' : plainText(text.content);
    },
    isWriting: () =>
      context.object.value === id && context.surroundings.parent.value?.isConnected === true,
  };
}
