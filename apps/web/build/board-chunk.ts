import { fileURLToPath } from 'node:url';

/** What a bundler knows about a module, as far as it matters here. */
export interface KnownModule {
  readonly importedIds: readonly string[];
  readonly dynamicallyImportedIds: readonly string[];
  readonly importers: readonly string[];
  readonly dynamicImporters: readonly string[];
}
export type LookUp = (id: string) => KnownModule | null;

function reach(
  starts: readonly string[],
  next: (id: string) => readonly string[],
  stopAt: ReadonlySet<string> = new Set(),
): Set<string> {
  const found = new Set(starts);
  for (const id of found) {
    for (const other of next(id)) if (!stopAt.has(other)) found.add(other);
  }
  return found;
}

/**
 * What a page needs at once, sorted by who else needs it. Each part only imports itself and those
 * after it, because whatever a module imports is needed wherever the module is. So no two files wait
 * for each other.
 */
interface Parts {
  /** Nobody else. */
  readonly own: ReadonlySet<string>;
  /** Others as well, but not the other page at once. */
  readonly shared: ReadonlySet<string>;
  /** The other page at once, as far as the bundler does not find it unused there. */
  readonly common: ReadonlySet<string>;
}

export function partsOf(
  roots: readonly string[],
  known: LookUp,
  isOtherPage: (id: string) => boolean,
): Parts {
  const now = (id: string) => known(id)?.importedIds ?? [];
  const nowAndLater = (id: string) => [...now(id), ...(known(id)?.dynamicallyImportedIds ?? [])];
  const above = (id: string) => {
    const { importers = [], dynamicImporters = [] } = known(id) ?? {};
    return [...importers, ...dynamicImporters];
  };
  const starts = [...reach(roots, above)].filter((id) => above(id).length === 0);
  const elsewhere = reach(starts, nowAndLater, new Set(roots));
  const atOnce = reach([...starts, ...[...elsewhere].filter(isOtherPage)], now);
  const needed = reach(roots, now);
  const without = (others: ReadonlySet<string>) =>
    new Set([...needed].filter((id) => !others.has(id)));
  const own = without(elsewhere);
  const shared = without(new Set([...atOnce, ...own]));
  return { own, shared, common: without(new Set([...own, ...shared])) };
}

const roots = [
  '../app/pages/boards/[id].vue',
  '../app/board/BoardView.vue',
  '../../../packages/engine/src/index.ts',
].map((path) => fileURLToPath(new URL(path.replace('[id]', '%5Bid%5D'), import.meta.url)));

/** The other page with a limit of its own. */
const isOverview = (id: string): boolean => id.endsWith('/app/pages/index.vue');

/** Belongs to parts that load later, although the package names it in one list with the rest. */
const later =
  /[\\/]packages[\\/]model[\\/]src[\\/](?:access|administration|board-events|board-file|board-requests|caption-removal|clearing|client[\\/]hidden-(?:notes|overlay)|comment-writing|content-rows|copied-references|copies|csv|groups|kinds[\\/]writable|known-names|lane-content|make-room|name-order|own-template|search|search-results|sharing|sorting|style|template|trash|versions|vote-choices|withheld|workspace-management)\.ts$/;

/** Texts a board needs after its first picture. Together they are smaller than one by one. */
const texts = /\/locales\/([\w-]+)\/(?:boardParts|comments|notes|objects|rounds|workshop)\.json/;

/**
 * Names the file for a module of the board, and leaves all others to the bundler. In one file they
 * are smaller than in dozens, and the browser asks only once.
 */
export function boardChunk(): (
  id: string,
  context: { getModuleInfo: (id: string) => KnownModule | null },
) => string | null {
  let parts: Parts | null = null;
  return (id, context) => {
    parts ??= partsOf(roots, (other) => context.getModuleInfo(other), isOverview);
    if (later.test(id)) return null;
    if (parts.own.has(id)) return 'board-page';
    if (parts.shared.has(id)) return 'board-shared';
    if (parts.common.has(id)) return 'pages';
    const language = texts.exec(id)?.[1];
    return language === undefined ? null : `board-texts-${language}`;
  };
}
