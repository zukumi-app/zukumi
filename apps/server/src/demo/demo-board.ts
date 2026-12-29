import { randomUUID } from 'node:crypto';
import {
  emptyTextField,
  kinds,
  limits,
  orderBetween,
  paperColors,
  without,
  type BaseProps,
  type CreateOperation,
  type Id,
  type Language,
  type Operation,
} from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { z } from 'zod';
import { readContent } from '../content.ts';

const contentSchema = z.strictObject({
  name: z.string().min(1).max(limits.boardNameCharacters),
  title: z.string(),
  introduction: z.string(),
  steps: z.array(z.string()),
  columns: z.array(
    z.strictObject({
      title: z.string(),
      color: z.enum(paperColors),
      /** Written by a demo person, given with their key. */
      notes: z.array(z.strictObject({ by: z.string(), text: z.string() })),
    }),
  ),
});
type DemoBoardContent = z.infer<typeof contentSchema>;

/** Languages with boards to try, few enough to keep the overview clear. */
export const demoLanguages: readonly Language[] = ['en', 'de'];

export function demoBoard(language: Language): DemoBoardContent {
  return contentSchema.parse(readContent(language, 'demo-board'));
}

const gap = 20;
const notesPerRow = 2;
const columnGap = 60;
const rows = { title: 0, introduction: 70, steps: 140, columnTitles: 290, notes: 340 } as const;

const note = without(kinds.note.defaults(), 'author');
const { width: noteWidth } = kinds.note.size({ ...kinds.note.defaults(), x: 0, y: 0, order: '' });
const columnWidth = notesPerRow * noteWidth + gap;

const stepLook = { height: 96, fill: 'mist', stroke: 'none' } as const;

type Place = Pick<BaseProps, 'x' | 'y' | 'order'>;

export interface DemoStep {
  /** Key of the demo person who does it. */
  readonly by: string;
  readonly operations: readonly Operation[];
}

/** One step per object, from the bottom layer to the top one. */
export function demoSteps(content: DemoBoardContent, editor: string): DemoStep[] {
  const boardWidth = content.columns.length * (columnWidth + columnGap) - columnGap;
  const stepWidth = (boardWidth + gap) / content.steps.length - gap;
  let order: string | null = null;
  const place = (x: number, y: number): Place => {
    order = orderBetween(order, null);
    return { x, y, order };
  };
  const heading = (text: string, at: Place, fontSize: number, width: number): DemoStep =>
    write(editor, text, (object) => ({
      op: 'create',
      object,
      kind: 'text',
      props: { ...kinds.text.defaults(), ...at, fontSize, width, sizing: 'fixed' },
    }));

  return [
    heading(content.title, place(0, rows.title), 40, boardWidth),
    heading(content.introduction, place(0, rows.introduction), 24, boardWidth),
    ...content.steps.map((text, index) =>
      write(editor, text, (object) => ({
        op: 'create',
        object,
        kind: 'shape',
        props: {
          ...kinds.shape.defaults(),
          ...place(index * (stepWidth + gap), rows.steps),
          ...stepLook,
          width: stepWidth,
        },
      })),
    ),
    ...content.columns.flatMap(({ title, color, notes }, column) => {
      const left = column * (columnWidth + columnGap);
      return [
        heading(title, place(left, rows.columnTitles), 24, columnWidth),
        ...notes.map(({ by, text }, index) => {
          const x = left + (index % notesPerRow) * (noteWidth + gap);
          const y = rows.notes + Math.floor(index / notesPerRow) * (noteWidth + gap);
          return write(by, text, (object) => ({
            op: 'create',
            object,
            kind: 'note',
            props: { ...note, ...place(x, y), color },
          }));
        }),
      ];
    }),
  ];
}

function write(by: string, text: string, create: (id: Id) => CreateOperation): DemoStep {
  const id = randomUUID();
  const update = textUpdateFrom(
    { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    emptyTextField(id),
  );
  return {
    by,
    operations: [create(id), { op: 'text', object: id, field: 'text', generation: id, update }],
  };
}
