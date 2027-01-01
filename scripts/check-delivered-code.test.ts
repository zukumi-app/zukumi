import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { findHostilePlugin, findUnlicensedCode, hostileMark } from './check-delivered-code.ts';

it('with the code of the installed package should report the file', () => {
  const web = createRequire(new URL('../apps/web/package.json', import.meta.url));
  const library = createRequire(web.resolve('@nuxt/ui/components/Drawer.vue'));
  const source = readFileSync(library.resolve('vaul-vue'), 'utf8');

  const findings = findUnlicensedCode('_nuxt/a.js', source);

  expect(findings).toEqual([expect.stringContaining('_nuxt/a.js')]);
});

it('with only its own styles left should report the file', () => {
  expect(findUnlicensedCode('_nuxt/a.css', '[data-vaul-drawer]{touch-action:none}')).toHaveLength(
    1,
  );
});

it('with the hostile plugin of the tests should report the file', () => {
  expect(findHostilePlugin('_nuxt/a.js', `indexedDB.open("${hostileMark}")`)).toHaveLength(1);
  expect(findHostilePlugin('_nuxt/a.js', 'indexedDB.open("zukumi")')).toEqual([]);
});

it('with other code should report nothing', () => {
  expect(findUnlicensedCode('_nuxt/a.js', 'const drawer="default value"')).toEqual([]);
});
