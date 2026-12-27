import { z } from 'zod';
import {
  baseDefaults,
  baseShape,
  completing,
  plainKind,
  type BaseProps,
  type KindDefinition,
} from './definition.ts';
import { note, noteToolSchema } from './note.ts';

const schema = z.strictObject({ ...baseShape, ...noteToolSchema.shape });

export type HiddenSheetProps = z.infer<typeof schema>;

const baseProps = Object.keys(baseShape) as (keyof BaseProps)[];

/**
 * Stands on the board for a note nobody else may read yet. It has exactly what everybody may know.
 * Only the server creates and changes it.
 */
export const hiddenSheet: KindDefinition<HiddenSheetProps> = {
  schema,
  createSchema: z.never(),
  changeSchema: z.never(),
  storedSchema: completing(schema.loose(), baseDefaults),
  added: baseDefaults,
  ...plainKind,
  serverProps: [...baseProps, 'format', 'scale', 'color'],
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: null, resizes: 'none', connectable: false, holds: [] },
  // Locked, so that nobody takes it along with other objects.
  defaults: () => ({ ...baseDefaults, locked: true, format: 'normal', scale: 1, color: 'straw' }),
  size: (props) => note.size({ ...note.defaults(), ...props }),
};
