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

/** The line for the name below the circle. */
export const figureLabel = { distance: 4, width: 160, height: 24 } as const;

/** How far the name of a person reaches below the circle, 0 for everything else. */
export function roomForName(kind: string): number {
  return kind === 'person_figure' ? figureLabel.distance + figureLabel.height : 0;
}

/** Stands for a person, as often as somebody puts it on the board. It gives them no rights. */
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
  size: () => ({ width: 72, height: 72 }),
};
