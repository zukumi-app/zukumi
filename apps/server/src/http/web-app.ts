import { randomBytes } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic, { type FastifyStaticOptions } from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { ProblemException } from './problem.ts';

const immutableFiles = '/_nuxt/';
const serverPaths = ['/api/', '/auth/', '/health/', immutableFiles];
const immutable = 'public, max-age=31536000, immutable';
const compressedCopies: Pick<FastifyStaticOptions, 'preCompressed' | 'cacheControl'> = {
  preCompressed: true,
  cacheControl: false,
};
/** Cannot lead out of the directory. */
const immutablePath = /^\/_nuxt\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)+$/;

/**
 * Delivers the built web app: files as they are, the page shell for every other path. Files of other
 * versions come from a directory all versions share, because tabs of these versions are still open.
 */
export async function serveWebApp(
  server: FastifyInstance,
  root: URL,
  otherVersions?: string,
): Promise<void> {
  const shell = await readFile(new URL('200.html', root), 'utf8');

  await server.register(fastifyStatic, {
    root: fileURLToPath(root),
    wildcard: false,
    index: false,
    globIgnore: ['**/*.{html,br,gz}'],
    preCompressed: true,
    cacheControl: false,
    setHeaders: (reply, path) => {
      reply.header('cache-control', path.includes(immutableFiles) ? immutable : 'no-cache');
    },
  });

  server.get('/*', async (request, reply) => {
    const [path = ''] = request.url.split('?');
    if (otherVersions !== undefined && (await isKept(otherVersions, path))) {
      return reply
        .header('cache-control', immutable)
        .sendFile(path.slice(1), otherVersions, compressedCopies);
    }
    if (serverPaths.some((prefix) => path.startsWith(prefix))) {
      throw new ProblemException('not_found');
    }
    const nonce = randomBytes(16).toString('base64');
    return reply
      .headers({ 'cache-control': 'no-store', 'content-security-policy': pagePolicy(nonce) })
      .type('text/html; charset=utf-8')
      .send(shell.replaceAll('<script', `<script nonce="${nonce}"`));
  });
}

async function isKept(directory: string, path: string): Promise<boolean> {
  if (!immutablePath.test(path)) return false;
  return access(join(directory, path)).then(
    () => true,
    () => false,
  );
}

function pagePolicy(nonce: string): string {
  return [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    "worker-src 'self'",
    // Component libraries and the text editor insert style elements at runtime.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    // The browser turns vector pictures into pixels before it sends them.
    "img-src 'self' blob:",
    "connect-src 'self'",
    // Name and pictures for the home screen.
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
