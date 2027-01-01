import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppModule, type ModuleOptions } from './app.module.ts';
import { createClock } from './clock.ts';
import { migrations } from './database/migrations.ts';
import { sendProblem } from './http/problem.ts';
import { addRequestHooks, defaultHeaders } from './http/request-hooks.ts';
import { serveWebApp } from './http/web-app.ts';
import { frameworkLogger } from './log.ts';
import { imageTypes } from './media/image-cleaner.ts';
import { Metrics } from './metrics/metrics.ts';

export interface AppOptions
  extends
    Pick<
      ModuleOptions,
      | 'databaseUrl'
      | 'busUrl'
      | 'publicOrigin'
      | 'requestsPerMinute'
      | 'settingsKey'
      | 'mediaDirectory'
    >,
    Partial<
      Pick<ModuleOptions, 'clock' | 'migrations' | 'stopAt' | 'oidc' | 'mail' | 'pictureSocket'>
    > {
  /** Directory of the built web app, with a trailing slash. */
  readonly webRoot: URL;
  /** Files of other versions of the web app, whose tabs are still open. */
  readonly webFilesDirectory?: string;
}

const largestBodyBytes = 64 * 1024;

export async function createApp({
  webRoot,
  webFilesDirectory,
  ...options
}: AppOptions): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({
    genReqId: () => randomUUID(),
    bodyLimit: largestBodyBytes,
    // Only the own entry is in front. It adds the address it sees as the last one.
    trustProxy: (_address, hop) => hop === 0,
    // Malformed paths fail before any hook or filter runs.
    frameworkErrors: (_error: Error, request: FastifyRequest, reply: FastifyReply) => {
      sendProblem(reply.headers(defaultHeaders(request.id)), request.id, 'invalid_request');
    },
  });
  const server = adapter.getInstance();
  // Pictures are large, so nothing reads them before the rights are checked.
  server.addContentTypeParser([...imageTypes], (_request, body, done) => {
    done(null, body);
  });
  // Requests arrive only when the application is there.
  addRequestHooks(server, options.publicOrigin, () => app.get(Metrics));

  Logger.overrideLogger(frameworkLogger());
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.with({ clock: createClock(), migrations, ...options }),
    adapter,
  );
  await serveWebApp(server, webRoot, webFilesDirectory);
  return app;
}
