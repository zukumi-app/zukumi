import { expect, it, vi } from 'vitest';
import { addFonts, embeddedFonts, type FontFile } from './font-files';

const file: FontFile = {
  ...{ style: 'italic', weight: '300 900', unicodeRange: 'U+0-FF' },
  data: new Uint8Array([0, 200, 255]).buffer,
};

it('SVE-05 AK1: with files of the font should put them into one style sheet', () => {
  const sheet = embeddedFonts([file, { ...file, style: 'normal' }]);

  expect(sheet.match(/@font-face/g)).toHaveLength(2);
  expect(sheet).toContain('font-style:italic;font-weight:300 900;unicode-range:U+0-FF;');
  expect(sheet).toContain("src:url(data:font/woff2;base64,AMj/) format('woff2')");
});

it('with files of the font should make each known under what it is for', async () => {
  const made = vi.fn<(family: string, data: ArrayBuffer, descriptors: object) => void>();
  vi.stubGlobal(
    'FontFace',
    class {
      constructor(family: string, data: ArrayBuffer, descriptors: object) {
        made(family, data, descriptors);
      }

      load = async (): Promise<this> => Promise.resolve(this);
    },
  );
  const add = vi.fn<FontFaceSet['add']>();

  await addFonts({ add }, [file]);

  vi.unstubAllGlobals();
  const { data, ...descriptors } = file;
  expect(made).toHaveBeenCalledExactlyOnceWith(expect.any(String), data, descriptors);
  expect(add).toHaveBeenCalledOnce();
});
