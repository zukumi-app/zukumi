import { readFile } from 'node:fs/promises';
import { readInstance } from './font/instance.ts';
import { renderGlyphs } from './glyphs.ts';
import type { readTokens } from './tokens.ts';

/** The files of the font, which the user interface loads as well. */
const fonts = new URL(
  '../../../apps/web/node_modules/@fontsource-variable/figtree/files/',
  import.meta.url,
);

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

/** The outlines of the board font as one module for each face. */
export async function renderFaces({
  regular,
  bold,
}: BoardWeights): Promise<Record<string, string>> {
  return {
    'glyphs/regular.ts': await renderFace('normal', regular),
    'glyphs/bold.ts': await renderFace('normal', bold),
    'glyphs/italic.ts': await renderFace('italic', regular),
    'glyphs/bold-italic.ts': await renderFace('italic', bold),
  };
}

async function renderFace(style: 'normal' | 'italic', weight: number): Promise<string> {
  const files = await Promise.all(
    ['latin', 'latin-ext'].map((part) =>
      readFile(new URL(`figtree-${part}-wght-${style}.woff2`, fonts)),
    ),
  );
  return renderGlyphs(files.map((file) => readInstance(file, weight)));
}
