import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { allNotices, licenseNotices } from '../apps/web/build/license-notices.ts';

let app = '';

function install(name: string, license: string | undefined, text?: string): string {
  const directory = join(app, 'node_modules', name);
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({ name, version: '1.2.3', license }),
  );
  if (text !== undefined) writeFileSync(join(directory, 'LICENSE.md'), text);
  return join(directory, 'dist/index.js');
}

function builtFrom(...moduleIds: string[]): Parameters<typeof allNotices>[2] {
  return { '_nuxt/page.js': { type: 'chunk', moduleIds }, '_nuxt/page.css': { type: 'asset' } };
}

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), 'notices-'));
  const dependencies = { styles: '1.2.3', '@zukumi/model': 'workspace:*' };
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'app', dependencies }));
  install('styles', 'MIT', 'Copyright Styles');
});

it('with packages in the build should add the licence text of each once, sorted by name', () => {
  const modules = [
    install('@scope/part', 'ISC', 'Copyright Part'),
    `\0${install('drawing', 'MIT', 'Copyright Drawing')}?commonjs-module`,
    join(app, 'app/pages/index.vue'),
  ];

  const text = allNotices(app, 'Kept by hand\n', builtFrom(...modules, ...modules));

  expect(text.split(/\n+-{80}\n+/)).toEqual([
    'Kept by hand',
    '@scope/part 1.2.3 (ISC)\n\nCopyright Part',
    'drawing 1.2.3 (MIT)\n\nCopyright Drawing',
    'styles 1.2.3 (MIT)\n\nCopyright Styles\n',
  ]);
});

it('with a package that brings no text should still name its licence', () => {
  const text = allNotices(app, 'Kept by hand', builtFrom(install('signs', 'ISC')));

  expect(text).toContain('signs 1.2.3 (ISC)');
});

it('with a package that names no licence at all should stop the build', () => {
  const files = builtFrom(install('unknown', undefined));

  expect(() => allNotices(app, 'Kept by hand', files)).toThrow('unknown names no licence');
});

it('with the browser build done should write the file, and only for the browser', () => {
  const [own, target] = [join(app, 'own.md'), join(app, 'licenses.txt')];
  writeFileSync(own, 'Kept by hand');
  const plugin = licenseNotices(app, own, target);

  plugin.generateBundle(null, builtFrom());

  expect(readFileSync(target, 'utf8')).toMatch(/^Kept by hand\n[\s\S]*Copyright Styles\n$/);
  expect(['client', 'ssr', 'nitro'].filter((name) => plugin.applyToEnvironment({ name }))).toEqual([
    'client',
  ]);
});
