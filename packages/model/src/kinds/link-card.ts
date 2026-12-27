import { z } from 'zod';
import { lineSchema } from '../base.ts';
import { limits } from '../limits.ts';
import { linkSchema, storedLinkSchema } from '../links.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  plainKind,
  type KindDefinition,
} from './definition.ts';

const schema = z.strictObject({
  ...baseShape,
  url: linkSchema,
  /** Empty if nobody has given it one. Then the address stands for it. */
  title: lineSchema(limits.linkTitleCharacters),
});

export type LinkCardProps = z.infer<typeof schema>;

const size = { width: 280, height: 88 } as const;

export const linkCard: KindDefinition<LinkCardProps> = {
  schema,
  createSchema: completing(schema, baseDefaults),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.extend({ url: storedLinkSchema }).loose(), baseDefaults),
  added: baseDefaults,
  ...plainKind,
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: [] },
  defaults: () => ({ ...baseDefaults, url: 'https://example.com/', title: '' }),
  size: () => ({ ...size }),
};
