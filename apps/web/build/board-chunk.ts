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
 * The files of a page. The first one only imports itself, because whatever a module imports is needed
 * wherever the module is. So the two never wait for each other.
 */
interface Parts {
  /** What this page needs at once and nobody else ever does. */
  readonly own: ReadonlySet<string>;
  /** What every page starts with, and what this one shares with others. */
  readonly first: ReadonlySet<string>;
}

export function partsOf(roots: readonly string[], known: LookUp): Parts {
  const now = (id: string) => known(id)?.importedIds ?? [];
  const nowAndLater = (id: string) => [...now(id), ...(known(id)?.dynamicallyImportedIds ?? [])];
  const above = (id: string) => {
    const { importers = [], dynamicImporters = [] } = known(id) ?? {};
    return [...importers, ...dynamicImporters];
  };
  const starts = [...reach(roots, above)].filter((id) => above(id).length === 0);
  const elsewhere = reach(starts, nowAndLater, new Set(roots));
  const needed = [...reach(roots, now)];
  return {
    own: new Set(needed.filter((id) => !elsewhere.has(id))),
    first: new Set([...needed.filter((id) => elsewhere.has(id)), ...reach(starts, now)]),
  };
}

const pathOf = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const engine = pathOf('../../../packages/engine/src/index.ts');
const roots = [
  pathOf('../app/pages/boards/%5Bid%5D.vue'),
  pathOf('../app/board/BoardView.vue'),
  engine,
];

/** With all a module imports, so that a file of these never waits for one of the others. */
export function neededBy(root: string, known: LookUp): ReadonlySet<string> {
  return reach([root], (id) => known(id)?.importedIds ?? []);
}

/** Belongs to parts that load later, although the package names it in one list with the rest. */
const later =
  /[\\/]packages[\\/]model[\\/]src[\\/](?:access|administration|board-events|board-file|board-requests|caption-removal|clearing|client[\\/](?:hidden-(?:notes|overlay)|origins|sent-texts)|columns|content-rows|copied-references|copies|csv|geometry[\\/]room|groups|kinds[\\/]writable|known-names|lane-content|make-room|name-order|object-map|object-version|own-template|search|search-results|sharing|sorting|style|table-cells|template|template-offer|trash|versions|vote-choices|withheld|workspace-management)\.ts$/;

/** Belongs to the board alone, although other pages import the list it is in as well. */
const ofBoard =
  /[\\/]packages[\\/]model[\\/]src[\\/](?:apply-entry|assignable|captions|client[\\/](?:batch|index|layers|missing-objects|outcome|report|waiting-undo)|convert|creating|given-text|history|history-own|history-reverse|layers|one-line|pads|protocol|reaction|references|report|rules[\\/]round|settle-references|stacks|time-changes|veil|vote|workshop|workshop-control)\.ts$/;

/** Texts a board needs after its first picture. Together they are smaller than one by one. */
const texts = /\/locales\/([\w-]+)\/(?:boardParts|comments|notes|objects|rounds|workshop)\.json/;

/**
 * Names the file for what the board or every page needs, and leaves all others to the bundler. In a few
 * files they are smaller than in dozens, and what every page needs is smallest in the one they all begin
 * with. The engine has a file of its own, because together with the page it is too large.
 */
export function boardChunk(): (
  id: string,
  context: { getModuleInfo: (id: string) => KnownModule | null },
) => string | null {
  let parts: Parts | null = null;
  let ofEngine: ReadonlySet<string> = new Set();
  return (id, context) => {
    if (parts === null) {
      const known: LookUp = (other) => context.getModuleInfo(other);
      parts = partsOf(roots, known);
      ofEngine = neededBy(engine, known);
    }
    if (later.test(id)) return null;
    if (parts.own.has(id) || ofBoard.test(id))
      return ofEngine.has(id) ? 'board-engine' : 'board-page';
    if (parts.first.has(id)) return 'entry';
    const language = texts.exec(id)?.[1];
    return language === undefined ? null : `board-texts-${language}`;
  };
}
