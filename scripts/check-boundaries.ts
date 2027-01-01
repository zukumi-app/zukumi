import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { report } from './report.ts';

interface Boundary {
  /** Workspace packages that may be imported. */
  readonly uses: readonly string[];
  /** Installed packages and platform modules that must not be imported. */
  readonly forbids: RegExp;
}

/** Helpers that only tests may use. */
const testSupport = /(^|\/)test-support(\/|\.ts$|$)/;
const userInterface = /^(#|~|@?vue|@?nuxt|reka-ui)/;

// Same arrows as in the building block view of the architecture documentation.
const boundaries: Readonly<Record<string, Boundary>> = {
  'packages/design/src': { uses: [], forbids: /./ },
  'packages/model/src': {
    uses: ['design'],
    forbids: /^(node:|#|~|@?vue|@?nuxt|@nestjs|fastify|kysely|pg$|ws$|iovalkey|idb)/,
  },
  'packages/engine/src': { uses: ['design', 'model'], forbids: /^(node:|#|~|@?vue|@?nuxt|idb)/ },
  'packages/plugins/src': { uses: [], forbids: /./ },
  'apps/server/src': { uses: ['model'], forbids: userInterface },
  'apps/web/app': {
    uses: ['design', 'engine', 'model', 'plugins'],
    forbids: /^(node:|@nestjs|fastify|kysely|pg$|ws$|iovalkey)/,
  },
};

const entryPoints: Readonly<Record<string, RegExp>> = {
  design: /^@zukumi\/design(\/((tokens|tailwind)\.css|glyphs))?$/,
  engine: /^@zukumi\/engine(\/(ahead|characters|export|turns|web-gpu))?$/,
  // The testing entry is missing on purpose: product code must not depend on it.
  model: /^@zukumi\/model(\/(service|tables|text))?$/,
  plugins: /^@zukumi\/plugins(\/(catalog|[a-z-]+\/preview\.svg\?no-inline))?$/,
};

/** Lists forbidden imports of one file. The path is relative to the repository. */
export function findForbiddenImports(path: string, source: string): string[] {
  const area = Object.keys(boundaries).find((candidate) => path.startsWith(`${candidate}/`));
  const boundary = area === undefined ? undefined : boundaries[area];
  if (area === undefined || boundary === undefined) return [];

  return importsOf(source)
    .filter((specifier) => !isAllowed(specifier, path, area, boundary))
    .map((specifier) => `${path} must not import "${specifier}"`);
}

function isAllowed(specifier: string, path: string, area: string, boundary: Boundary): boolean {
  if (specifier.startsWith('.')) {
    if (testSupport.test(specifier)) return false;
    const root = area.split('/').slice(0, 2).join('/');
    return resolve('/', path, '..', specifier).startsWith(`/${root}/`);
  }
  const workspacePackage = /^@zukumi\/([^/]+)/.exec(specifier)?.[1];
  if (workspacePackage === undefined) return !boundary.forbids.test(specifier);
  const entryPoint = entryPoints[workspacePackage] ?? new RegExp(`^@zukumi/${workspacePackage}$`);
  return boundary.uses.includes(workspacePackage) && entryPoint.test(specifier);
}

function importsOf(source: string): string[] {
  const scripts = source.startsWith('<')
    ? [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script[^>]*>/gi)].map(
        (match) => match[1] ?? '',
      )
    : [source];
  return scripts.flatMap((script) =>
    ts.preProcessFile(script, true, true).importedFiles.map(({ fileName }) => fileName),
  );
}

if (import.meta.main) {
  const files = globSync('{packages,apps}/*/{src,app}/**/*.{ts,vue}').filter(
    (path) => !path.endsWith('.test.ts') && !testSupport.test(path),
  );
  report(
    'Package boundaries',
    files.flatMap((path) => findForbiddenImports(path, readFileSync(path, 'utf8'))),
  );
}
