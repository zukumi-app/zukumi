import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { isRecord, listOf, parseJson } from './json.ts';

interface Component {
  readonly authors?: readonly { readonly name: string }[];
  readonly name?: string;
}

export interface Sbom {
  readonly components: readonly Component[];
}

function isSbom(value: unknown): value is Sbom {
  return isRecord(value) && listOf(isRecord)(value['components']);
}

const address = /.@./;

/**
 * Leaves out the mail addresses of the people behind a package, but not their names. They are public in
 * the registry, but nobody needs them to know what a release contains.
 */
export function withoutAddresses<T extends Sbom>(sbom: T): T {
  return { ...sbom, components: sbom.components.map(withoutAddress) };
}

function withoutAddress({ authors = [], ...rest }: Component): Component {
  const names = authors
    .map(({ name }) => {
      const words = name.split(/\s+|(?=<)/);
      return words
        .filter((word) => !address.test(word))
        .join(' ')
        .trim();
    })
    .filter((name) => name !== '');
  return names.length === 0 ? rest : { ...rest, authors: names.map((name) => ({ name })) };
}

if (import.meta.main) {
  const output = execFileSync(
    'pnpm',
    ['sbom', '--sbom-format', 'cyclonedx', '--sbom-type', 'application', '--prod'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const sbom = withoutAddresses(parseJson(output, isSbom, 'The list of components'));
  writeFileSync('sbom.cdx.json', `${JSON.stringify(sbom, null, 2)}\n`);
  process.stdout.write(`sbom.cdx.json: ${String(sbom.components.length)} components\n`);
}
