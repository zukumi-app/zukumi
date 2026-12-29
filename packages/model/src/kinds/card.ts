import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { idSchema, lineSchema, type Id } from '../base.ts';
import { paperColors, type PaperColor } from '../colors.ts';
import { limits } from '../limits.ts';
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

/** Place of a card on a kanban board. */
export interface CardSlot extends Ranked {
  column: Id;
}
export interface CardProps extends BaseProps {
  width: number;
  density: Density;
  color: PaperColor;
  /** Day as YYYY-MM-DD. */
  due: string | null;
  assignee: Id | null;
  done: boolean;
  /** Only counts while a kanban board holds the card. */
  slot: CardSlot | null;
  [label: `labels/${string}`]: string | null;
}

const schema = z.strictObject({
  ...baseShape,
  width: lengthSchema,
  density: densitySchema,
  color: z.enum(paperColors),
  due: z.iso.date().nullable(),
  assignee: idSchema.nullable(),
  done: z.boolean(),
  slot: z.strictObject({ ...rankedShape, column: idSchema }).nullable(),
});
const collections = {
  labels: { entry: lineSchema(limits.labelCharacters).min(1), most: 10 },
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
