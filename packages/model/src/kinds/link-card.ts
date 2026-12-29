import { z } from 'zod';
import { lineSchema } from '../base.ts';
import { limits } from '../limits.ts';
import { linkSchema, storedLinkSchema } from '../links.ts';
import { densitySchema, silentDensity, storedDensity } from './density.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  plainKind,
  type KindDefinition,
} from './definition.ts';

const schema = z.strictObject({
  ...baseShape,
  density: densitySchema,
  url: linkSchema,
  /** Empty if nobody has given it one. Then the address stands for it. */
  title: lineSchema(limits.linkTitleCharacters),
});

export type LinkCardProps = z.infer<typeof schema>;

const added = { ...baseDefaults, ...silentDensity };
const sizes = {
  compact: { width: 280, height: 88 },
  regular: { width: 420, height: 128 },
} as const;

export const linkCard: KindDefinition<LinkCardProps> = {
  schema,
  createSchema: completing(schema, added),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(
    schema.extend({ ...storedDensity, url: storedLinkSchema }).loose(),
    added,
  ),
  added,
  ...plainKind,
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: [] },
  defaults: () => ({
    ...added,
    density: 'regular',
    url: 'https://example.com/',
    title: '',
  }),
  size: ({ density }) => ({ ...sizes[density] }),
};
