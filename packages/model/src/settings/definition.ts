import { z } from 'zod';

/** How much of the interface a person sees. It never decides what somebody may do. */
export const levels = ['simple', 'advanced', 'expert'] as const;
export type Level = (typeof levels)[number];

export const sections = ['general', 'toolbar', 'board', 'input', 'notifications'] as const;
export type Section = (typeof sections)[number];

interface Placement {
  /** Shown from this level on. */
  readonly level: Level;
  readonly section: Section;
}

export function toggle(placement: Placement, initial: boolean) {
  return { ...placement, control: 'switch', schema: z.boolean(), initial } as const;
}

export function choice<const Values extends readonly [string, ...string[]]>(
  placement: Placement,
  values: Values,
  initial: Values[number],
) {
  return { ...placement, control: 'choice', schema: z.enum(values), values, initial } as const;
}

export function amount(placement: Placement, range: { min: number; max: number }, initial: number) {
  const schema = z.int().min(range.min).max(range.max);
  return { ...placement, control: 'number', schema, ...range, initial } as const;
}
