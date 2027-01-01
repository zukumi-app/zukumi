import { tokens } from '@zukumi/design';
import type { StyledRun } from '@zukumi/engine';
import { afterEach, expect, it, vi } from 'vitest';
import { addFonts, embeddedFonts, type FontFile, fontFiles } from './font-files';

const { board, code } = tokens.typography;
const file: FontFile = {
  ...{ family: board.fontFamily, style: 'italic', weight: '300 900', unicodeRange: 'U+0-FF' },
  data: new Uint8Array([0, 200, 255]).buffer,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

/** What a style sheet says about one file. */
const rule = (family: string, src: string, style = 'normal') => {
  const values = new Map([
    ['font-family', family],
    ['font-style', style],
    ['src', src],
  ]);
  return { style: { getPropertyValue: (name: string) => values.get(name) ?? '' } };
};

it.each<[string, StyledRun['face'][], string[]]>([
  ['only regular words', ['regular', 'bold'], ['/upright']],
  ['words in italic', ['regular', 'bold_italic'], ['/upright', '/slanted']],
  ['a program', ['regular', 'mono'], ['/upright', '/program']],
])('SVE-05 AK1: with %s should take along no other files', async (_, faces, expected) => {
  vi.stubGlobal('CSSFontFaceRule', Object);
  vi.stubGlobal('fetch', async (address: URL) => Promise.resolve(new Response(address.pathname)));
  const cssRules = [
    rule(`"${board.fontFamily}"`, 'url(upright)'),
    rule(board.fontFamily, 'url("slanted")', 'italic'),
    rule(`"${code.fontFamily}"`, "url('program')"),
    rule('Icons', 'url(icons)'),
  ];

  const files = await fontFiles([{ href: 'https://board.test/a.css', cssRules }], new Set(faces));

  const loaded = files.map(({ data }) => new TextDecoder().decode(data));
  expect(loaded).toEqual(expected);
});

it('SVE-05 AK1: with files of the font should put them into one style sheet', () => {
  const sheet = embeddedFonts([file, { ...file, family: code.fontFamily, style: 'normal' }]);

  expect(sheet.match(/@font-face/g)).toHaveLength(2);
  expect(sheet).toContain(`{font-family:${board.fontFamily};font-style:italic;`);
  expect(sheet).toContain(`{font-family:${code.fontFamily};font-style:normal;`);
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

  const { family, data, ...descriptors } = file;
  expect(made).toHaveBeenCalledExactlyOnceWith(family, data, descriptors);
  expect(add).toHaveBeenCalledOnce();
});
