import { Logger } from '@nestjs/common';
import type { FastifyInstance } from 'fastify';
import { isOwnHost, isSameOrigin } from './origin.ts';
import { ProblemException } from './problem.ts';

/** Answers that depend on the person. No browser may keep them on disk. */
const personalPaths = ['/api/', '/auth/'];

export const readingMethods: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

const securityHeaders = {
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
} as const;

export function defaultHeaders(requestId: string): Record<string, string> {
  return { ...securityHeaders, 'x-request-id': requestId };
}

export function addRequestHooks(server: FastifyInstance, publicOrigin: URL): void {
  const logger = new Logger('Http');

  server.addHook('onRequest', async (request, reply) => {
    reply.headers(defaultHeaders(request.id));
    if (personalPaths.some((path) => request.url.startsWith(path))) {
      reply.header('cache-control', 'no-store');
    }
    // Probes come from inside and do not know the public name.
    const isProbe = request.routeOptions.url?.startsWith('/health/') === true;
    const isForeign = !isProbe && !isOwnHost(request.headers, publicOrigin);
    // Whoever has typed another name wants the page, and gets to it under the right one.
    if (isForeign && request.method === 'GET' && request.headers.accept?.includes('text/html')) {
      return reply.redirect(`${publicOrigin.origin}${request.url}`);
    }
    if (isForeign || (!readingMethods.has(request.method) && !isSameOrigin(request.headers))) {
      throw new ProblemException('foreign_origin');
    }
  });

  server.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unmatched';
    // Probes arrive every few seconds and matter only when they fail.
    if (route.startsWith('/health/') && reply.statusCode < 400) return;
    logger.log('request completed', {
      requestId: request.id,
      method: request.method,
      route,
      status: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
    });
  });
}
