import { readFileSync } from 'node:fs';
import type { BrowserPlugin } from './browser-plugin.ts';

const parts = /[\\/]zod[\\/]v4[\\/]core[\\/](?:to-json-schema|json-schema-processors)\.js$/;
/** Called for every schema when it is made. What they return is only called by whoever wants the text. */
const prepares = new Set(['createToJSONSchemaMethod', 'createStandardJSONSchemaMethod']);

/** What answers questions about the limits of a schema, as it stands. */
function limitsIn(source: string): string {
  if (!source.includes('aggregateChecks')) return '';
  const start = source.indexOf('const narrowMin =');
  const end = source.indexOf('const formatMap =');
  if (start === -1 || end < start) throw new Error('This version of zod is built differently');
  return `import { BIGINT_FORMAT_RANGES, NUMBER_FORMAT_RANGES } from './util.js';
${source.slice(start, end)}`;
}

/** The same names without the code behind them. Whoever calls one hears that it is missing. */
export function placeholderFor(source: string): string {
  const limits = limitsIn(source);
  const names = [...source.matchAll(/^export (?:const|function) (\w+)/gm)]
    .map(([, name]) => name)
    .filter((name) => name !== 'aggregateChecks');
  if (names.length === 0) throw new Error('This version of zod is built differently');
  const missing = `const missing = () => {
    throw new Error('The browser build of this app cannot describe schemas as JSON Schema');
  };`;
  const exports = names.map((name = '') =>
    prepares.has(name)
      ? `export const ${name} = () => missing;`
      : `export const ${name} = missing;`,
  );
  return [limits, missing, ...exports].join('\n');
}

const sentences = /[\\/]zod[\\/]v4[\\/]locales[\\/]en\.js$/;
/** Nobody reads the sentences of the library. The app has texts of its own in every language. */
const noSentences = "export default () => ({ localeError: () => 'Invalid value' });";

const cycles = /[\\/]zod[\\/]v4[\\/]core[\\/]memoizer\.js$/;
/** Schemas work without one. It only matters to a schema that contains itself, and there is none. */
const noCycles = `export const memoizer = () => undefined;
export const isBackEdge = () => false;
export const isRecursiveSchema = () => {
  throw new Error('The browser build of this app cannot compile schemas');
};`;

/**
 * Leaves out of the browser build what zod brings along for others: describing schemas as JSON Schema,
 * its English sentences about invalid values, and following values that contain themselves. The app
 * asks for none of it, but every schema refers to it, so the bundler cannot tell. Judgements, codes, paths and limits do not change. Look at this again with
 * every update of zod: a name that is gone stops the build.
 */
export function leanZod(): BrowserPlugin & {
  readonly load: (id: string) => string | null;
} {
  return {
    name: 'lean-zod',
    enforce: 'pre',
    applyToEnvironment: ({ name }) => name === 'client',
    load: (id) => {
      if (sentences.test(id)) return noSentences;
      if (cycles.test(id)) return noCycles;
      return parts.test(id) ? placeholderFor(readFileSync(id, 'utf8')) : null;
    },
  };
}
