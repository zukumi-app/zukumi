import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';

export interface BundledModule {
  readonly code: string;
  /** Leads back to the source, as JSON. */
  readonly map: string;
}

/** Bundles a module of the web app as a script that offers its exports as `globalThis.tested`. */
export async function bundleModule(path: string, plugins: Plugin[] = []): Promise<string> {
  return (await bundleWithMap(path, plugins)).code;
}

export async function bundleWithMap(path: string, plugins: Plugin[] = []): Promise<BundledModule> {
  const result = await build({
    root: fileURLToPath(new URL('../../apps/web', import.meta.url)),
    configFile: false,
    logLevel: 'error',
    plugins,
    build: {
      write: false,
      minify: false,
      sourcemap: 'hidden',
      lib: { entry: path, formats: ['iife'], name: 'tested', fileName: 'tested' },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const [chunk] = outputs.flatMap((output) => ('output' in output ? output.output : []));
  if (chunk?.type !== 'chunk' || chunk.map === null) {
    throw new Error(`Nothing was built for ${path}`);
  }
  return { code: chunk.code, map: JSON.stringify(chunk.map) };
}
