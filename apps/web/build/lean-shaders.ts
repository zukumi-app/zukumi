const shaders = /[\\/]render[\\/](gpu[\\/])?[a-z-]*shaders?\.ts$/;

/** The same without indentation and lines that only explain. Every line keeps its number. */
export function withoutComments(source: string): string {
  return source.replace(/^[ \t]+/gm, '').replace(/^\/\/.*$/gm, '');
}

interface LeanShaders {
  readonly name: string;
  readonly enforce: 'pre';
  readonly applyToEnvironment: (environment: { readonly name: string }) => boolean;
  readonly transform: (source: string, id: string) => string | null;
}

/** Shaders are texts to the bundler, so it would deliver their comments to everybody. */
export function leanShaders(): LeanShaders {
  return {
    name: 'lean-shaders',
    enforce: 'pre',
    applyToEnvironment: ({ name }) => name === 'client',
    transform: (source, id) => (shaders.test(id) ? withoutComments(source) : null),
  };
}
