interface TablesPlugin {
  readonly name: string;
  readonly enforce: 'pre';
  readonly transform: (code: string, id: string) => string | null;
}

/**
 * The module for translations compiles only tables it knows, so all of them are listed for it under a
 * name that is no language. The app loads them itself. Without this, every page would bring along a
 * second list of their files.
 */
export function withoutLaterTables(name: string): TablesPlugin {
  const list = new RegExp(`(\\b${name}"?: )\\[[^\\]]*\\]`);
  return {
    name: 'without-later-tables',
    enforce: 'pre',
    transform: (code, id) => {
      if (!id.includes('i18n-options.mjs')) return null;
      if (!list.test(code))
        throw new Error('The module for translations lists its tables differently');
      return code.replace(list, '$1[]');
    },
  };
}
