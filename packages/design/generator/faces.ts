import { readFile } from 'node:fs/promises';
import { type FontInstance, readInstance } from './font/instance.ts';
import { type Origin, renderGlyphs } from './glyphs.ts';
import type { readTokens } from './tokens.ts';

/** The files of the fonts, which the user interface loads as well. */
const packages = new URL('../../../apps/web/node_modules/', import.meta.url);
const figtree = new URL('@fontsource-variable/figtree/files/', packages);
const codeFont = new URL('@fontsource/source-code-pro/files/', packages);

const boardOrigin: Origin = {
  font: 'Figtree',
  copyright: '2022 The Figtree Project Authors (https://github.com/erikdkennedy/figtree)',
};
const codeOrigin: Origin = {
  font: 'Source Code Pro',
  copyright: "2023 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'",
};
const codeWeight = 400;

export interface BoardWeights {
  readonly regular: number;
  readonly bold: number;
}

export function boardWeights({ typography }: ReturnType<typeof readTokens>): BoardWeights {
  const board = typeof typography === 'object' ? typography['board'] : undefined;
  const { fontWeight, boldWeight } = typeof board === 'object' ? board : {};
  if (typeof fontWeight !== 'number' || typeof boldWeight !== 'number') {
    throw new Error('The design document lacks the weights of the text on the board.');
  }
  return { regular: fontWeight, bold: boldWeight };
}

/** The outlines of the fonts on the board as one module for each face. */
export async function renderFaces({
  regular,
  bold,
}: BoardWeights): Promise<Record<string, string>> {
  return {
    'glyphs/regular.ts': await renderFace('normal', regular),
    'glyphs/bold.ts': await renderFace('normal', bold),
    'glyphs/italic.ts': await renderFace('italic', regular),
    'glyphs/bold-italic.ts': await renderFace('italic', bold),
    'glyphs/mono.ts': await renderCode(),
  };
}

async function renderFace(style: 'normal' | 'italic', weight: number): Promise<string> {
  return renderGlyphs(await readBoardFont(style, weight), boardOrigin);
}

/** Only the characters of the board font. A document shows all others as a picture anyway. */
async function renderCode(): Promise<string> {
  const board = await readBoardFont('normal', codeWeight);
  const files = await readParts(
    (part) => new URL(`source-code-pro-${part}-${String(codeWeight)}-normal.woff2`, codeFont),
    codeWeight,
  );
  const known = files.map((file) => ({
    ...file,
    glyphs: new Map(
      [...file.glyphs].filter(([code]) => board.some(({ glyphs }) => glyphs.has(code))),
    ),
  }));
  return renderGlyphs(known, codeOrigin);
}

function readBoardFont(style: 'normal' | 'italic', weight: number): Promise<FontInstance[]> {
  return readParts((part) => new URL(`figtree-${part}-wght-${style}.woff2`, figtree), weight);
}

function readParts(addressOf: (part: string) => URL, weight: number): Promise<FontInstance[]> {
  return Promise.all(
    ['latin', 'latin-ext'].map(async (part) =>
      readInstance(await readFile(addressOf(part)), weight),
    ),
  );
}
