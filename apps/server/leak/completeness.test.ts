import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serverMessageSchema } from '@zukumi/model';
import { expect, inject, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { channels } from './channels.ts';

/** The routes as the server registers them, whatever module they come from. */
async function registeredRoutes(): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), 'zukumi-routes-'));
  const page = join(directory, '200.html');
  await writeFile(page, '<html></html>');
  const app = await createApp({
    databaseUrl: `${inject('databaseServer')}/test`,
    busUrl: inject('busUrl'),
    publicOrigin: new URL('http://127.0.0.1'),
    requestsPerMinute: 300,
    settingsKey: Buffer.alloc(32),
    mediaDirectory: directory,
    webRoot: pathToFileURL(`${directory}/`),
  });
  app.useLogger(false);
  const routes = new Set(['GET /*']);
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRoute', ({ method, url }) => {
      for (const each of [method].flat()) if (each !== 'HEAD') routes.add(`${each} ${url}`);
    });
  await app.init();
  await app.close();
  await unlink(page);
  await rmdir(directory);
  return [...routes].toSorted();
}

it('WRK-04 AK2: with every route of the server should find an entry in the leak test', async () => {
  const routes = await registeredRoutes();

  expect(Object.keys(channels.routes).toSorted()).toEqual(routes);
});

it('WRK-04 AK2: with every message of the server should find an entry in the leak test', () => {
  const messages = serverMessageSchema.options.map(({ shape }) => shape.type.value);

  expect(Object.keys(channels.messages).toSorted()).toEqual(messages.toSorted());
});
