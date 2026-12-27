import { beforeEach, expect, it, vi } from 'vitest';
import { copyWhenReady } from './clipboard';

const write = vi.fn<(items: { content: Record<string, Promise<Blob>> }[]) => Promise<void>>();

class FakeItem {
  readonly content: Record<string, Promise<Blob>>;
  constructor(content: Record<string, Promise<Blob>>) {
    this.content = content;
  }
}

beforeEach(() => {
  write.mockReset();
  vi.stubGlobal('navigator', { clipboard: { write } });
  vi.stubGlobal('ClipboardItem', FakeItem);
  return () => {
    vi.unstubAllGlobals();
  };
});

it('ZUG-04 AK1: with a text still on its way should ask for the clipboard at once', async () => {
  const text = Promise.withResolvers<string>();

  const copied = copyWhenReady(text.promise);

  expect(write).toHaveBeenCalledOnce();
  text.resolve('address');
  await expect(copied).resolves.toBe(true);
  const blob = await write.mock.calls[0]?.[0][0]?.content['text/plain'];
  await expect(blob?.text()).resolves.toBe('address');
});

it('with a refused clipboard should answer that nothing was copied', async () => {
  write.mockRejectedValue(new Error('denied'));

  await expect(copyWhenReady(Promise.resolve('address'))).resolves.toBe(false);
});

it('with no clipboard and no text should answer without a stray error', async () => {
  vi.stubGlobal('navigator', {});

  await expect(copyWhenReady(Promise.reject(new Error('offline')))).resolves.toBe(false);
});
