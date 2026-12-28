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

export interface Icon {
  readonly path: string;
  readonly width: number;
  readonly height: number;
}

export function createIcon(
  document: Document,
  { path, width, height }: Icon,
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
