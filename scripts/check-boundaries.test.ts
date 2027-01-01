import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { findForbiddenImports } from './check-boundaries.ts';

it.each([
  ['packages/design/src/a.ts', "import { x } from '@zukumi/model';"],
  ['packages/model/src/a.ts', "import { readFile } from 'node:fs/promises';"],
  ['packages/model/src/a.ts', "import type { X } from '@zukumi/engine';"],
  ['packages/engine/src/a.ts', "import { ref } from 'vue';"],
  ['packages/plugins/src/a.ts', "import { x } from '@zukumi/model';"],
  ['packages/plugins/src/a.ts', "import { z } from 'zod';"],
  ['packages/engine/src/a.ts', "const vue = await import('vue');"],
  ['packages/engine/src/a.ts', "export { x } from '@zukumi/web';"],
  ['apps/server/src/a.ts', "import { x } from '@zukumi/engine';"],
  ['apps/web/app/a.ts', "import { x } from '@zukumi/server';"],
  ['apps/server/src/a.ts', "import { x } from '@zukumi/model/testing';"],
  ['apps/web/app/a.vue', '<script setup lang="ts">\nimport { Pool } from "pg";\n</script>'],
  ['apps/web/app/a.vue', '<script setup lang="ts">\nimport { Pool } from "pg";\n</script >'],
])('with a forbidden import in %s should report it: %s', (path, source) => {
  expect(findForbiddenImports(path, source)).toHaveLength(1);
});

it.each([
  ['a path into another package', "import { x } from '../../model/src/index.ts';"],
  ['helpers of tests', "import { x } from './test-support';"],
  ['an internal file of another package', "import { x } from '@zukumi/model/src/problem.ts';"],
])('with %s should report it', (_case, source) => {
  expect(findForbiddenImports('packages/engine/src/a.ts', source)).toHaveLength(1);
});

it.each([
  ['packages/model/src/a.ts', "import { tokens } from '@zukumi/design'; import { z } from 'zod';"],
  ['apps/web/app/b.ts', "import { x } from '@zukumi/model/text';"],
  ['apps/web/app/c.ts', "const { toPdf } = await import('@zukumi/engine/export');"],
  ['apps/web/app/d.ts', "import { inTurns } from '@zukumi/engine/turns';"],
  ['apps/web/app/e.ts', "import { hasRightToLeft } from '@zukumi/engine/characters';"],
  ['packages/engine/src/export/a.ts', "import { loadGlyphs } from '@zukumi/design/glyphs';"],
  ['packages/engine/src/scene/a.ts', "import { x } from '../camera/b.ts';"],
  ['packages/plugins/src/a/b.ts', "import type { Block } from '../plugin.ts';"],
  ['apps/web/app/f.ts', "import { readMarkdown } from '@zukumi/plugins';"],
  ['apps/server/src/a.ts', "import { x } from '@zukumi/model'; import { Pool } from 'pg';"],
  ['apps/web/app/a.vue', '<script setup>\nimport { x } from "@zukumi/engine";\n</script>'],
])('with allowed imports in %s should report nothing', (path, source) => {
  expect(findForbiddenImports(path, source)).toEqual([]);
});

/** Type-checks one additional file with the settings of the model package. */
function checkInModel(source: string): string[] {
  const directory = fileURLToPath(new URL('../packages/model/', import.meta.url));
  const read: { readonly config?: unknown } = ts.readConfigFile(
    join(directory, 'tsconfig.src.json'),
    (path) => ts.sys.readFile(path),
  );
  const { options } = ts.parseJsonConfigFileContent(read.config, ts.sys, directory);
  const path = join(directory, 'src/example.ts');
  const host = ts.createCompilerHost(options);
  const program = ts.createProgram([path], options, {
    ...host,
    fileExists: (name) => name === path || host.fileExists(name),
    getSourceFile: (name, language) =>
      name === path
        ? ts.createSourceFile(name, source, language)
        : host.getSourceFile(name, language),
    getCurrentDirectory: () => dirname(path),
  });
  return ts
    .getPreEmitDiagnostics(program)
    .map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '));
}

it.each(['document', 'window', 'fetch', 'process', 'setTimeout', 'console'])(
  'with the platform global %s in the model should fail to compile',
  (name) => {
    expect(checkInModel(`export const used = ${name};`).join()).toContain(`'${name}'`);
  },
);

it('with plain language features in the model should compile', () => {
  expect(checkInModel('export const used = new Map([[1, 2]]);')).toEqual([]);
});
