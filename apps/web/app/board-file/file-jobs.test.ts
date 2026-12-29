import { writeBoardFile, type BoardObject } from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { inBackground } from '../worker/background';
import { fileHandlers, type FileJobs } from '../worker/file-jobs';
import { fakeWorker } from '../worker/test-support';

const media = '00000000-0000-4000-8000-000000000001';
const bytes = new Uint8Array([0, 200, 255, 7]);
const images = new Map([[media, new Blob([bytes], { type: 'image/png' })]]);
const objects: BoardObject[] = [
  boardObject('image', { media }),
  ...Array.from({ length: 600 }, (_, x) =>
    boardObject('note', { x }, { text: `Bolt ${String(x)}` }),
  ),
];
const taken = { content: { name: 'Tool wall', language: 'en', images }, items: objects } as const;

const inWorker = inBackground<FileJobs>({
  start: () => fakeWorker(fileHandlers),
  here: async () => Promise.reject(new Error('The page must not do it')),
});

it('SVE-07 AK2: with a worker should write the same bytes as the page', async () => {
  const { content } = await inWorker('writeBoardFile', taken);

  const picture = { type: 'image/png', data: Buffer.from(bytes).toString('base64') } as const;
  const file = writeBoardFile({ ...taken.content, objects, images: { [media]: picture } });
  expect(content === 'too_large' ? content : await content.text()).toBe(JSON.stringify(file));
});

it('SVE-07 AK3: with a worker should read the same objects and pictures as the page', async () => {
  const { content: file } = await fileHandlers.writeBoardFile(taken, () => undefined);
  if (file === 'too_large') throw new Error('The file is too large');

  const there = await inWorker('readBoardFile', { content: file, items: [] });

  expect(there.items).toHaveLength(objects.length);
  expect(there).toEqual(
    await fileHandlers.readBoardFile({ content: file, items: [] }, () => undefined),
  );
  const picture = there.content.ok ? there.content.images.get(media) : undefined;
  expect(new Uint8Array((await picture?.arrayBuffer()) ?? [])).toEqual(bytes);
});
