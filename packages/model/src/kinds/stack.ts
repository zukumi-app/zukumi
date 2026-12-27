import { z } from 'zod';
import { paperColors } from '../colors.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  plainKind,
  type KindDefinition,
} from './definition.ts';
import { note, noteScale } from './note.ts';

/** How far the lower notes can be seen below the top one, at scale 1. */
export const stackThickness = 8;

const schema = z.strictObject({
  ...baseShape,
  /** All notes in the stack are shown in this format and scale. Their own ones stay as they are. */
  format: z.enum(['normal', 'wide']),
  scale: z.number().min(noteScale.min).max(noteScale.max),
  /** Of the place that is left when all notes are gone. */
  color: z.enum(paperColors),
  /** Closed it only shows the top note. Open all of them lie next to each other. */
  fan: z.enum(['closed', 'open']),
});

export type StackProps = z.infer<typeof schema>;

export const stack: KindDefinition<StackProps> = {
  schema,
  createSchema: completing(schema, baseDefaults),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.loose(), baseDefaults),
  added: baseDefaults,
  ...plainKind,
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: ['note'] },
  defaults: () => ({
    ...baseDefaults,
    format: 'normal',
    scale: 1,
    color: 'straw',
    fan: 'closed',
  }),
  size: ({ format, scale }) => {
    const { width, height } = note.size({
      ...note.defaults(),
      x: 0,
      y: 0,
      order: '',
      format,
      scale,
    });
    return { width, height: Number(height) + stackThickness * scale };
  },
};
