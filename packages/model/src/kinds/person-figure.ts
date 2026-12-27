import { z } from 'zod';
import { idSchema } from '../base.ts';
import {
  baseDefaults,
  baseShape,
  completing,
  plainKind,
  type KindDefinition,
} from './definition.ts';

const schema = z.strictObject({
  ...baseShape,
  /** Stays after the account is gone. Then the page has no name for it any more. */
  person: idSchema,
});

export type PersonFigureProps = z.infer<typeof schema>;

/** Stands for a person nobody has chosen yet. */
const nobody = '00000000-0000-4000-8000-000000000000';

/** Below the figure: a line for the name and one for whether the person is here. */
export const figureLabel = { distance: 4, width: 160, height: 48 } as const;

/** Stands for a person. A board has at most one of each, and it gives them no rights. */
export const personFigure: KindDefinition<PersonFigureProps> = {
  schema,
  createSchema: completing(schema, baseDefaults),
  changeSchema: schema.omit({ person: true }).exactPartial(),
  storedSchema: completing(schema.loose(), baseDefaults),
  added: baseDefaults,
  ...plainKind,
  fixedProps: ['person'],
  textFields: [],
  acceptsField: () => false,
  abilities: { turnsAround: null, resizes: 'none', connectable: true, holds: [] },
  defaults: () => ({ ...baseDefaults, person: nobody }),
  size: () => ({ width: 72, height: 96 }),
};
