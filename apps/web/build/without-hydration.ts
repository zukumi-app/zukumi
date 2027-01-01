import type { BrowserPlugin } from './browser-plugin.ts';

const start = /[\\/]nuxt[\\/]dist[\\/]app[\\/]entry\.js$/;
const question = /const isSSR = Boolean\(.*\);/;

/** Answers the question whether a server has drawn the page, which is never the case here. */
export function neverDrawnByServer(source: string): string {
  if (!question.test(source)) throw new Error('This version of the framework starts differently');
  return source.replace(question, 'const isSSR = false;');
}

/**
 * Leaves out what takes over a page that a server has drawn. The framework only finds out in the
 * browser, so the bundler cannot tell.
 */
export function withoutHydration(): BrowserPlugin & {
  readonly transform: (source: string, id: string) => { code: string; map: null } | null;
} {
  return {
    name: 'without-hydration',
    enforce: 'pre',
    applyToEnvironment: ({ name }) => name === 'client',
    // The line stays a line, so the map from before still leads to the right one.
    transform: (source, id) =>
      start.test(id) ? { code: neverDrawnByServer(source), map: null } : null,
  };
}
