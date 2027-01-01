import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const send = vi.fn<(answer: unknown) => void>();

class Scope {
  readonly postMessage = send;
  readonly fetch = send;
  readonly JSON = JSON;

  get indexedDB(): object {
    return { open: send };
  }
}

beforeEach(() => {
  vi.resetModules();
  // As in a browser, where a worker is a target of events as well.
  Reflect.setPrototypeOf(Scope.prototype, { addEventListener: send });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('with a worker of a browser should only keep the language and the way to the page', async () => {
  const scope = new Scope();
  vi.stubGlobal('self', scope);

  await import('./only-language');

  const names = ['postMessage', 'JSON', 'fetch', 'indexedDB', 'addEventListener'];
  expect(names.filter((name) => name in scope)).toEqual(['postMessage', 'JSON']);
});

it('with a number that stays should go on', async () => {
  vi.stubGlobal('self', Object.defineProperty(new Scope(), 'PERSISTENT', { value: 1 }));

  await expect(import('./only-language')).resolves.toBeDefined();
});

it('with anything else that stays should throw', async () => {
  vi.stubGlobal('self', Object.defineProperty(new Scope(), 'caches', { value: { open: send } }));

  await expect(import('./only-language')).rejects.toThrow('cannot give up caches');
});
