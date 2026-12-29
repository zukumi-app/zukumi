import { z } from 'zod';
import { boardObjectSchema } from './objects.ts';

/** What a built-in template is for, in the order in which the groups are shown. */
export const templateGroups = [
  'retrospectives',
  'ideas',
  'planning',
  'meetings',
  'processes',
  'team',
  'product',
  'strategy',
  'personal',
  'teaching',
] as const;
export type TemplateGroup = (typeof templateGroups)[number];

export const spanSchema = z.object({ from: z.int().min(1), to: z.int().min(1) });

/** The template in small: areas and lines of one colour each, from bottom to top. */
const templatePictureSchema = z.object({
  width: z.number(),
  height: z.number(),
  layers: z.array(
    z.object({
      /** Name of a colour token. */
      color: z.string(),
      isLine: z.boolean(),
      /** Path of an SVG. */
      path: z.string(),
    }),
  ),
});

/** A built-in template without its content, so that a long list stays light. */
const templateOfferSchema = z.object({
  key: z.string().min(1),
  group: z.enum(templateGroups),
  name: z.string().min(1),
  purpose: z.string().min(1),
  /** Other names people may search for. */
  words: z.string(),
  minutes: spanSchema,
  people: spanSchema,
  picture: templatePictureSchema,
});
export type TemplateOffer = z.infer<typeof templateOfferSchema>;

export const templateOffersSchema = z.object({ templates: z.array(templateOfferSchema) });

/** Everything a template puts on a board, for whoever wants to see it before. */
export const templatePreviewSchema = z.object({ objects: z.array(boardObjectSchema) });
