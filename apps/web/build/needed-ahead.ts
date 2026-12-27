type Files = Readonly<Record<string, { readonly type: string; readonly isEntry?: boolean }>>;

/**
 * Which files the browser asks for together with one that loads later. For a page these are all, so
 * that it does not learn about them one after the other. The parts of a page mostly need what is
 * there already, and the lists for them would be larger than what they save. Styles always come
 * along, otherwise a part would appear without them.
 */
export function neededAhead() {
  const entries = new Set<string>();
  return {
    plugin: {
      name: 'needed-ahead',
      enforce: 'pre' as const,
      generateBundle(_options: unknown, files: Files): void {
        for (const [file, { isEntry }] of Object.entries(files)) if (isEntry) entries.add(file);
      },
    },
    resolveDependencies: (
      _file: string,
      needed: string[],
      { hostId }: { readonly hostId: string },
    ): string[] => (entries.has(hostId) ? needed : needed.filter((file) => file.endsWith('.css'))),
  };
}
