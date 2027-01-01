import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { leanShaders, withoutComments } from '../apps/web/build/lean-shaders.ts';

const path = fileURLToPath(new URL('../packages/engine/src/render/shaders.ts', import.meta.url));

it('with the shaders of the board should leave out comments and keep every other line', () => {
  const source = readFileSync(path, 'utf8');

  const lean = leanShaders().transform(source, path)?.code ?? '';

  const code = (text: string): string[] =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => !line.startsWith('//'));
  expect(lean).not.toMatch(/^\s*\/\//m);
  expect(lean.length).toBeLessThan(0.9 * source.length);
  expect(lean.split('\n').filter(Boolean)).toEqual(code(source).filter(Boolean));
});

it('with the shaders of the other surface should leave out comments as well', () => {
  const lean = leanShaders().transform('  // why\n  let a = 1;', '/src/render/gpu/board-shader.ts');

  expect(lean).toEqual({ code: '\nlet a = 1;', map: null });
});

it('with another file should leave it as it is', () => {
  expect(leanShaders().transform('  // text', '/src/render/webgl.ts')).toBeNull();
});

it('with the first line of a shader should keep it first', () => {
  expect(withoutComments('`#version 300 es\n  // why\n  float a;')).toBe(
    '`#version 300 es\n\nfloat a;',
  );
});
