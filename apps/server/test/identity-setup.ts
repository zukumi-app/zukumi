import { problemSchema } from '@zukumi/model/service';
import { afterAll, beforeAll } from 'vitest';
import { startServer, type TestServer } from './support/server.ts';

export let server: TestServer;

export function codeOf(body: unknown): string {
  return problemSchema.parse(body).code;
}

/** Has to be called at the top of every file with tests. */
export function prepareTests(): void {
  beforeAll(async () => {
    server = await startServer();
  });

  afterAll(async () => {
    await server.close();
  });
}
