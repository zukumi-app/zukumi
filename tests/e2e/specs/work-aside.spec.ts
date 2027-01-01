import { readFile, writeFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { inBoardMenu, showBoard, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { dialogOf, download, openExport } from '../support/export.ts';

/** Letters of the board font, of other fonts, which only the system has, and its pictures. */
const texts = {
  'own letters': 'Repair corner, Zażółć gęślą jaźń',
  Chinese: '工具墙 直骨 修理角',
  Japanese: '工具の壁 直す',
  Arabic: 'ورشة الإصلاح ١٢٣',
  Hebrew: 'שלום 123',
  emoji: '🪜 Ladder 👩🏽‍🔧',
} as const;

async function exported(page: Page, format: string): Promise<Buffer> {
  await openExport(page);
  await dialogOf(page).getByRole('radio', { name: format }).click();
  return (await download(page)).bytes;
}

async function boardFile(page: Page): Promise<Buffer> {
  await (
    await inBoardMenu(page, 'Save or insert a board file …', { within: 'Export and files' })
  ).click();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save file' }).click();
  return readFile(await (await saved).path());
}

/** Lets the page keep the files that come back from its workers. */
function keepFilesOfWorkers(): void {
  const files: Blob[] = [];
  Reflect.set(globalThis, 'filesOfWorkers', files);
  globalThis.Worker = class extends Worker {
    constructor(address: string | URL, options?: WorkerOptions) {
      super(address, options);
      this.addEventListener(
        'message',
        ({ data }: MessageEvent<{ content?: unknown; items?: unknown[] }>) => {
          for (const part of [data.content, ...(data.items ?? [])]) {
            if (part instanceof Blob) files.push(part);
          }
        },
      );
    }
  };
}

async function filesOfWorkers(page: Page): Promise<Buffer[]> {
  const files = await page.evaluate(async () => {
    const kept: unknown = Reflect.get(globalThis, 'filesOfWorkers');
    const blobs = Array.isArray(kept) ? kept.filter((each) => each instanceof Blob) : [];
    return Promise.all(blobs.map(async (blob) => [...new Uint8Array(await blob.arrayBuffer())]));
  });
  return files.map((bytes) => Buffer.from(bytes));
}

const picture = (page: Page) => exported(page, 'Picture (PNG)');
const everything = Object.values(texts).join(' ');
const cases = [
  // Each on its own, so that a difference names the font it comes from.
  ...Object.entries(texts).map(([name, text]) => [`a picture of ${name}`, text, picture] as const),
  ['a drawing', everything, (page: Page) => exported(page, 'Drawing (SVG)')],
  ['a document', everything, (page: Page) => exported(page, 'Document (PDF)')],
  ['a board file', everything, boardFile],
] as const;

if (needsServer) {
  for (const [name, text, save] of cases) {
    test(`Q-05: with ${name} made in a worker should save the same bytes as the page itself`, async ({
      signIn,
      baseURL,
    }, testInfo) => {
      const mira = await signIn('mira');
      const board = await createBoard(mira, baseURL, 'Aside');
      const withWorker = await mira.newPage();
      await withWorker.addInitScript(keepFilesOfWorkers);
      await showBoard(withWorker, board);
      await writeNotes(withWorker, text);
      const theirs = await save(withWorker);
      const given = await filesOfWorkers(withWorker);
      const alone = await mira.newPage();
      await alone.addInitScript(() => {
        Reflect.deleteProperty(globalThis, 'Worker');
      });
      await showBoard(alone, board);

      const own = await save(alone);

      // To see what differs.
      await writeFile(testInfo.outputPath('worker'), theirs);
      await writeFile(testInfo.outputPath('page'), own);
      expect(given.some((file) => file.equals(theirs))).toBe(true);
      expect(theirs.equals(own)).toBe(true);
    });
  }
}
