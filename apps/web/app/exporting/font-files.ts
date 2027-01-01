import { tokens } from '@zukumi/design';
import type { StyledRun } from '@zukumi/engine';

type Face = StyledRun['face'];

const { board, code } = tokens.typography;

/** A file of a font on the board with what the style sheet says about it. */
export interface FontFile {
  readonly family: string;
  readonly style: string;
  readonly weight: string;
  readonly unicodeRange: string;
  readonly data: ArrayBuffer;
}

/** What is read of a style sheet. */
interface Sheet {
  readonly href: string | null;
  readonly cssRules: Iterable<object>;
}

/** What the page has of the fonts on the board, as far as these faces need it. */
export async function fontFiles(
  sheets: Iterable<Sheet>,
  faces: ReadonlySet<Face>,
): Promise<FontFile[]> {
  const rules = [...sheets].flatMap((sheet) =>
    [...sheet.cssRules]
      .filter((rule) => rule instanceof CSSFontFaceRule)
      .filter(({ style }) => isNeeded(style, faces))
      .map((rule) => ({ rule, base: sheet.href ?? document.baseURI })),
  );
  return Promise.all(
    rules.map(async ({ rule: { style }, base }) => {
      const address = /url\((["']?)(.*?)\1\)/.exec(style.getPropertyValue('src'))?.[2];
      if (address === undefined) throw new Error('The board font has no file.');
      return {
        family: familyIn(style),
        style: style.getPropertyValue('font-style'),
        weight: style.getPropertyValue('font-weight'),
        unicodeRange: style.getPropertyValue('unicode-range'),
        data: await bytesOf(new URL(address, base)),
      };
    }),
  );
}

function familyIn(style: CSSStyleDeclaration): string {
  return style.getPropertyValue('font-family').replace(/["']/g, '');
}

function isNeeded(style: CSSStyleDeclaration, faces: ReadonlySet<Face>): boolean {
  const family = familyIn(style);
  if (family === code.fontFamily) return faces.has('mono');
  const isItalic = style.getPropertyValue('font-style') === 'italic';
  const withItalic = faces.has('italic') || faces.has('bold_italic');
  return family === board.fontFamily && (withItalic || !isItalic);
}

async function bytesOf(file: URL): Promise<ArrayBuffer> {
  const response = await fetch(file);
  if (!response.ok) throw new Error('The board font could not be loaded.');
  return response.arrayBuffer();
}

/** The style sheet of fonts with the files in it, so that a drawing looks the same on every device. */
export function embeddedFonts(files: readonly FontFile[]): string {
  return files
    .map(({ family, style, weight, unicodeRange, data }) => {
      const descriptors = `font-style:${style};font-weight:${weight};unicode-range:${unicodeRange}`;
      const address = `data:font/woff2;base64,${new Uint8Array(data).toBase64()}`;
      return `@font-face{font-family:${family};${descriptors};src:url(${address}) format('woff2')}`;
    })
    .join('');
}

/** Makes fonts known where no style sheet does. */
export async function addFonts(
  known: Pick<FontFaceSet, 'add'>,
  files: readonly FontFile[],
): Promise<void> {
  await Promise.all(
    files.map(async ({ family, data, ...descriptors }) => {
      const face = new FontFace(family, data, descriptors);
      known.add(await face.load());
    }),
  );
}
