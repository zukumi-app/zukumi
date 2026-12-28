import type { Matrix } from '../geometry.ts';
import type { ColorName } from '../kinds/draw-item.ts';
import { rounded } from '../kinds/paths.ts';
import type { Rgba } from '../render/palette.ts';

export type Attributes = Readonly<Record<string, string | number>>;
/** A colour of the drawings, or one that only paper needs. */
export type PaintName = ColorName | 'shadow-near' | 'note-edge-shade';
export type Paint = (property: 'fill' | 'stroke', name: PaintName) => Attributes;

/** Characters that XML does not allow, not even escaped. */
const FORBIDDEN = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;
const escapes: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

/** The content has to be markup or escaped already. */
export function element(
  name: string,
  attributes: Attributes,
  content: readonly string[] = [],
): string {
  const list = Object.entries(attributes).map(
    ([key, value]) => ` ${key}="${typeof value === 'number' ? rounded(value) : escaped(value)}"`,
  );
  const start = `<${name}${list.join('')}`;
  return content.length === 0 ? `${start}/>` : `${start}>${content.join('')}</${name}>`;
}

export function escaped(text: string): string {
  return text
    .replace(FORBIDDEN, '')
    .replace(/[&<>"]/g, (character) => escapes[character] ?? character);
}

export function hexOf([red, green, blue]: Rgba): string {
  const digits = [red, green, blue].map((part) =>
    Math.round(part * 255)
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${digits.join('')}`;
}

export function transformOf(matrix: Matrix): string {
  return `matrix(${matrix.map(rounded).join(' ')})`;
}
