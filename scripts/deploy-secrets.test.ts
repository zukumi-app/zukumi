import { readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { addDocker, root, zukumi } from './deploy-support.ts';

const files = ['compose.yml', 'mail.yml']
  .map((name) => readFileSync(new URL(`../deploy/${name}`, import.meta.url), 'utf8'))
  .join('');
const used = [...files.matchAll(/file: \.\/deploy\/secrets\/([\w.-]+)/g)].map(
  ([, name = '']) => name,
);

/** What the script tells Compose about the time of a secret. */
function toldAfter(name: string, changedAt: number): string {
  writeFileSync(join(root, 'told'), '');
  utimesSync(join(root, 'deploy', 'secrets', name), changedAt, changedAt);
  zukumi('start');
  return readFileSync(join(root, 'told'), 'utf8');
}

it.each(used)('with a new %s should replace the containers that read it, and only then', (name) => {
  const variable = `since_${name.replaceAll(/[-.]/g, '_')}`;
  writeFileSync(join(root, 'deploy', 'secrets', name), '');
  writeFileSync(join(root, 'real-times'), '');
  addDocker(`*' up '*) echo "$${variable}" >>told ;;`);

  const before = toldAfter(name, 1_800_000_000);
  const unchanged = toldAfter(name, 1_800_000_000);
  const changed = toldAfter(name, 1_800_000_060);

  expect(before).toContain('1800000000');
  expect(unchanged).toBe(before);
  expect(changed).toContain('1800000060');
  expect(files).toMatch(new RegExp(`zukumi\\.[a-z-]+-since: '\\$\\{${variable}:-\\}'`));
});
