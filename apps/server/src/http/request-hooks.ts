import { Logger } from '@nestjs/common';
import { limits } from '@zukumi/model';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Metrics } from '../metrics/metrics.ts';
import { discardRest } from './discard-rest.ts';
import { isOwnHost, isSameOrigin } from './origin.ts';
import { ProblemException } from './problem.ts';

/** Answers that depend on the person. No browser may keep them on disk. */
const personalPaths = ['/api/', '/auth/'];

export const readingMethods: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whoever sends a picture that is a little too large still gets the answer. */
const largestRest = { bytes: limits.imageBytes, milliseconds: 3_000 };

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

/** Probes come from inside and do not know the public name. */
function hasForeignName({ headers, routeOptions }: FastifyRequest, publicOrigin: URL): boolean {
  const isProbe = routeOptions.url?.startsWith('/health/') === true;
  return !isProbe && !isOwnHost(headers, publicOrigin);
}

function wantsPage({ method, headers }: FastifyRequest): boolean {
  return method === 'GET' && headers.accept?.includes('text/html') === true;
}

export function addRequestHooks(
  server: FastifyInstance,
  publicOrigin: URL,
  metrics: () => Metrics,
): void {
  const logger = new Logger('Http');

  server.addHook('onRequest', async (request, reply) => {
    reply.headers(defaultHeaders(request.id));
    if (personalPaths.some((path) => request.url.startsWith(path))) {
      reply.header('cache-control', 'no-store');
    }
    const isForeign = hasForeignName(request, publicOrigin);
    // Whoever has typed another name wants the page, and gets to it under the right one.
    if (isForeign && wantsPage(request)) {
      return reply.redirect(`${publicOrigin.origin}${request.url}`);
    }
    if (isForeign || (!readingMethods.has(request.method) && !isSameOrigin(request.headers))) {
      throw new ProblemException('foreign_origin');
    }
  });

  // The entry shares its connections to the server between people, so a rest must never stay in one.
  server.addHook('onSend', async ({ raw }, reply) => {
    if (reply.statusCode < 400 || (await discardRest(raw, largestRest))) return;
    reply.header('connection', 'close');
  });

  server.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unmatched';
    // Probes arrive every few seconds and matter only when they fail.
    if (route.startsWith('/health/')) {
      if (reply.statusCode < 400) return;
    } else {
      metrics().responses.add({ outcome: reply.statusCode < 500 ? 'answered' : 'failed' });
    }
    logger.log('request completed', {
      requestId: request.id,
      method: request.method,
      route,
      status: reply.statusCode,
      durationMs: Math.round(reply.elapsedTime),
    });
  });
}
