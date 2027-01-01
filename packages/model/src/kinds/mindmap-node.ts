import { z } from 'zod';
import { idSchema } from '../base.ts';
import { anyInkSchema } from '../colors.ts';
import { orderBetween } from '../order.ts';
import { plainText } from '../rich-text.ts';
import { densitySchema, silentDensity, storedDensity } from './density.ts';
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

/** Letters of a topic, the room around them, and what it needs even without any. */
export const mindmapTopic = {
  compact: { fontSize: 16, padding: { x: 16, y: 10 }, leastText: 40, leastHeight: 44 },
  regular: { fontSize: 26, padding: { x: 16, y: 14 }, leastText: 64, leastHeight: 62 },
} as const;

const schema = z.strictObject({
  ...baseShape,
  ...rankedShape,
  density: densitySchema,
  /** The topic it belongs to. Only a topic without one has a place of its own. */
  branch: idSchema.nullable(),
  /** Only counts right next to the root. Everything further out follows its branch. */
  side: z.enum(['left', 'right']),
  collapsed: z.boolean(),
  color: anyInkSchema,
  /** Of its text, measured while writing. */
  width: lengthSchema,
});

export type MindmapNodeProps = z.infer<typeof schema>;

const added = { ...baseDefaults, ...silentDensity };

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
  createSchema: completing(schema, added),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.extend(storedDensity).loose(), added),
  added,
  ...plainKind,
  references: [parentReference, branchReference],
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: [] },
  defaults: () => ({
    ...added,
    density: 'regular',
    branch: null,
    rank: orderBetween(null, null),
    side: 'right',
    collapsed: false,
    color: 'ink',
    width: 184,
  }),
  size: ({ density, width }, texts) => {
    const { padding, leastText } = mindmapTopic[density];
    const text = texts?.['text'];
    const isEmpty = text !== undefined && plainText(text.content) === '';
    return { width: Math.max(leastText, isEmpty ? 0 : width) + 2 * padding.x, height: 'content' };
  },
};
