import { z } from 'zod';

/** How much of the interface a person sees. It never decides what somebody may do. */
export const levels = ['simple', 'advanced', 'expert'] as const;
export type Level = (typeof levels)[number];

export const sections = [
  'general',
  'overview',
  'accessibility',
  'toolbar',
  'board',
  'input',
  'notifications',
] as const;
export type Section = (typeof sections)[number];

interface Placement {
  /** Shown from this level on. */
  readonly level: Level;
  readonly section: Section;
}

interface Toggle extends Placement {
  readonly control: 'switch';
  readonly schema: z.ZodBoolean;
  readonly initial: boolean;
}

interface Choice<Values extends readonly [string, ...string[]]> extends Placement {
  readonly control: 'choice';
  readonly schema: z.ZodEnum<z.util.ToEnum<Values[number]>>;
  readonly values: Values;
  readonly initial: Values[number];
}

interface Amount extends Placement {
  readonly control: 'number';
  readonly schema: z.ZodInt;
  readonly min: number;
  readonly max: number;
  readonly initial: number;
}

export function toggle(placement: Placement, initial: boolean): Toggle {
  return { ...placement, control: 'switch', schema: z.boolean(), initial };
}

export function choice<const Values extends readonly [string, ...string[]]>(
  placement: Placement,
  values: Values,
  initial: Values[number],
): Choice<Values> {
  return { ...placement, control: 'choice', schema: z.enum(values), values, initial };
}

export function amount(
  placement: Placement,
  range: { min: number; max: number },
  initial: number,
): Amount {
  const schema = z.int().min(range.min).max(range.max);
  return { ...placement, control: 'number', schema, ...range, initial } as const;
}
