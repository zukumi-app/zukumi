import { fileURLToPath } from 'node:url';

const placeholder = fileURLToPath(new URL('./missing-fetch.ts', import.meta.url));

/** Keeps the fetch of the framework away from browsers. The server has a build of its own. */
export function withoutFetch() {
  return {
    name: 'without-fetch',
    enforce: 'pre' as const,
    applyToEnvironment: ({ name }: { readonly name: string }) => name === 'client',
    resolveId: (id: string): string | null => (id === 'ofetch' ? placeholder : null),
  };
}
