import {
  createdObject,
  creationOf,
  emptyTextField,
  kinds,
  orderRun,
  type BoardObject,
  type Id,
  type Paragraph,
  type ShapeProps,
} from '@zukumi/model';
import { assigneeProperty } from '@zukumi/model/service';
import { arrangementOf, type Arrange } from '../board-file/bring-in';
import { inner, margin, plain, topicLook } from './placed-sheet';
import type { SheetWords, WordsForStep } from './sheet-words';

type InCharge = ReturnType<typeof assigneeProperty>;
type Look = Partial<Omit<ShapeProps, InCharge>> & Pick<ShapeProps, 'width' | 'height' | InCharge>;

/** Always a shape, because a note would name whoever puts the sheet on the board. */
interface Piece {
  readonly x: number;
  readonly y: number;
  readonly look: Look;
  readonly text: readonly Paragraph[];
}

const sheetWidth = inner + 2 * margin;
const gap = 16;
const perRow = 3;
const noteSize = { width: (inner - (perRow - 1) * gap) / perRow, height: 148 } as const;
/** Two lines of text and a row for the people in charge. */
const stepHeight = 80;
/** Room between the outline of a shape and its text, on both sides together. */
const padding = 16;
const lineHeight = 1.4;
const quiet = { fontSize: 16, textColor: 'grey' } as const;

/** Puts the sheet on free space as one whole: only its frame is selected and shown. */
export function sheetArrangement(...sheet: Parameters<typeof sheetObjects>): Arrange {
  const arrange = arrangementOf(sheetObjects(...sheet));
  return (destination) => {
    const arranged = arrange(destination);
    return { ...arranged, created: arranged.created.slice(0, 1) };
  };
}

/** Frame and contents, with the upper left corner of the frame at zero. */
export function sheetObjects(
  words: SheetWords,
  /** Whether a person can be put in charge. A name is never written as text. */
  isAssignable: (person: Id) => boolean,
): BoardObject[] {
  const { title, topic, facts, chosen, steps, frames, closing } = words;
  const column = new Column();
  column.line(topic, topicLook, true);
  column.line(facts, quiet);
  if (chosen.notes.length > 0) {
    column.heading(chosen.heading);
    column.notes(chosen.notes);
    column.line(chosen.more, quiet);
  }
  if (steps.items.length > 0) {
    column.heading(steps.heading);
    for (const step of steps.items) column.step(step, isAssignable);
    column.line(steps.more, quiet);
  }
  if (frames.lines.length > 0) {
    column.heading(frames.heading);
    for (const { line } of frames.lines) column.line(line, { fontSize: 16 });
    column.line(frames.more, quiet);
  }
  column.line(closing, quiet);
  return framed(title, column);
}

/** Puts one piece below the other. */
class Column {
  readonly pieces: Piece[] = [];
  #end = 24;

  get height(): number {
    return this.#end + gap;
  }

  line(
    text: string,
    look: Partial<ShapeProps> & Pick<ShapeProps, 'fontSize'>,
    isBold = false,
  ): void {
    if (text === '') return;
    const lines = linesOf(text, look.fontSize);
    const height = Math.ceil(lines * look.fontSize * lineHeight + padding);
    this.#put(margin, { ...plain, ...look, width: inner, height }, [paragraph(text, isBold)]);
    this.#end += height;
  }

  heading(text: string): void {
    this.#end += gap;
    this.line(text, { fontSize: 18 }, true);
  }

  notes(notes: SheetWords['chosen']['notes']): void {
    for (const [index, { text, color, votes }] of notes.entries()) {
      const place = index % perRow;
      if (index > 0 && place === 0) this.#end += noteSize.height + gap;
      const look = { ...plain, ...noteSize, fill: color };
      this.#put(margin + place * (noteSize.width + gap), look, [
        paragraph(clipped(text, 46)),
        paragraph(votes, true),
      ]);
    }
    this.#end += noteSize.height + gap / 2;
  }

  step({ text, people, nobody, due }: WordsForStep, isAssignable: (person: Id) => boolean): void {
    const { fontSize } = quiet;
    const task = clipped(text, 90);
    const height = Math.ceil(stepHeight + (linesOf(task, fontSize) - 1) * fontSize * lineHeight);
    const inCharge = people.filter(({ id }) => isAssignable(id)).map(({ id }) => id);
    const ranks = orderRun(null, null, inCharge.length);
    const look: Look = {
      ...{ ...plain, width: inner, height, fontSize },
      ...{ variant: 'rounded_rectangle', stroke: 'grey', strokeWidth: 1 },
      ...Object.fromEntries(
        ranks.map((rank, index) => [assigneeProperty(inCharge[index] ?? ''), { rank }] as const),
      ),
    };
    const details = [nobody, due].filter((part) => part !== '').join(' · ');
    this.#put(margin, look, [paragraph(task, true), paragraph(details)]);
    this.#end += height + gap / 2;
  }

  #put(x: number, look: Look, text: readonly Paragraph[]): void {
    this.pieces.push({ x, y: this.#end, look, text });
  }
}

function framed(title: string, { pieces, height }: Column): BoardObject[] {
  const [below = '', ...orders] = orderRun(null, null, pieces.length + 1);
  const id = crypto.randomUUID();
  const size = { width: sheetWidth, height };
  const frame = createdObject(
    creationOf(
      { kind: 'frame', props: { ...kinds.frame.defaults(), ...size, fill: 'white' } },
      id,
      { x: 0, y: 0, order: below },
    ),
  );
  const contents = pieces.map(({ x, y, look, text }, index) => {
    const place = { x: Math.round(x), y, order: orders[index] ?? below, parent: id };
    const template = { kind: 'shape', props: { ...kinds.shape.defaults(), ...look } } as const;
    return withText(createdObject(creationOf(template, crypto.randomUUID(), place)), text);
  });
  return [withText(frame, [paragraph(title)]), ...contents];
}

function withText(object: BoardObject, content: readonly Paragraph[]): BoardObject {
  const field = emptyTextField(object.id);
  return {
    ...object,
    texts: { text: { ...field, content: { type: 'doc', content: [...content] } } },
  };
}

function paragraph(text: string, isBold = false): Paragraph {
  if (text === '') return { type: 'paragraph' };
  return {
    type: 'paragraph',
    content: [{ type: 'text', text, ...(isBold && { marks: [{ type: 'bold' }] }) }],
  };
}

/** Characters of these scripts are as wide as high, most others a little over half. */
const square = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u;

function emsOf(text: string): number {
  const characters = Array.from(new Intl.Segmenter().segment(text));
  return characters.reduce((sum, { segment }) => sum + (square.test(segment) ? 1 : 0.58), 0);
}

/** Estimated, because only the canvas can measure. Rather one line too many. */
function linesOf(text: string, fontSize: number): number {
  return Math.max(1, Math.ceil((emsOf(text) * fontSize) / (inner - padding)));
}

/** Cut where it would need more room than there is. The whole text stands on the board anyway. */
function clipped(text: string, ems: number): string {
  let room = ems;
  let kept = '';
  for (const { segment } of new Intl.Segmenter().segment(text)) {
    room -= emsOf(segment);
    if (room < 0) return `${kept.trimEnd()}…`;
    kept += segment;
  }
  return text;
}
