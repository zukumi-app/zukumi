import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { idSchema, lineSchema, type Id } from '../base.ts';
import { anyPaperSchema, type AnyPaper } from '../colors.ts';
import { limits } from '../limits.ts';
import { assigneeEntries, type AssignedProps } from './assignees.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  orderSchema,
  plainKind,
  turnableShape,
  withEntries,
  withStoredEntries,
  type BaseProps,
  type KindDefinition,
} from './definition.ts';

const { note: normal, noteWide: wide } = tokens.components;
const sizes = { normal, wide } as const;

export const noteScale = { min: 0.3, max: 4 } as const;
/** Notes fit their text up to this font size, at scale 1. */
export const mostNoteFontSize = 72;
/** Scales a note snaps to. */
export const noteScaleSteps = { S: 0.7, M: 1, L: 1.4 } as const;

export interface NoteProps extends BaseProps, AssignedProps {
  rotation: number;
  format: 'normal' | 'wide';
  scale: number;
  color: AnyPaper;
  author: Id | null;
  /** Came from a file, so nobody here is the author. */
  imported?: true;
  /** Greatest font size at scale 1, to give several notes the same one. */
  fontSizeLimit: number | null;
  /** Place in a stack, the lowest on top. Only counts while a stack holds the note. */
  rank: string | null;
  /** The pad it was taken from, so that nobody takes one from the pad of somebody else. */
  pad: Id | null;
  [label: `labels/${string}`]: string | null;
}

const schema = z.strictObject({
  ...baseShape,
  ...turnableShape,
  format: z.enum(['normal', 'wide']),
  scale: z.number().min(noteScale.min).max(noteScale.max),
  color: anyPaperSchema,
  author: idSchema.nullable(),
  imported: z.literal(true).exactOptional(),
  fontSizeLimit: z.number().min(1).max(400).nullable(),
  assignee: idSchema.nullable(),
  rank: orderSchema.nullable(),
  pad: idSchema.nullable(),
});
const changeable = schema.omit({ author: true, imported: true });
const collections = {
  labels: { entry: lineSchema(limits.labelCharacters).min(1), most: 10 },
  ...assigneeEntries,
};
const complete: z.ZodType<NoteProps> = withEntries(schema, collections);
const stored: z.ZodType<NoteProps> = withStoredEntries(schema, collections);
const added = {
  ...baseDefaults,
  rotation: 0,
  fontSizeLimit: null,
  assignee: null,
  rank: null,
  pad: null,
};

/** Stands in for the author of a note from a file. No account can have it as its id. */
export const importedAuthor = 'import';

/** Whose name belongs to the note: an account, the file it came from, or nobody. */
export function noteAuthorOf({
  author,
  imported,
}: Pick<NoteProps, 'author' | 'imported'>): Id | null {
  return author ?? (imported === true ? importedAuthor : null);
}

/** Choices the note tool remembers. */
export const noteToolSchema = schema.pick({ format: true, scale: true, color: true });

export const note: KindDefinition<NoteProps> = {
  schema: complete,
  createSchema: completing(withEntries(changeable, collections), added),
  changeSchema: withEntries(changeable.omit({ pad: true }).exactPartial(), collections),
  storedSchema: completing(stored, added),
  added,
  ...plainKind,
  collections,
  serverProps: ['author', 'imported'],
  fixedProps: ['pad'],
  abilities: { turnsAround: 'center', resizes: 'proportional', connectable: true, holds: [] },
  defaults: () => ({ ...added, format: 'normal', scale: 1, color: 'straw', author: null }),
  size: ({ format, scale }) => ({
    width: sizes[format].width * scale,
    height: sizes[format].height * scale,
  }),
};

/** Scale from the height, and the format with the closer ratio. */
export function noteSizeNear(width: number, height: number): Pick<NoteProps, 'format' | 'scale'> {
  const [toNormal, toWide] = [normal, wide].map((size) =>
    Math.abs(width / height - size.width / size.height),
  );
  return {
    format: Number(toWide) < Number(toNormal) ? 'wide' : 'normal',
    scale: Math.min(noteScale.max, Math.max(noteScale.min, height / normal.height)),
  };
}

/** Properties to set for another format. Height and centre stay. */
export function changeNoteFormat(
  props: NoteProps,
  format: NoteProps['format'],
): Pick<NoteProps, 'format' | 'x'> {
  const gained = note.size({ ...props, format }).width - note.size(props).width;
  return { format, x: props.x - gained / 2 };
}
