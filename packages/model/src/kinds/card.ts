import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { idSchema, lineSchema, type Id } from '../base.ts';
import { anyPaperSchema, type AnyPaper } from '../colors.ts';
import { limits } from '../limits.ts';
import { assigneeEntries, type AssignedProps } from './assignees.ts';
import { densitySchema, silentDensity, storedDensity, type Density } from './density.ts';
import type { NoteProps } from './note.ts';
import {
  baseDefaults,
  baseShape,
  compareText,
  completing,
  lengthSchema,
  plainKind,
  rankedShape,
  withEntries,
  withStoredEntries,
  type BaseProps,
  type KindDefinition,
  type Ranked,
} from './definition.ts';

/** Sizes of the letters in the title and in the description. */
export const cardLetters = {
  compact: { text: 16, description: 14 },
  regular: { text: 26, description: 20 },
} as const;

/** Place of a card on a kanban board. */
export interface CardSlot extends Ranked {
  column: Id;
}
export interface CardProps extends BaseProps, AssignedProps {
  width: number;
  density: Density;
  color: AnyPaper;
  /** Day as YYYY-MM-DD. */
  due: string | null;
  done: boolean;
  /** Only counts while a kanban board holds the card. */
  slot: CardSlot | null;
  [label: `labels/${string}`]: string | null;
}

const schema = z.strictObject({
  ...baseShape,
  width: lengthSchema,
  density: densitySchema,
  color: anyPaperSchema,
  due: z.iso.date().nullable(),
  assignee: idSchema.nullable(),
  done: z.boolean(),
  slot: z.strictObject({ ...rankedShape, column: idSchema }).nullable(),
});
const collections = {
  labels: { entry: lineSchema(limits.labelCharacters).min(1), most: 10 },
  ...assigneeEntries,
};
const complete: z.ZodType<CardProps> = withEntries(schema, collections);
const stored: z.ZodType<CardProps> = withStoredEntries(schema.extend(storedDensity), collections);

const added = { ...baseDefaults, ...silentDensity };

/** Choices the card tool remembers. */
export const cardToolSchema = schema.pick({ color: true });

/** Its text is the title. */
export const card: KindDefinition<CardProps> = {
  schema: complete,
  createSchema: completing(complete, added),
  changeSchema: withEntries(schema.exactPartial(), collections),
  storedSchema: completing(stored, added),
  added,
  ...plainKind,
  collections,
  textFields: ['text', 'description'],
  acceptsField: (_props, field) => field === 'text' || field === 'description',
  abilities: { turnsAround: null, resizes: 'width', connectable: true, holds: [] },
  defaults: () => ({
    ...added,
    density: 'regular',
    width: tokens.boardObjects.card.width,
    color: 'white',
    due: null,
    assignee: null,
    done: false,
    slot: null,
  }),
  size: ({ width }) => ({ width, height: 'content' }),
};

/** In alphabetical order, so that everybody sees the same. */
export function labelsOf(props: CardProps | NoteProps): { id: Id; value: string }[] {
  return Object.entries(props)
    .flatMap(([name, value]: [string, unknown]) => {
      const [collection, id] = name.split('/');
      const isLabel = collection === 'labels' && id !== undefined && typeof value === 'string';
      return isLabel ? [{ id, value }] : [];
    })
    .sort((a, b) => {
      const byText = compareText(a.value, b.value);
      return byText === 0 ? compareText(a.id, b.id) : byText;
    });
}
