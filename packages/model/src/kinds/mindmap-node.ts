import { z } from 'zod';
import { idSchema } from '../base.ts';
import { inkColors } from '../colors.ts';
import { orderBetween } from '../order.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  lengthSchema,
  parentReference,
  plainKind,
  rankedShape,
  type KindDefinition,
  type ReferenceDefinition,
} from './definition.ts';

/** Room around the text of a topic, and what it needs even without one. */
export const mindmapTopic = {
  padding: { x: 16, y: 10 },
  leastText: 40,
  leastHeight: 44,
} as const;

const schema = z.strictObject({
  ...baseShape,
  ...rankedShape,
  /** The topic it belongs to. Only a topic without one has a place of its own. */
  branch: idSchema.nullable(),
  /** Only counts right next to the root. Everything further out follows its branch. */
  side: z.enum(['left', 'right']),
  collapsed: z.boolean(),
  color: z.enum(inkColors),
  /** Of its text, measured while writing. */
  width: lengthSchema,
});

export type MindmapNodeProps = z.infer<typeof schema>;

const branchReference: ReferenceDefinition = {
  property: 'branch',
  acyclic: true,
  targetOf: (value) => (typeof value === 'string' ? value : null),
  accepts: (target, kind) => target.kind === kind,
  redirected: (_value, target) => target,
  detached: () => null,
};

export const mindmapNode: KindDefinition<MindmapNodeProps> = {
  schema,
  createSchema: completing(schema, baseDefaults),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.loose(), baseDefaults),
  added: baseDefaults,
  ...plainKind,
  references: [parentReference, branchReference],
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: [] },
  defaults: () => ({
    ...baseDefaults,
    branch: null,
    rank: orderBetween(null, null),
    side: 'right',
    collapsed: false,
    color: 'ink',
    width: 120,
  }),
  size: ({ width }) => ({ width: width + 2 * mindmapTopic.padding.x, height: 'content' }),
};
