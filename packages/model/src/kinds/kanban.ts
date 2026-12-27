import { z } from 'zod';
import { type Id } from '../base.ts';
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
  height: number;
  [column: `columns/${string}`]: KanbanColumn | null;
}

const schema = z.strictObject({ ...baseShape, height: lengthSchema });
const collections = {
  columns: { entry: z.strictObject({ ...rankedShape, width: lengthSchema }), most: 20 },
};
const complete = withEntries(schema, collections) as z.ZodType<KanbanProps>;
const stored = withStoredEntries(schema, collections) as z.ZodType<KanbanProps>;

/** Starting width of a new column and the space around every column. */
export const kanbanColumn = { width: 264, gap: 12 } as const;
/** Leaves room for a few words on a card. */
export const leastKanbanColumn = 160;

/** Its text is the title. Columns have one each: `title/<column>`. */
export const kanban: KindDefinition<KanbanProps> = {
  schema: complete,
  createSchema: completing(complete, baseDefaults),
  changeSchema: withEntries(schema.exactPartial(), collections),
  storedSchema: completing(stored, baseDefaults),
  added: baseDefaults,
  ...plainKind,
  collections,
  acceptsField: (props, field) => field === 'text' || isTitleOf(props, 'columns', field),
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: ['card'] },
  defaults: () => ({ ...baseDefaults, height: 480 }),
  size: (props) => ({
    width: kanbanColumnsOf(props).reduce<number>(
      (sum, { value }) => sum + value.width + kanbanColumn.gap,
      kanbanColumn.gap,
    ),
    height: props.height,
  }),
};

/** Name of the text above a column. */
export function columnTitleField(column: Id): string {
  return `title/${column}`;
}

/** From left to right. */
export function kanbanColumnsOf(props: KanbanProps): { id: Id; value: KanbanColumn }[] {
  return entriesOf(props, 'columns') as { id: Id; value: KanbanColumn }[];
}

/** Whether the field is the title of an entry that is there. */
export function isTitleOf(props: object, collection: string, field: string): boolean {
  const [area, id, ...rest] = field.split('/');
  const values: Readonly<Record<string, unknown>> = { ...props };
  return area === 'title' && rest.length === 0 && Boolean(values[`${collection}/${id ?? ''}`]);
}
