import { tokens } from '@zukumi/design';

const { fontFamily } = tokens.typography.board;

/** A file of the board font with what the style sheet says about it. */
export interface FontFile {
  readonly style: string;
  readonly weight: string;
  readonly unicodeRange: string;
  readonly data: ArrayBuffer;
}

/** The board font as the page has it. */
export async function fontFiles(
  sheets: Iterable<CSSStyleSheet>,
  withItalic: boolean,
): Promise<FontFile[]> {
  const faces = [...sheets].flatMap((sheet) =>
    [...sheet.cssRules]
      .filter((rule) => rule instanceof CSSFontFaceRule)
      .filter(({ style }) => isNeeded(style, withItalic))
      .map((rule) => ({ rule, base: sheet.href ?? document.baseURI })),
  );
  return Promise.all(
    faces.map(async ({ rule: { style }, base }) => {
      const address = /url\((["']?)(.*?)\1\)/.exec(style.getPropertyValue('src'))?.[2];
      if (address === undefined) throw new Error('The board font has no file.');
      return {
        style: style.getPropertyValue('font-style'),
        weight: style.getPropertyValue('font-weight'),
        unicodeRange: style.getPropertyValue('unicode-range'),
        data: await bytesOf(new URL(address, base)),
      };
    }),
  );
}

function isNeeded(style: CSSStyleDeclaration, withItalic: boolean): boolean {
  const family = style.getPropertyValue('font-family').replace(/["']/g, '');
  const isItalic = style.getPropertyValue('font-style') === 'italic';
  return family === fontFamily && (withItalic || !isItalic);
}

async function bytesOf(file: URL): Promise<ArrayBuffer> {
  const response = await fetch(file);
  if (!response.ok) throw new Error('The board font could not be loaded.');
  return response.arrayBuffer();
}

/**
 * The style sheet of the board font with the files in it, so that a drawing looks the same on a
 * device without the font.
 */
export function embeddedFonts(files: readonly FontFile[]): string {
  return files
    .map(({ style, weight, unicodeRange, data }) => {
      const descriptors = `font-style:${style};font-weight:${weight};unicode-range:${unicodeRange}`;
      const address = `data:font/woff2;base64,${new Uint8Array(data).toBase64()}`;
      return `@font-face{font-family:${fontFamily};${descriptors};src:url(${address}) format('woff2')}`;
    })
    .join('');
}

/** Makes the board font known where no style sheet does. */
export async function addFonts(
  known: Pick<FontFaceSet, 'add'>,
  files: readonly FontFile[],
): Promise<void> {
  await Promise.all(
    files.map(async ({ data, ...descriptors }) => {
      const face = new FontFace(fontFamily, data, descriptors);
      known.add(await face.load());
    }),
  );
}
