import { tokens } from '@zukumi/design';
import type { PersonColor } from '@zukumi/model';
import type { Palette } from '../render/palette.ts';

/**
 * Creates an element. Styles are set as properties, because the page may forbid style elements and
 * attributes.
 */
export function createElement(
  document: Document,
  style: string,
  attributes: Readonly<Record<string, string>> = {},
): HTMLElement {
  const element = document.createElement('div');
  element.style.cssText = style;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

const SVG = 'http://www.w3.org/2000/svg';

export function createSvg(document: Document, name: 'svg' | 'path', style: string): SVGElement {
  const element = document.createElementNS(SVG, name);
  element.style.cssText = style;
  return element;
}

export function createIcon(
  document: Document,
  { path, width, height }: { path: string; width: number; height: number },
  style: string,
): SVGElement {
  const size = `width:${String(width)}px;height:${String(height)}px;flex:none;`;
  const icon = createSvg(document, 'svg', `${size}${style}`);
  icon.setAttribute('viewBox', `0 0 ${String(width)} ${String(height)}`);
  const line = createSvg(document, 'path', '');
  line.setAttribute('d', path);
  icon.append(line);
  return icon;
}

const { tiny } = tokens.typography;

/** A small plate in the colour of a person. */
export function plateStyle(color: PersonColor, palette: Palette): string {
  const { colors, rounded, spacing } = tokens;
  // Some of the colours are too dark for a dark board on their own.
  const rim = palette.theme === 'dark' ? `box-shadow:0 0 0 1px ${palette.css('ink')};` : '';
  return (
    `display:flex;align-items:center;gap:${String(spacing[1])}px;${rim}` +
    `padding:2px ${String(spacing[2])}px;border-radius:${String(rounded.full)}px;` +
    `background:${palette.css(`person-${color}`)};color:${colors.person.onPerson};` +
    `font:${String(tiny.fontWeight)} ${String(tiny.fontSize)}px/${String(tiny.lineHeight)} "${tiny.fontFamily}";` +
    'white-space:nowrap;'
  );
}
