import { expect, it } from 'vitest';
import { findCodeBeforeLock } from './plugin-lock.ts';

const lock =
  'const a=new Set([...["self","JSON"],"Map"]);let b=self;' +
  'for(;b!==null;){for(let c of Reflect.ownKeys(b))if(!a.has(c)&&!Reflect.deleteProperty(b,c))' +
  'throw Error("A worker for plugins cannot give up "+String(c));b=Reflect.getPrototypeOf(b)}';
const plugin = 'const d=new RegExp(["a","b"].join("|"),"gu");';

it('with the lock before the plugins should report nothing', () => {
  expect(findCodeBeforeLock('a.js', `${lock}${plugin}d.test("a");`)).toEqual([]);
});

it('with functions and fixed values before the lock should report nothing', () => {
  const idle =
    'function e(){return fetch("/")}const f=()=>e(),g=/a/u,h=[["*","bold"]];var i;const j=!0,k=-1,l=null,m={n:1,o(){}};';

  expect(findCodeBeforeLock('a.js', `${idle}${lock}`)).toEqual([]);
});

it.each([
  ['a plugin', plugin],
  ['a call', 'e();function e(){}'],
  ['something of the browser that is kept', 'const e=fetch;'],
  ['something of the browser that is taken apart', 'const {fetch:e}=self;'],
  ['a class that begins at once', 'class e{static f=fetch}'],
  ['a function called on the spot', 'const e=(()=>fetch)();'],
  ['a call within a list', 'const e=[f()];'],
  ['a call within an object', 'const e={f:f()};'],
  ['a call as the name in an object', 'const e={[f()]:1};'],
])('with %s before the lock should report it', (_what, code) => {
  const findings = findCodeBeforeLock('a.js', `${code}${lock}`);

  expect(findings).toEqual([expect.stringContaining('before the lock')]);
});

it.each([
  ['fixed values', 'let b=self,g=/a/u;', 0],
  ['a plugin', 'let d=new RegExp("a"),b=self;', 1],
  ['a call', 'e(),b=self;', 1],
])('with %s moved into the loop should only report what runs', (_what, beginning, count) => {
  const merged = lock.replace('let b=self;for(;', `for(${beginning}`);

  expect(findCodeBeforeLock('a.js', merged)).toHaveLength(count);
});

it.each([
  ['the condition', 'b!==null;', 'e(),b!==null;'],
  ['the body', '{for(let c', '{e();for(let c'],
  ['the way to a name', 'if(!a.has(c)', 'if(e(c)&&!a.has(c)'],
])('with a call in %s of the lock should report it', (_what, before, after) => {
  expect(lock).toContain(before);
  expect(findCodeBeforeLock('a.js', lock.replace(before, after))).toHaveLength(1);
});

it('with another file that is loaded should report it, wherever that stands', () => {
  expect(findCodeBeforeLock('a.js', `${lock}import"./b.js";`)).toHaveLength(1);
});

it('without the lock should report the file', () => {
  expect(findCodeBeforeLock('a.js', plugin)).toEqual(['a.js has no lock for plugins']);
});

it('with only the text of the lock in a plugin should report the file', () => {
  const source = 'const a="A worker for plugins cannot give up";';

  expect(findCodeBeforeLock('a.js', source)).toEqual(['a.js has no lock for plugins']);
});
