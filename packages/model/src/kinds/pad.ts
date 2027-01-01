import { tokens } from '@zukumi/design';
import { z } from 'zod';
import { idSchema } from '../base.ts';
import { limits } from '../limits.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  plainKind,
  type KindDefinition,
} from './definition.ts';
import { note, noteToolSchema } from './note.ts';

/** Visible edge of the sheets below the topmost one, at scale 1. */
export const padThickness = tokens.boardObjects.pad.thickness;

const schema = z.strictObject({
  ...baseShape,
  /** What a note taken from it looks like. */
  ...noteToolSchema.shape,
  /** Limits nobody. Stays readable for boards and tabs that have it. */
  limit: z.int().min(1).max(limits.notesPerPad).nullable(),
  /** Only this person takes notes from it, `null` for everybody. */
  assignee: idSchema.nullable(),
});
export type PadProps = z.infer<typeof schema>;

export const pad: KindDefinition<PadProps> = {
  schema,
  createSchema: completing(schema, baseDefaults),
  changeSchema: schema.exactPartial(),
  storedSchema: completing(schema.loose(), baseDefaults),
  added: baseDefaults,
  ...plainKind,
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: null, resizes: 'none', connectable: false, holds: [] },
  defaults: () => ({
    ...baseDefaults,
    format: 'normal',
    scale: 1,
    color: 'straw',
    limit: null,
    assignee: null,
  }),
  size: ({ format, scale }) => {
    const { width, height } = note.size({
      ...note.defaults(),
      format,
      scale,
      x: 0,
      y: 0,
      order: '',
    });
    return { width, height: Number(height) + padThickness * scale };
  },
};
