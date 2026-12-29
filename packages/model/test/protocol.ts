import { createHash } from 'node:crypto';
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import * as board from '../src/index.ts';
import * as service from '../src/service.ts';
import { compareText } from '../src/kinds/definition.ts';

const model = { ...board, ...service };
const webApp = `${import.meta.dirname}/../../../apps/web/app`;
/** Written once for each released version and never changed. */
const directory = `${import.meta.dirname}/recorded`;

type Json = z.core.util.JSONType;
type Schema = Readonly<Record<string, Json>>;

/** What tabs of a released version send and understand. */
export interface Protocol {
  readonly version: number;
  /** Messages of the live connection and everything else the model describes, by name. */
  readonly schemas: Readonly<Record<string, Schema>>;
  /** Names of those a tab reads. A strict one refuses even an additional property. */
  readonly replies: readonly string[];
}

export function currentProtocol(): Protocol {
  const schemas: Record<string, Schema> = {};
  for (const [name, value] of Object.entries(model)) {
    if (!(value instanceof z.ZodType)) continue;
    if (value === model.serverMessageSchema || value === model.clientMessageSchema) continue;
    schemas[name] = describe(value);
  }
  const directions = { server: model.serverMessageSchema, client: model.clientMessageSchema };
  for (const [side, { options }] of Object.entries(directions)) {
    for (const option of options) {
      for (const type of option.shape.type.values) schemas[`${side} ${type}`] = describe(option);
    }
  }
  const names = Object.keys(schemas);
  const read = requestedSchemas();
  return {
    version: model.PROTOCOL_VERSION,
    schemas,
    replies: names.filter((name) => name.startsWith('server ') || read.has(name)),
  };
}

/** Every answer goes through one function of the web app, which gets its schema by name. */
function requestedSchemas(): ReadonlySet<string> {
  const files = globSync(`${webApp}/**/*.{ts,vue}`).filter((path) => !path.endsWith('.test.ts'));
  const calls = files.flatMap((path) => [
    ...readFileSync(path, 'utf8').matchAll(/\b(?:request|tolerant)\(\s*(\w+Schema)\b/g),
  ]);
  return new Set(calls.flatMap(([, name]) => name ?? []));
}

function describe(schema: z.ZodType): Schema {
  // Checks in code cannot be written down. A change of them has to be found in a review.
  const written = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  return schemaIn(JSON.stringify(written));
}

/** The text comes from a schema that has just been written down. */
function schemaIn(text: string): Schema {
  return z.record(z.string(), z.json()).parse(JSON.parse(text));
}

/**
 * Lists changes that a tab of the recorded version could not cope with. Allowed are new schemas, which
 * includes new types of messages, and new properties that may be missing, unless the tab reads them
 * with a strict schema.
 */
export function findBreaks(recorded: Protocol, current: Protocol): string[] {
  return Object.entries(recorded.schemas).flatMap(([name, before]) => {
    const now = current.schemas[name];
    const isRead = recorded.replies.includes(name);
    return now === undefined ? [`${name} is gone`] : breaksBetween(before, now, name, isRead);
  });
}

function breaksBetween(before: Json, now: Json, path: string, isRead: boolean): string[] {
  if (Array.isArray(before) && Array.isArray(now) && before.length === now.length) {
    return before.flatMap((each, index) => breaksBetween(each, now[index] ?? null, path, isRead));
  }
  if (!isRecord(before) || !isRecord(now)) {
    return isDeepStrictEqual(before, now) ? [] : [`${path} has changed`];
  }
  return breaksInRecord(before, now, path, isRead);
}

function breaksInRecord(before: Schema, now: Schema, path: string, isRead: boolean): string[] {
  const { properties: propertiesBefore, required: requiredBefore, ...restBefore } = before;
  const { properties: propertiesNow, required: requiredNow, ...restNow } = now;
  const breaks = isDeepStrictEqual(listOf(requiredBefore), listOf(requiredNow))
    ? []
    : [`${path} requires other properties`];
  const old = isRecord(propertiesBefore) ? propertiesBefore : {};
  const fresh = isRecord(propertiesNow) ? propertiesNow : {};
  breaks.push(...breaksInProperties(old, fresh, path, isRead));
  if (isRead && restBefore['additionalProperties'] === false) {
    const added = Object.keys(fresh).filter((name) => !(name in old));
    breaks.push(...added.map((name) => `${path}.${name} is refused by old tabs`));
  }
  for (const key of new Set([...Object.keys(restBefore), ...Object.keys(restNow)])) {
    breaks.push(...breaksBetween(restBefore[key] ?? null, restNow[key] ?? null, path, isRead));
  }
  return [...new Set(breaks)];
}

function breaksInProperties(old: Schema, fresh: Schema, path: string, isRead: boolean): string[] {
  return Object.entries(old).flatMap(([name, property]) => {
    const next = fresh[name];
    return next === undefined
      ? [`${path}.${name} is gone`]
      : breaksBetween(property, next, `${path}.${name}`, isRead);
  });
}

export function isRecord(value: Json | undefined): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function listOf(value: Json | undefined): Json[] {
  if (!Array.isArray(value)) return [];
  return value.toSorted((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)));
}

/** The same schema is part of many messages, so each is written once and named by its checksum. */
const recordingSchema = z.object({
  version: z.number(),
  replies: z.array(z.string()),
  schemas: z.record(z.string(), z.string()),
  parts: z.record(z.string(), z.json()),
});
type Recording = z.infer<typeof recordingSchema>;

const reference = '#part';

export function pack({ version, replies, schemas }: Protocol): Recording {
  const parts: Record<string, Json> = {};
  const keep = (value: Schema | Json[]): string => {
    const packed = Array.isArray(value)
      ? value.map(replaced)
      : Object.fromEntries(Object.entries(value).map(([key, each]) => [key, replaced(each)]));
    const name = createHash('sha256').update(JSON.stringify(packed)).digest('hex').slice(0, 16);
    parts[name] = packed;
    return name;
  };
  const replaced = (value: Json): Json =>
    typeof value === 'object' && value !== null && JSON.stringify(value).length > 100
      ? { [reference]: keep(value) }
      : value;
  const names = Object.entries(schemas).map(([name, schema]) => [name, keep(schema)] as const);
  return { version, replies: [...replies], schemas: Object.fromEntries(names), parts };
}

export function unpack({ version, replies, schemas, parts }: Recording): Protocol {
  const restored = (value: Json): Json => {
    if (Array.isArray(value)) return value.map(restored);
    if (!isRecord(value)) return value;
    const name = value[reference];
    if (typeof name === 'string') return restored(parts[name] ?? null);
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, restored(each)]));
  };
  const entries = Object.entries(schemas).map(([name, part]) => {
    const schema = restored({ [reference]: part });
    if (!isRecord(schema)) throw new Error(`The recording has no schema for ${name}`);
    return [name, schema] as const;
  });
  return { version, replies, schemas: Object.fromEntries(entries) };
}

/** Every file there has been written by this module. */
function recordingIn(text: string): Recording {
  return recordingSchema.parse(JSON.parse(text));
}

/** The last released version. Tabs of the one before had their 24 hours long ago. */
export function lastRecorded(): Protocol | null {
  const [latest] = globSync(`${directory}/protocol-*.json`)
    .map((path) => recordingIn(readFileSync(path, 'utf8')))
    .toSorted((one, other) => other.version - one.version);
  return latest === undefined ? null : unpack(latest);
}

// Called directly, it records the version of today.
if (import.meta.main) {
  const current = currentProtocol();
  mkdirSync(directory, { recursive: true });
  const path = `${directory}/protocol-${String(current.version)}.json`;
  writeFileSync(path, `${JSON.stringify(pack(current), null, 2)}\n`, { flag: 'wx' });
}
