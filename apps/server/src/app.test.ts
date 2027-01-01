import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { problemSchema } from '@zukumi/model/service';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';

const unreachable = (scheme: string): string => `${scheme}://127.0.0.1:1`;
const ownOrigin = 'http://localhost:7440';
const script = 'export const answer = 42;';
const anyText: unknown = expect.any(String);
let directory: string;
let app: NestFastifyApplication;
let logged: string[];

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-web-'));
  await mkdir(join(directory, '_nuxt'));
  await writeFile(
    join(directory, '200.html'),
    '<html><script>start()</script><script type="module" src="/_nuxt/entry.js"></script></html>',
  );
  await writeFile(join(directory, '_nuxt/entry.js'), script);
  await writeFile(join(directory, '_nuxt/entry.js.br'), brotliCompressSync(script));
  await mkdir(join(directory, 'kept/_nuxt'), { recursive: true });
  await writeFile(join(directory, 'kept/current.json'), '[]');
  app = await createApp({
    databaseUrl: unreachable('postgres'),
    busUrl: unreachable('redis'),
    publicOrigin: new URL(ownOrigin),
    requestsPerMinute: 300,
    settingsKey: Buffer.alloc(32),
    mediaDirectory: directory,
    webRoot: pathToFileURL(`${directory}/`),
    webFilesDirectory: join(directory, 'kept'),
  });
  app
    .getHttpAdapter()
    .getInstance()
    .post('/api/test/failure', () => {
      throw new Error('Content of a note');
    });
  await app.init();
});

afterAll(async () => {
  await app.close();
  await rm(directory, { recursive: true });
});

beforeEach(() => {
  logged = [];
  const collect = (chunk: unknown) => logged.push(String(chunk)) > 0;
  vi.spyOn(process.stdout, 'write').mockImplementation(collect);
  vi.spyOn(process.stderr, 'write').mockImplementation(collect);
  return () => vi.restoreAllMocks();
});

/** A request as browsers send it, under the public name. */
function ask({ headers, ...options }: InjectOptions) {
  return app.inject({ ...options, headers: { host: new URL(ownOrigin).host, ...headers } });
}

it('with a running process should report liveness without details', async () => {
  const response = await app.inject({ url: '/health/live' });

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});

it('with an unreachable database should not be ready and give no reason', async () => {
  const response = await app.inject({ url: '/health/ready' });

  expect(response.statusCode).toBe(503);
  expect(problemSchema.parse(response.json()).code).toBe('unavailable');
});

it('with an unreachable database should say that a request can be repeated', async () => {
  const response = await ask({
    method: 'POST',
    url: '/auth/demo',
    headers: { origin: ownOrigin },
    payload: { person: 'mira' },
  });

  expect(response.statusCode).toBe(503);
  expect(problemSchema.parse(response.json()).code).toBe('unavailable');
});

it('with any page path should deliver the shell with a fresh nonce on every script', async () => {
  const [first, second] = await Promise.all([
    ask({ url: '/' }),
    ask({ url: '/boards/1?view=list' }),
  ]);

  const nonce = /'nonce-([^']+)'/.exec(String(first.headers['content-security-policy']))?.[1];
  expect(nonce).toHaveLength(24);
  expect(first.body.match(/<script nonce="([^"]+)"/g)).toEqual(
    Array(2).fill(`<script nonce="${nonce ?? ''}"`),
  );
  expect(second.body).not.toContain(nonce);
  expect(first.headers['cache-control']).toBe('no-store');
});

it('WRK-09 AK4: with a page should allow no foreign source and no inline script', async () => {
  const response = await ask({ url: '/' });

  const policy = String(response.headers['content-security-policy']);
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toMatch(/https?:|\*/);
  expect(/script-src [^;]+/.exec(policy)?.[0]).not.toContain('unsafe');
  expect(/script-src [^;]+/.exec(policy)?.[0]).not.toContain('blob:');
  expect(policy).toContain("img-src 'self' blob:;");
  expect(policy).toContain("manifest-src 'self';");
  expect(policy).toContain("worker-src 'self';");
});

it.each(['/', '/_nuxt/entry.js', '/health/live', '/api/unknown'])(
  'with a request to %s should send all security headers',
  async (url) => {
    const response = await ask({ url });

    expect(response.headers).toMatchObject({
      'content-security-policy': anyText,
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'referrer-policy': 'no-referrer',
      'strict-transport-security': 'max-age=31536000',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    });
  },
);

it('with a file of the app should keep a worker made of it from loading anything', async () => {
  const response = await ask({ url: '/_nuxt/entry.js' });

  expect(response.headers['content-security-policy']).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
});

it('with a hashed file should deliver the compressed copy with a long lifetime', async () => {
  const response = await ask({
    url: '/_nuxt/entry.js',
    headers: { 'accept-encoding': 'br' },
  });

  expect(response.headers).toMatchObject({
    'content-encoding': 'br',
    'content-type': 'application/javascript; charset=utf-8',
    'cache-control': 'public, max-age=31536000, immutable',
  });
});

it('ZUS-06 AK1: with a file of another version should deliver it, even if it came after the start', async () => {
  await writeFile(join(directory, 'kept/_nuxt/page.1a2b.js'), script);
  await writeFile(join(directory, 'kept/_nuxt/page.1a2b.js.br'), brotliCompressSync(script));

  const response = await ask({
    url: '/_nuxt/page.1a2b.js',
    headers: { 'accept-encoding': 'br' },
  });

  expect(response.statusCode).toBe(200);
  expect(response.headers).toMatchObject({
    'content-encoding': 'br',
    'content-type': 'application/javascript; charset=utf-8',
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
  });
});

it.each(['/_nuxt/../current.json', '/_nuxt/%2e%2e/current.json', '/_nuxt/..%2fcurrent.json'])(
  'with %s should not leave the directory of the other versions',
  async (url) => {
    const response = await ask({ url });

    expect(response.body).not.toBe('[]');
  },
);

it.each(['/_nuxt/old.js', '/api/unknown', '/200.html/../api/unknown'])(
  'with the unknown path %s should answer with a problem and not with the shell',
  async (url) => {
    const response = await ask({ url });

    expect(response.statusCode).toBe(404);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(problemSchema.parse(response.json())).toMatchObject({
      status: 404,
      code: 'not_found',
      requestId: response.headers['x-request-id'],
    });
  },
);

it('with a malformed path should answer with a problem and security headers', async () => {
  const response = await ask({ url: '/%zz' });

  expect(response.statusCode).toBe(400);
  expect(problemSchema.parse(response.json()).code).toBe('invalid_request');
  expect(response.headers['x-content-type-options']).toBe('nosniff');
});

it.each([
  ['no origin', {}],
  ['a foreign origin', { origin: 'https://example.org' }],
  ['an opaque origin', { origin: 'null' }],
  ['another port', { origin: 'http://localhost:7441' }],
])('with a changing request from %s should refuse it', async (_case, headers) => {
  const response = await ask({
    method: 'POST',
    url: '/api/unknown',
    headers,
  });

  expect(response.statusCode).toBe(403);
  expect(problemSchema.parse(response.json()).code).toBe('foreign_origin');
});

it.each([
  ['GET', '/'],
  ['GET', '/_nuxt/entry.js'],
  ['GET', '/api/unknown'],
  ['POST', '/api/guest'],
] as const)(
  'ZUG-02 AK2: with a foreign name pointing to this machine should refuse %s %s',
  async (method, url) => {
    const headers = { host: 'board.example.org:7440', origin: 'http://board.example.org:7440' };

    const response = await ask({ method, url, headers });

    expect(response.statusCode).toBe(403);
    expect(problemSchema.parse(response.json()).code).toBe('foreign_origin');
  },
);

it.each(['/', '/boards/1?view=list', '//board.example.org/'])(
  'with the page %s opened under a foreign name should lead to the right address',
  async (url) => {
    const headers = { host: 'board.example.org:7440', accept: 'text/html,*/*;q=0.8' };

    const response = await ask({ url, headers });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(`${ownOrigin}${url}`);
    expect(response.body).toBe('');
  },
);

it('with another name of the own machine should answer as well', async () => {
  const response = await ask({ url: '/', headers: { host: '127.0.0.1:7440' } });

  expect(response.statusCode).toBe(200);
});

it('with a changing request from the own origin should pass the origin check', async () => {
  const response = await ask({
    method: 'POST',
    url: '/api/unknown',
    headers: { origin: ownOrigin },
  });

  expect(response.statusCode).toBe(404);
});

it('with a body that is no JSON should answer with a problem', async () => {
  const response = await ask({
    method: 'POST',
    url: '/api/test/failure',
    headers: { origin: ownOrigin, 'content-type': 'application/json' },
    payload: '{',
  });

  expect(response.statusCode).toBe(400);
  expect(problemSchema.parse(response.json()).code).toBe('invalid_request');
});

it('with an unexpected error should hide and not log its message', async () => {
  const response = await ask({
    method: 'POST',
    url: '/api/test/failure',
    headers: { origin: ownOrigin },
  });

  expect(response.statusCode).toBe(500);
  expect(problemSchema.parse(response.json()).code).toBe('internal_error');
  expect(response.body).not.toContain('note');
  expect(logged.join('')).toContain('unexpected error');
  expect(logged.join('')).not.toContain('Content of a note');
});

it('with a completed request should log route pattern and id but no path or address', async () => {
  const response = await ask({ url: '/boards/secret-name?token=secret-token' });

  const entry: unknown = JSON.parse(logged.at(-1) ?? '');
  expect(entry).toMatchObject({
    message: 'request completed',
    requestId: response.headers['x-request-id'],
    method: 'GET',
    route: '/*',
    status: 200,
  });
  expect(logged.join('')).not.toMatch(/secret|127\.0\.0\.1/);
});
