import { readFileSync, statSync } from 'node:fs';
import { isRecord, isText, parseJson, recordOf } from './json.ts';
import { report } from './report.ts';

export interface ManifestEntry {
  readonly file: string;
  /** Of a file that holds several modules. */
  readonly name?: string;
  readonly isEntry?: boolean;
  readonly imports?: readonly string[];
  readonly resourceType?: string;
}

export type Manifest = Readonly<Record<string, ManifestEntry>>;

const isManifest = recordOf(
  (entry): entry is ManifestEntry => isRecord(entry) && isText(entry['file']),
);

interface Budget {
  /** Files that a person needs before the page can be used, besides the entry. */
  readonly needs: readonly string[];
  readonly kilobytes: number;
}

// What people wait for before they can start.
const budgets: Readonly<Record<string, Budget>> = {
  overview: {
    needs: [
      'pages/index.vue',
      '../.data/locales/de/index.js',
      '../.data/locales/de/common.json',
      '../.data/locales/de/overview.json',
    ],
    kilobytes: 200,
  },
  board: {
    needs: [
      // Holds the page and the canvas. The field for the first characters is part of it, the full one
      // takes over later.
      'board-page',
      'board-engine',
      '../.data/locales/de/index.js',
      '../.data/locales/de/common.json',
      '../.data/locales/de/overview.json',
      '../.data/locales/de/board.json',
    ],
    kilobytes: 300,
  },
};

/** Adds up the compressed scripts of a page, including everything they import statically. */
export function scriptSize(
  manifest: Manifest,
  needs: readonly string[],
  sizeOf: (file: string) => number,
): number {
  const entries = Object.keys(manifest).filter((key) => manifest[key]?.isEntry === true);
  const byName = new Map(Object.entries(manifest).map(([key, { name }]) => [name, key]));
  const pending = [
    ...entries,
    ...needs.map((need) => (need in manifest ? need : (byName.get(need) ?? need))),
  ];
  const files = new Set<string>();
  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    const entry = manifest[key];
    if (entry === undefined) throw new Error(`The build has no file for "${key}"`);
    if (files.has(entry.file)) continue;
    files.add(entry.file);
    pending.push(...(entry.imports ?? []));
  }
  return [...files]
    .filter((file) => file.endsWith('.js'))
    .reduce((sum, file) => sum + sizeOf(file), 0);
}

/** Files that wait for each other can meet values that do not exist yet. */
export function findCircles(manifest: Manifest): string[] {
  const isDone = new Set<string>();
  const circles: string[] = [];
  function visit(key: string, path: readonly string[]): void {
    const start = path.indexOf(key);
    if (start !== -1) circles.push([...path.slice(start), key].map(nameOf).join(' -> '));
    if (start !== -1 || isDone.has(key)) return;
    for (const next of manifest[key]?.imports ?? []) visit(next, [...path, key]);
    isDone.add(key);
  }
  const nameOf = (key: string): string => manifest[key]?.name ?? key;
  for (const key of Object.keys(manifest)) visit(key, []);
  return circles;
}

export function findExceededBudget(page: string, bytes: number, kilobytes: number): string[] {
  return bytes <= kilobytes * 1000
    ? []
    : [`${page}: ${(bytes / 1000).toFixed(1)} KB, allowed are ${String(kilobytes)} KB`];
}

if (import.meta.main) {
  const web = new URL('../apps/web/', import.meta.url);
  const manifest = parseJson(
    readFileSync(new URL('.data/manifest.json', web), 'utf8'),
    isManifest,
    'The list of files',
  );
  const directory = new URL('.output/public/_nuxt/', web);
  // The build stores a compressed copy only where compression pays off.
  const sizeOf = (file: string) =>
    (
      statSync(new URL(`${file}.br`, directory), { throwIfNoEntry: false }) ??
      statSync(new URL(file, directory))
    ).size;

  const findings = Object.entries(budgets).flatMap(([page, { needs, kilobytes }]) => {
    const bytes = scriptSize(manifest, needs, sizeOf);
    process.stdout.write(`${page}: ${(bytes / 1000).toFixed(1)} of ${String(kilobytes)} KB\n`);
    return findExceededBudget(page, bytes, kilobytes);
  });
  report('Bundle size', [
    ...findings,
    ...findCircles(manifest).map((circle) => `Circle: ${circle}`),
  ]);
}
