import { existsSync } from 'node:fs';
import { lstat, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import type { BrowserContext } from '@playwright/test';

/** What a browser in daily use keeps at least. */
export const wanted = { files: 50_000, bytes: 500 * 1024 * 1024 } as const;

const port = 7498;
const sites = 10;
const planned = 52_000;

/** Many small files and a few larger ones, about 11 KB on average. */
function sizeOf(file: number): number {
  if (file % 50 === 0) return 120 * 1024;
  return 1024 * (2 + ((file * 7919) % 15));
}

/** Other addresses than the one under test, with files a browser may keep for a year. */
async function startSites(): Promise<Server> {
  const noise = Buffer.alloc(256 * 1024);
  for (let index = 0, value = 1; index < noise.length; index += 1) {
    value = (value * 1_103_515_245 + 12_345) % 2_147_483_648;
    noise[index] = value >> 16;
  }
  const server = createServer((request, response) => {
    const file = Number(/^\/file\/(\d+)/.exec(request.url ?? '')?.[1] ?? -1);
    if (file < 0) {
      response.setHeader('content-type', 'text/html').end('<!doctype html><title>Site</title>');
      return;
    }
    const start = (file * 131) % (128 * 1024);
    response.setHeader('content-type', file % 3 === 0 ? 'image/webp' : 'text/javascript');
    response.setHeader('cache-control', 'public, max-age=31536000, immutable');
    response.end(noise.subarray(start, start + sizeOf(file)));
  });
  await new Promise<void>((resolve) => {
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}

export interface Kept {
  readonly files: number;
  readonly bytes: number;
}

/** What the profile holds on the disk, as the browser has written it. */
export async function keptIn(profile: string): Promise<Kept> {
  const folders = ['Default/Cache/Cache_Data', 'cache2/entries']
    .map((path) => join(profile, path))
    .filter((path) => existsSync(path));
  let files = 0;
  let bytes = 0;
  for (const folder of folders) {
    for (const name of await readdir(folder)) {
      const found = await stat(join(folder, name)).catch(() => null);
      if (found?.isFile() !== true) continue;
      files += 1;
      bytes += found.size;
    }
  }
  return { files, bytes };
}

async function isFilled(mark: string): Promise<boolean> {
  return existsSync(mark) && Number(await readFile(mark, 'utf8')) >= planned;
}

/** Fills the cache of the profile through the browser itself. Does nothing if it has been filled. */
export async function fillCache(
  profile: string,
  open: () => Promise<BrowserContext>,
): Promise<void> {
  const mark = join(profile, 'filled');
  if (await isFilled(mark)) return;
  const context = await open();
  const server = await startSites();
  try {
    const page = await context.newPage();
    for (let site = 0; site < sites; site += 1) {
      await page.goto(`http://site-${String(site)}.localhost:${String(port)}/`);
      const answered = await page.evaluate(
        async ([first, end, step]) => {
          let next = first;
          let count = 0;
          const load = async (): Promise<void> => {
            while (next < end) {
              const file = next;
              next += step;
              const response = await fetch(`/file/${String(file)}`);
              await response.arrayBuffer();
              count += 1;
            }
          };
          await Promise.all(Array.from({ length: 24 }, load));
          return count;
        },
        [site, planned, sites] as const,
      );
      if (answered !== planned / sites) throw new Error(`Only ${String(answered)} files arrived`);
    }
    await page.close();
  } finally {
    server.closeAllConnections();
    server.close();
    await context.close();
  }
  await writeFile(mark, String(planned));
}

/** A browser that has been closed goes on for a moment, and only one may use a profile. */
export async function untilFree(profile: string): Promise<void> {
  for (let tries = 0; tries < 1_800; tries += 1) {
    const isTaken = await lstat(join(profile, 'SingletonLock')).then(
      () => true,
      () => false,
    );
    if (!isTaken) return;
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
  }
  throw new Error(`The profile ${profile} is still in use`);
}
