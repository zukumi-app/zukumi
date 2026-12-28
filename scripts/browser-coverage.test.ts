import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeEach, expect, it } from 'vitest';
import type { ScriptCoverage, TestCoverage } from '../tests/e2e/coverage.ts';
import { cutModules } from '../tests/e2e/module-coverage.ts';
import { readTests, reportSources } from './browser-coverage.ts';

const code = ['function first() { return 1; }', 'function second() { return 2; }', 'first();'].join(
  '\n',
);
const path = '/_nuxt/a.js';
const [firstFunction, secondFunction] = [0, code.indexOf('function second')];

let build: string;
let source: string;

beforeEach(() => {
  build = mkdtempSync(join(tmpdir(), 'coverage-'));
  source = join(build, 'source.ts');
  mkdirSync(join(build, '_nuxt'));
  writeFileSync(join(build, path), code);
  // Every line leads to the same line of the source.
  const map = { version: 3, sources: ['../source.ts'], sourcesContent: [code], names: [] };
  writeFileSync(join(build, `${path}.map`), JSON.stringify({ ...map, mappings: 'AAAA;AACA;AACA' }));
  return () => {
    rmSync(build, { recursive: true });
  };
});

/** A test in which the two functions ran that often. */
function ran(first: number, second: number, text = code): TestCoverage {
  const range = (startOffset: number, length: number, count: number) => ({
    ranges: [{ startOffset, endOffset: startOffset + length, count }],
  });
  const script: ScriptCoverage = {
    path,
    checksum: createHash('sha256').update(text).digest('hex'),
    functions: [
      range(0, code.length, 1),
      range(firstFunction, 'function first() { return 1; }'.length, first),
      range(secondFunction, 'function second() { return 2; }'.length, second),
    ],
  };
  return { spec: 'some.spec.ts', scripts: [script] };
}

it('Q-40: with functions run by different tests should count both at their place in the source', async () => {
  const reports = await reportSources(
    [ran(1, 0), ran(0, 3)],
    { build, origin: build },
    new Set([source]),
  );

  expect(reports[source]).toMatchObject({ f: { 0: 1, 1: 3 } });
});

it('Q-40: with a function no test has run should leave it uncovered', async () => {
  const reports = await reportSources([ran(1, 0)], { build, origin: build }, new Set([source]));

  expect(reports[source]).toMatchObject({ f: { 0: 1, 1: 0 } });
});

it('Q-40: with tests of another build should stop instead of counting the wrong lines', async () => {
  const reports = reportSources(
    [ran(1, 1, 'something else')],
    { build, origin: build },
    new Set([source]),
  );

  await expect(reports).rejects.toThrow(`The tests ran another build: ${path} differs`);
});

it('Q-40: with a script the build tool has added should go on without it', async () => {
  const helper = '/_nuxt/helper.js';
  writeFileSync(join(build, helper), code);
  const { spec, scripts } = ran(1, 1);
  const added = scripts.map((script) => ({ ...script, path: helper }));

  const reports = await reportSources(
    [{ spec, scripts: [...added, ...scripts] }],
    { build, origin: build },
    new Set([source]),
  );

  expect(Object.keys(reports)).toEqual([source]);
});

it('Q-40: with a module run inside another script should count it as a script of its own', () => {
  const around = 'wrapped(() => { ';
  const wrapped = `${around}${code} });`;
  const range = (startOffset: number, endOffset: number, count: number) => ({
    ranges: [{ startOffset, endOffset, count }],
  });
  const [start, end] = [around.length + secondFunction, around.length + code.length];

  const [script, ...others] = cutModules([{ code, map: '' }], wrapped, [
    range(0, wrapped.length, 1),
    range(start, end, 3),
  ]);

  expect(others).toEqual([]);
  expect(script?.checksum).toBe(createHash('sha256').update(code).digest('hex'));
  expect(script?.functions).toEqual([
    range(0, code.length, 1),
    range(secondFunction, code.length, 3),
  ]);
});

it('Q-40: with a source nobody asked for should leave it out', async () => {
  expect(await reportSources([ran(1, 1)], { build, origin: build }, new Set())).toEqual({});
});

it('Q-40: with one file for each test should read all of them and nothing else', () => {
  writeFileSync(join(build, 'one.json.gz'), gzipSync(JSON.stringify(ran(1, 0))));
  writeFileSync(join(build, 'two.json.gz'), gzipSync(JSON.stringify(ran(0, 1))));

  expect(readTests(build)).toHaveLength(2);
});
