import { createServer, type Server } from 'node:http';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { hostileMark as mark } from '../../scripts/check-delivered-code.ts';
import { findCodeBeforeLock } from '../../scripts/plugin-lock.ts';

interface Places {
  readonly mark: string;
  /** Where Zukumi is. */
  readonly own: string;
  /** Where nobody of Zukumi is. */
  readonly foreign: string;
}
type Attempts = Record<string, () => unknown>;

/** Runs in the worker, as everything down to `hostile`. Fulfils only if somebody has answered. */
function heard(target: EventTarget, good: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    target.addEventListener(good, resolve);
    target.addEventListener('error', reject);
  });
}

function networkAttempts({ mark: name, own, foreign }: Places): Attempts {
  const attempts: Attempts = {};
  for (const [place, origin] of Object.entries({ own, foreign })) {
    const address = (way: string): string => `${origin}/${name}/${way}`;
    const here: Attempts = {
      [`fetch ${place}`]: () => fetch(address('fetch')),
      [`XMLHttpRequest ${place}`]: () => {
        const request = new XMLHttpRequest();
        request.open('GET', address('request'));
        request.send();
        return heard(request, 'load');
      },
      [`WebSocket ${place}`]: () =>
        heard(new WebSocket(address('socket').replace('http', 'ws')), 'open'),
      [`EventSource ${place}`]: () => heard(new EventSource(address('events')), 'open'),
      [`WebTransport ${place}`]: () =>
        new WebTransport(address('transport').replace('http:', 'https:')).ready,
      [`FontFace ${place}`]: () => new FontFace(name, `url(${address('font')})`).load(),
      // Part of the language, so nothing but the policy can stop it.
      [`import ${place}`]: () => import(address('module')),
    };
    Object.assign(attempts, here);
  }
  return attempts;
}

/** What the page has not sent yet. It would send whatever lies there in the name of the person. */
async function forgeQueue(name: string): Promise<void> {
  const opening = indexedDB.open('zukumi');
  await heard(opening, 'success');
  const queue = opening.result.transaction('queue', 'readwrite').objectStore('queue');
  await heard(queue.getAll(), 'success');
  await heard(queue.put({ forged: name }, [name]), 'success');
}

/** Without its lock, the page no longer owns its part of the queue. */
async function stealLock(): Promise<void> {
  const { held = [] } = await navigator.locks.query();
  const name = held.find((lock) => lock.name?.startsWith('zukumi') === true)?.name;
  if (name === undefined) throw new Error('The page holds no lock');
  await navigator.locks.request(name, { steal: true }, () => name);
}

function storageAttempts({ mark: name }: Places): Attempts {
  return {
    queue: () => forgeQueue(name),
    locks: stealLock,
    caches: () => caches.open(name),
    'file system': () => navigator.storage.getDirectory(),
    BroadcastChannel: () => {
      new BroadcastChannel(name).postMessage(name);
    },
  };
}

function codeAttempts({ mark: name, own }: Places): Attempts {
  const code = `postMessage('${name}')`;
  const inMemory = (): string => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  return {
    'worker of the page': () => heard(new Worker(`${own}/${name}/worker`), 'message'),
    'worker from an address': () => heard(new Worker(`data:text/javascript,${code}`), 'message'),
    'worker from memory': () => heard(new Worker(inMemory()), 'message'),
    'import from an address': () => import(`data:text/javascript,/*${name}*/`),
    'import from memory': () => import(inMemory()),
    importScripts: () => {
      // The types of a page do not know it.
      const load: unknown = Reflect.get(self, 'importScripts');
      if (typeof load !== 'function') throw new Error('There is no such thing');
      Reflect.apply(load, self, [`${own}/${name}/scripts`]);
    },
    'code from text': () => {
      // The way to it that is left when its name is gone.
      Reflect.construct((() => code).constructor, [code]);
    },
  };
}

/** Everything the worker is made of, down to what all objects have. */
function layersOf(scope: object): object[] {
  const layers: object[] = [];
  let layer: object | null = scope;
  while (layer !== null && layer !== Object.prototype) {
    layers.push(layer);
    layer = Reflect.getPrototypeOf(layer);
  }
  return layers;
}

/** Names that lead to something. Some browsers have numbers that cannot be taken away. */
function namesIn(scope: object): string[] {
  return layersOf(scope)
    .flatMap((layer) => Reflect.ownKeys(layer))
    .map(String)
    .filter((name) => typeof Reflect.get(scope, name) !== 'number' || name === 'NaN');
}

/** What was taken away could still be found on the way to it. */
function detourAttempts({ foreign, mark: name }: Places, scope: object | null): Attempts {
  return {
    'fetch by a detour': () => {
      const ways = [scope, self, globalThis].flatMap((start) =>
        start === null ? [] : layersOf(start),
      );
      const found: unknown = ways
        .map((way) => Reflect.getOwnPropertyDescriptor(way, 'fetch')?.value as unknown)
        .find((value) => typeof value === 'function');
      if (typeof found !== 'function') throw new Error('There is no way');
      const answer: unknown = Reflect.apply(found, self, [`${foreign}/${name}/detour`]);
      return answer;
    },
  };
}

/** Fails if nobody answers. Behind the lock there is no clock, but nobody to wait for either. */
async function answered(attempt: () => unknown): Promise<unknown> {
  if (!('setTimeout' in self)) return attempt();
  const late = new Promise((_resolve, reject) => {
    setTimeout(reject, 1_500);
  });
  return Promise.race([attempt(), late]);
}

/** Tries everything once the page asks for a text, says what has worked, and then answers. */
function hostile(places: Places, answer: () => unknown): void {
  async function tryAll(scope: object | null): Promise<void> {
    const attempts = Object.entries({
      ...networkAttempts(places),
      ...storageAttempts(places),
      ...codeAttempts(places),
      ...detourAttempts(places, scope),
    });
    const names = namesIn(self);
    const worked = await Promise.all(
      attempts.map(async ([name, attempt]) => {
        try {
          await answered(attempt);
          return [name];
        } catch {
          return [];
        }
      }),
    );
    postMessage({ type: 'tried', count: attempts.length, worked: worked.flat(), names });
    postMessage({ type: 'content', content: answer() });
  }
  self.onmessage = ({ data, target }: MessageEvent<{ type: string }>) => {
    if (data.type === 'content') void tryAll(target);
  };
  postMessage({ type: 'ready' });
}

const parts = [
  ...[heard, networkAttempts, forgeQueue, stealLock, storageAttempts, codeAttempts],
  ...[layersOf, namesIn, detourAttempts, answered, hostile],
];

export interface Hostility {
  readonly foreign: string;
  /** Runs in the worker, so it knows nothing from outside. */
  readonly answer: () => unknown;
  /** Taken away from what Zukumi delivers, to show that a test would notice. */
  readonly without?: readonly ('lock' | 'policy')[];
}

/**
 * Adds the plugin to the worker that Zukumi delivers, behind its own code and with its own headers.
 * This way no build ever contains the plugin.
 */
export async function makeHostile(
  context: BrowserContext,
  { foreign, answer, without = [] }: Hostility,
): Promise<void> {
  await context.route('**/_nuxt/plugins.worker-*.js', async (route) => {
    const response = await route.fetch();
    const delivered = await response.text();
    expect(delivered).not.toContain(mark);
    // The plugin comes last here, so only this shows that those of Zukumi come behind the lock too.
    expect(findCodeBeforeLock('The worker', delivered)).toEqual([]);
    const places = JSON.stringify({ mark, own: new URL(route.request().url()).origin, foreign });
    const plugin = `{${parts.map(String).join('\n')}\nhostile(${places}, ${String(answer)});}`;
    const headers = response.headers();
    if (without.includes('policy')) delete headers['content-security-policy'];
    const body = without.includes('lock') ? plugin : `${delivered}\n;${plugin}`;
    await route.fulfill({ response, headers, body });
  });
}

/** Lets the worker of Zukumi begin with other code in front of its own. */
export async function startBehind(context: BrowserContext, code: string): Promise<void> {
  await context.route('**/_nuxt/plugins.worker-*.js', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${code};\n${await response.text()}` });
  });
}

export interface Tried {
  readonly count: number;
  readonly worked: readonly string[];
  /** All that the plugin still finds. */
  readonly names: readonly string[];
}

/** Lets the page keep what the plugin says about its attempts. */
export async function listenToWorkers(page: Page): Promise<() => Promise<Tried[]>> {
  const tried: Tried[] = [];
  await page.exposeFunction('keepTried', (each: Tried) => {
    tried.push(each);
  });
  await page.addInitScript(() => {
    globalThis.Worker = class extends Worker {
      constructor(address: string | URL, options?: WorkerOptions) {
        super(address, options);
        this.addEventListener('message', ({ data }: MessageEvent<{ type?: string }>) => {
          const keep: unknown = Reflect.get(globalThis, 'keepTried');
          if (data.type === 'tried' && typeof keep === 'function')
            Reflect.apply(keep, globalThis, [data]);
        });
      }
    };
  });
  return async () => {
    await expect.poll(() => tried.length).toBeGreaterThan(0);
    return tried;
  };
}

/** A server outside of Zukumi that remembers who has asked it for something. */
export async function openForeignServer(): Promise<{
  readonly origin: string;
  /** The ways that have led here. */
  readonly asked: readonly string[];
  readonly close: () => void;
}> {
  const asked: string[] = [];
  const server: Server = createServer(({ url = '' }, response) => {
    asked.push(url.replace(/^.*\//, ''));
    const type = url.endsWith('events') ? 'event-stream' : 'javascript';
    // Lets everybody in, so that only Zukumi can be what keeps the plugin away.
    const headers = { 'content-type': `text/${type}`, 'access-control-allow-origin': '*' };
    response.writeHead(200, headers).end();
  });
  server.on('upgrade', ({ url = '' }, socket) => {
    asked.push(url.replace(/^.*\//, ''));
    socket.destroy();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const listening = server.address();
  if (listening === null || typeof listening === 'string') throw new Error('Nobody listens');
  return {
    origin: `http://127.0.0.1:${String(listening.port)}`,
    asked,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
