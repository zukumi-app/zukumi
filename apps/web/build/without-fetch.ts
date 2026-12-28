import { fileURLToPath } from 'node:url';
import type { BrowserPlugin } from './browser-plugin.ts';

const placeholder = fileURLToPath(new URL('./missing-fetch.ts', import.meta.url));

/** Keeps the fetch of the framework away from browsers. The server has a build of its own. */
export function withoutFetch(): BrowserPlugin & {
  readonly resolveId: (id: string) => string | null;
} {
  return {
    name: 'without-fetch',
    enforce: 'pre',
    applyToEnvironment: ({ name }) => name === 'client',
    resolveId: (id) => (id === 'ofetch' ? placeholder : null),
  };
}
