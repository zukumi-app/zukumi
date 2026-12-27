import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { boardWeights, renderFaces } from './faces.ts';
import { readTokens, renderCss, renderTailwindTheme, renderTypeScript } from './tokens.ts';

const source = new URL('../../../docs/DESIGN.md', import.meta.url);
const target = new URL('../src/generated/', import.meta.url);

/** Names the generated files whose content differs from what the design document yields. */
export function findOutdated(
  files: Readonly<Record<string, string>>,
  current: Readonly<Record<string, string | undefined>>,
): string[] {
  return Object.entries(files)
    .filter(([name, content]) => current[name] !== content)
    .map(([name]) => name);
}

export function render(document: string): Record<string, string> {
  const tokens = readTokens(document);
  return {
    'tokens.css': renderCss(tokens),
    'tailwind.css': renderTailwindTheme(tokens),
    'tokens.ts': renderTypeScript(tokens),
  };
}

async function readCurrent(name: string): Promise<string | undefined> {
  try {
    return await readFile(new URL(name, target), 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

async function main(checkOnly: boolean): Promise<void> {
  const document = await readFile(source, 'utf8');
  const files = {
    ...render(document),
    ...(await renderFaces(boardWeights(readTokens(document)))),
  };
  if (!checkOnly) {
    await mkdir(new URL('glyphs/', target), { recursive: true });
    for (const [name, content] of Object.entries(files)) {
      await writeFile(new URL(name, target), content);
    }
    return;
  }
  const current = Object.fromEntries(
    await Promise.all(
      Object.keys(files).map(async (name) => [name, await readCurrent(name)] as const),
    ),
  );
  const outdated = findOutdated(files, current);
  if (outdated.length > 0) {
    process.stderr.write(`Outdated design files: ${outdated.join(', ')}. Run "pnpm generate".\n`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main(process.argv.includes('--check'));
