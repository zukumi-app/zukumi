import { z } from 'zod';
import type { Id } from '../base.ts';
import { densitySchema, silentDensity, storedDensity, type Density } from './density.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  entriesOf,
  lengthSchema,
  plainKind,
  rankedShape,
  withEntries,
  withStoredEntries,
  type BaseProps,
  type KindDefinition,
  type Ranked,
} from './definition.ts';

export interface KanbanColumn extends Ranked {
  width: number;
}
export interface KanbanProps extends BaseProps {
  density: Density;
  height: number;
  [column: `columns/${string}`]: KanbanColumn | null;
}

const schema = z.strictObject({ ...baseShape, density: densitySchema, height: lengthSchema });
const collections = {
  columns: { entry: z.strictObject({ ...rankedShape, width: lengthSchema }), most: 20 },
};
const complete: z.ZodType<KanbanProps> = withEntries(schema, collections);
const stored: z.ZodType<KanbanProps> = withStoredEntries(schema.extend(storedDensity), collections);

const added = { ...baseDefaults, ...silentDensity };

/** Starting width of a new column and the space around every column. */
export const kanbanColumn = {
  compact: { width: 264, gap: 12 },
  regular: { width: 360, gap: 16 },
} as const;
/** Leaves room for a few words on a card. */
export const leastKanbanColumn = 160;

/** Its text is the title. Columns have one each: `title/<column>`. */
export const kanban: KindDefinition<KanbanProps> = {
  schema: complete,
  createSchema: completing(complete, added),
  changeSchema: withEntries(schema.exactPartial(), collections),
  storedSchema: completing(stored, added),
  added,
  ...plainKind,
  collections,
  acceptsField: (props, field) => field === 'text' || isTitleOf(props, 'columns', field),
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: ['card'] },
  defaults: () => ({ ...added, density: 'regular', height: 620 }),
  size: (props) => {
    const { gap } = kanbanColumn[props.density];
    const width = kanbanColumnsOf(props).reduce<number>(
      (sum, { value }) => sum + value.width + gap,
      gap,
    );
    return { width, height: props.height };
  },
};

/** Name of the text above a column. */
export function columnTitleField(column: Id): string {
  return `title/${column}`;
}

/** From the first to the last. The language of the board decides where the first one stands. */
export function kanbanColumnsOf(props: KanbanProps): { id: Id; value: KanbanColumn }[] {
  return entriesOf(props, 'columns');
}

/** Whether the field is the title of an entry that is there. */
export function isTitleOf(props: object, collection: string, field: string): boolean {
  const [area, id, ...rest] = field.split('/');
  const values: Readonly<Record<string, unknown>> = { ...props };
  return area === 'title' && rest.length === 0 && Boolean(values[`${collection}/${id ?? ''}`]);
}
