type Files = Readonly<Record<string, { readonly type: string; readonly isEntry?: boolean }>>;

interface AheadParts {
  readonly plugin: {
    readonly name: string;
    readonly enforce: 'pre';
    readonly generateBundle: (options: unknown, files: Files) => void;
  };
  readonly resolveDependencies: (
    file: string,
    needed: string[],
    context: { readonly hostId: string },
  ) => string[];
}

/**
 * Which files the browser asks for together with one that loads later. For a page these are all, so
 * that it does not learn about them one after the other. The parts of a page mostly need what is
 * there already, and the lists for them would be larger than what they save. Styles always come
 * along, otherwise a part would appear without them.
 */
export function neededAhead(): AheadParts {
  const entries = new Set<string>();
  return {
    plugin: {
      name: 'needed-ahead',
      enforce: 'pre',
      generateBundle: (_options, files) => {
        for (const [file, { isEntry }] of Object.entries(files)) {
          if (isEntry === true) entries.add(file);
        }
      },
    },
    resolveDependencies: (_file, needed, { hostId }) =>
      entries.has(hostId) ? needed : needed.filter((file) => file.endsWith('.css')),
  };
}
