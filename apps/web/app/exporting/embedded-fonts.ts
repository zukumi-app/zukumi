import { tokens } from '@zukumi/design';

const { fontFamily } = tokens.typography.board;

/**
 * The style sheet of the board font with the files in it, so that a drawing looks the same on a
 * device without the font.
 */
export async function embeddedFonts(
  sheets: Iterable<CSSStyleSheet>,
  withItalic: boolean,
): Promise<string> {
  const faces = [...sheets].flatMap((sheet) =>
    [...sheet.cssRules]
      .filter((rule) => rule instanceof CSSFontFaceRule)
      .filter(({ style }) => isNeeded(style, withItalic))
      .map((rule) => ({ rule, base: sheet.href ?? document.baseURI })),
  );
  const embedded = await Promise.all(
    faces.map(async ({ rule: { style }, base }) => {
      const address = /url\((["']?)(.*?)\1\)/.exec(style.getPropertyValue('src'))?.[2];
      if (address === undefined) throw new Error('The board font has no file.');
      const data = await dataAddress(new URL(address, base));
      const descriptors = ['font-style', 'font-weight', 'unicode-range'].map(
        (name) => `${name}:${style.getPropertyValue(name)}`,
      );
      return `@font-face{font-family:${fontFamily};${descriptors.join(';')};src:url(${data}) format('woff2')}`;
    }),
  );
  return embedded.join('');
}

function isNeeded(style: CSSStyleDeclaration, withItalic: boolean): boolean {
  const family = style.getPropertyValue('font-family').replace(/["']/g, '');
  const isItalic = style.getPropertyValue('font-style') === 'italic';
  return family === fontFamily && (withItalic || !isItalic);
}

async function dataAddress(file: URL): Promise<string> {
  const response = await fetch(file);
  if (!response.ok) throw new Error('The board font could not be loaded.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  return `data:font/woff2;base64,${bytes.toBase64()}`;
}
