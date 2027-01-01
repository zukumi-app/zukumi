import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { leanZod } from '../apps/web/build/lean-zod.ts';
import { bundleModule } from '../tests/e2e/bundle.ts';

interface Outcome {
  readonly success: boolean;
  readonly data?: unknown;
  readonly error?: { readonly issues: unknown };
}
interface Schema {
  safeParse: (value: unknown) => Outcome;
  toJSONSchema: () => unknown;
}

const isSchema = (value: unknown): value is Schema =>
  typeof value === 'object' && value !== null && 'safeParse' in value && 'toJSONSchema' in value;
const schemasOf = (offered: object): [string, Schema][] =>
  Object.entries(offered).filter((entry): entry is [string, Schema] => isSchema(entry[1]));

const id = '0197f3a0-0000-7000-8000-000000000001';
const values: readonly unknown[] = [
  null,
  '',
  'mira',
  ' '.repeat(3),
  '<b>',
  id,
  -1,
  0,
  1.5,
  1e12,
  true,
  [],
  [id, id],
  {},
  { name: 'Workshop', language: 'de' },
  { name: '', language: 'xx', more: 1 },
  { presentation: { frame: id } },
  { presentation: { frame: 'no id' }, brief: 5 },
  {
    steps: [
      { id, brief: '', frame: null, durationMs: 60_000, tools: null, activity: { type: 'show' } },
    ],
  },
  { type: 'text', text: 'Hello' },
  { text: 'x'.repeat(5_000) },
];

/**
 * What a schema makes of a value, in a form that can be compared between two builds: the judgement and
 * every detail of each finding, such as code and path. Only the sentence about it may differ.
 */
function outcomeOf(schema: Schema, value: unknown): string {
  const { success, data, error } = schema.safeParse(value);
  const findings = JSON.stringify(error?.issues, (key, detail: unknown) =>
    key === 'message' ? undefined : detail,
  );
  return JSON.stringify([success, data, findings]);
}

/** Both builds run in the same surroundings, so that only the build makes a difference. */
async function modelWith(plugins: Parameters<typeof bundleModule>[1]): Promise<object> {
  const parts = await Promise.all(
    ['index', 'service'].map(async (entry) => {
      const code = await bundleModule(`../../packages/model/src/${entry}.ts`, plugins);
      const surroundings = { URL, TextEncoder, TextDecoder, crypto };
      const part: unknown = runInNewContext(`${code};tested`, surroundings);
      if (typeof part !== 'object' || part === null) throw new Error('There is no model');
      return part;
    }),
  );
  return Object.fromEntries(parts.flatMap((part) => Object.entries(part)));
}

it(
  'Q-08: with the browser build of the model should check values exactly as before',
  { timeout: 30_000 },
  async () => {
    const [built, plain] = await Promise.all([
      modelWith([{ ...leanZod(), applyToEnvironment: () => true }]),
      modelWith([]),
    ]);
    const original = new Map(schemasOf(plain));

    const schemas = schemasOf(built);
    const differing = schemas.flatMap(([name, schema]) => {
      const other = original.get(name);
      return values
        .filter(
          (value) => other === undefined || outcomeOf(schema, value) !== outcomeOf(other, value),
        )
        .map((value) => `${name}: ${JSON.stringify(value).slice(0, 80)}`);
    });

    expect(schemas.length).toBeGreaterThan(50);
    expect(differing).toEqual([]);
    expect(() => schemas[0]?.[1].toJSONSchema()).toThrow('cannot describe schemas');
  },
);
