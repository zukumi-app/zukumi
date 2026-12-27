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
import { isTitleOf } from './kanban.ts';

export interface Lane extends Ranked {
  /** Across the lane. */
  size: number;
}
export interface LanesProps extends BaseProps {
  direction: 'rows' | 'columns';
  /** Along the lanes, the same for all of them. */
  length: number;
  [lane: `lanes/${string}`]: Lane | null;
}

const schema = z.strictObject({
  ...baseShape,
  direction: z.enum(['rows', 'columns']),
  length: lengthSchema,
});
const collections = {
  lanes: { entry: z.strictObject({ ...rankedShape, size: lengthSchema }), most: 20 },
};
const complete = withEntries(schema, collections) as z.ZodType<LanesProps>;
const stored = withStoredEntries(schema, collections) as z.ZodType<LanesProps>;

/** Starting size of a new lane. */
export const laneSize = 200;
/** Along the lane, where its title stands. */
export const laneTitleRoom = { rows: 180, columns: 60 } as const;

/** Its text is the title. Lanes have one each: `title/<lane>`. */
export const lanes: KindDefinition<LanesProps> = {
  schema: complete,
  createSchema: completing(complete, baseDefaults),
  changeSchema: withEntries(schema.exactPartial(), collections),
  storedSchema: completing(stored, baseDefaults),
  added: baseDefaults,
  ...plainKind,
  collections,
  acceptsField: (props, field) => field === 'text' || isTitleOf(props, 'lanes', field),
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: 'any' },
  defaults: () => ({ ...baseDefaults, direction: 'rows', length: 960 }),
  size: (props) => {
    const across = lanesOf(props).reduce((sum, { value }) => sum + value.size, 0);
    return props.direction === 'rows'
      ? { width: props.length, height: across }
      : { width: across, height: props.length };
  },
};

export function lanesOf(props: LanesProps): { id: Id; value: Lane }[] {
  return entriesOf(props, 'lanes') as { id: Id; value: Lane }[];
}
