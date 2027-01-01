import type { Sheet } from '@zukumi/engine/export';

export interface PrintedSheet {
  readonly sheet: Pick<Sheet, 'paper' | 'picture' | 'view'>;
  readonly content: Blob;
}

/** Removes what was printed last. */
let clearLast: () => void = () => undefined;

/**
 * Opens the dialog of the system for printing. The printer gets these sheets and nothing else of the
 * page. Browsers do not agree on whether they wait here until the dialog is closed.
 */
export async function printSheets(
  sheets: readonly PrintedSheet[],
  /** Asked at the last moment, because pictures take their time. */
  mayPrint: () => boolean,
): Promise<void> {
  clearLast();
  const root = document.createElement('div');
  root.className = 'print-sheets';
  root.ariaHidden = 'true';
  const style = document.createElement('style');
  style.textContent = rulesFor(sheets.map(({ sheet }) => sheet));
  root.append(style);
  const images = sheets.map(({ sheet: { paper, picture }, content }) => {
    const image = new Image();
    image.src = URL.createObjectURL(content);
    image.style.width = `${String(picture.width)}mm`;
    image.style.height = `${String(picture.height)}mm`;
    const page = document.createElement('div');
    page.className = turnOf(paper);
    page.append(image);
    root.append(page);
    return image;
  });
  const clear = (): void => {
    root.remove();
    for (const { src } of images) URL.revokeObjectURL(src);
  };
  clearLast = clear;
  try {
    await Promise.all(images.map((image) => image.decode()));
    if (clearLast !== clear) throw new Error('Something else is being printed by now.');
    if (!mayPrint()) throw new Error('The sheets show what may no longer be printed.');
    document.body.append(root);
    globalThis.addEventListener('afterprint', clear, { once: true });
    globalThis.print();
  } catch (error) {
    clear();
    throw error;
  }
}

type Turn = 'across' | 'upright';

function turnOf({ width, height }: Sheet['paper']): Turn {
  return width > height ? 'across' : 'upright';
}

/** Browsers that know only one size for all pages take that of the first sheet. */
export function rulesFor(sheets: readonly Pick<Sheet, 'paper'>[]): string {
  const [first] = sheets;
  if (first === undefined) throw new Error('There is nothing to print.');
  const papers = new Map(sheets.map(({ paper }) => [turnOf(paper), paper]));
  const sizeOf = ({ width, height }: Sheet['paper']): string =>
    `size: ${String(width)}mm ${String(height)}mm; margin: 0;`;
  return [
    `@page { ${sizeOf(first.paper)} }`,
    ...[...papers].flatMap(([turn, paper]) => [
      `@page ${turn} { ${sizeOf(paper)} }`,
      // A little less than the page, or rounding would lead to an empty one after it.
      `.print-sheets > .${turn} { page: ${turn}; width: ${String(paper.width)}mm; height: ${String(paper.height - 0.5)}mm; }`,
    ]),
    '@media screen { .print-sheets { display: none; } }',
    '@media print {',
    '  html, body { height: auto; margin: 0; overflow: visible; background: none; }',
    '  body > :not(.print-sheets) { display: none !important; }',
    '  .print-sheets > div { display: grid; overflow: hidden; place-items: center; }',
    '  .print-sheets > div:not(:last-child) { break-after: page; }',
    '}',
  ].join('\n');
}
