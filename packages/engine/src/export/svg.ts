import { tokens } from '@zukumi/design';
import type { Language, Rect } from '@zukumi/model';
import type { Theme } from '../contract.ts';
import type {
  ColorName,
  DrawGroup,
  DrawItem,
  PathCommand,
  RibbonItem,
} from '../kinds/draw-item.ts';
import { inkWithin } from '../kinds/ink-name.ts';
import { pathData, rounded } from '../kinds/paths.ts';
import { createPalette, lastingColor, parseColor } from '../render/palette.ts';
import { paperLook, sheetLook } from '../render/paper-look.ts';
import { outlineOf } from '../strokes/outline.ts';
import { checkPaths, type ListMarker, sizeOfRun, type StyledRun } from '../text/index.ts';
import { BOARD_FONT, CODE_FONT, familyOf } from '../text/measure.ts';
import { Grounds } from './grounds.ts';
import { baselineIn, capOf, dashesOf, type Look } from './look.ts';
import { raisedSheet } from './raised-sheet.ts';
import { spansOf } from './spans.ts';
import {
  type Attributes,
  element,
  escaped,
  hexOf,
  type Paint,
  type PaintName,
  transformOf,
} from './svg-element.ts';
import { isMarkerLine, markerElements } from './svg-markers.ts';

/** The part of a stored picture that an object shows. */
export type PicturePart = Pick<Extract<DrawItem, { type: 'image' }>, 'media' | 'crop'>;

export interface SvgOptions {
  /** The part of the board to show. */
  readonly view: Rect;
  /** Variables follow the page the picture is part of, a theme makes it independent. */
  readonly colors: 'css_variables' | Theme;
  readonly background: boolean;
  /** Read out in place of the picture. Without a title assistive technology skips it. */
  readonly title: string | null;
  readonly language: Language;
  /** Address of the visible part of a picture and nothing else, null if it cannot be shown. */
  pictureOf: (picture: PicturePart) => string | null;
  /** Whether the lower corners of notes stand off the board. Flat if not given. */
  readonly notePaper?: Look['notePaper'];
  /** Style sheet with the board font, for a file that has to bring it along. */
  readonly fonts?: string | null;
}

type TextItem = Extract<DrawItem, { type: 'text' }>;
type PathItem = Extract<DrawItem, { type: 'path' }>;
type PaperItem = Extract<DrawItem, { type: 'paper' }>;
type ImageItem = Extract<DrawItem, { type: 'image' }>;
type EmojiItem = Extract<DrawItem, { type: 'emoji' }>;

/** Size of the letter in relation to the square around an emoji. */
const EMOJI_SHARE = 0.8;
const SHADOW_LAYERS = paperLook.shadowStrength;
/** Draws objects as an SVG document with real text, from bottom to top. */
export function toSvg(list: readonly DrawGroup[], options: SvgOptions): string {
  const { view, title, language, fonts = null } = options;
  const paint = painterFor(options.colors);
  const looks: Looks = {
    paint,
    colors: options.colors,
    pictureOf: (picture) => options.pictureOf(picture),
    isRaised: options.notePaper === 'raised',
    // Within a page the element around the picture decides what happens on a click.
    hasLinks: options.colors !== 'css_variables',
  };
  const isDecorative: Attributes = title === null ? { 'aria-hidden': 'true' } : { role: 'img' };
  return element(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: [view.x, view.y, view.width, view.height].map(rounded).join(' '),
      width: view.width,
      height: view.height,
      lang: language,
      'xml:space': 'preserve',
      'font-family': familyOf('regular'),
      'font-weight': BOARD_FONT.fontWeight,
      ...isDecorative,
    },
    [
      ...(title === null ? [] : [element('title', {}, [escaped(title)])]),
      ...(fonts === null ? [] : [element('style', {}, [escaped(fonts)])]),
      ...(options.background ? [element('rect', { ...view, ...paint('fill', 'canvas') })] : []),
      ...groupElements(list, looks),
    ],
  );
}

/** How drawings turn into elements in this document. */
interface Looks {
  readonly paint: Paint;
  readonly colors: SvgOptions['colors'];
  readonly pictureOf: SvgOptions['pictureOf'];
  readonly isRaised: boolean;
  readonly hasLinks: boolean;
}

function painterFor(colors: SvgOptions['colors']): Paint {
  if (colors === 'css_variables') {
    return (property, name) => ({
      [property]: lastingColor(name) ?? `var(--zk-color-${name})`,
    });
  }
  const palette = createPalette(colors);
  const valueOf = (name: PaintName): string => {
    if (name === 'shadow-near') return tokens.colors[colors].shadowNear;
    return name === 'note-edge-shade' ? tokens.colors.note[colors].edgeShade : palette.css(name);
  };
  return (property, name) => {
    const [red, green, blue, alpha] = parseColor(valueOf(name));
    const color = { [property]: hexOf([red, green, blue, 1]) };
    return alpha === 1 ? color : { ...color, [`${property}-opacity`]: alpha };
  };
}

function groupElements(list: readonly DrawGroup[], looks: Looks): string[] {
  const { colors, isRaised, paint } = looks;
  // Within a page its style sheet says how, because attributes with styles are not allowed there.
  if (colors === 'css_variables') return list.map((group) => groupElement(group, looks));
  const palette = createPalette(colors);
  const known = new Grounds(palette, isRaised);
  return list.flatMap((group) => {
    const others = group.items.filter((item) => !isMarkerLine(item));
    const markers = group.items
      .filter(isMarkerLine)
      .flatMap((item) =>
        markerElements(item, group, { palette, paint, below: known.below(group) }),
      );
    known.add(group);
    const rest = others.length === 0 && markers.length > 0 ? [] : [{ ...group, items: others }];
    return [...rest.map((each) => groupElement(each, looks)), ...markers];
  });
}

function groupElement(group: DrawGroup, looks: Looks): string {
  const { matrix, opacity, items } = group;
  return element(
    'g',
    {
      transform: transformOf(matrix),
      ...(opacity === 1 ? {} : { opacity }),
    },
    items.flatMap((item) => itemElements(item, group, looks)),
  );
}

function itemElements(item: DrawItem, group: DrawGroup, looks: Looks): string | string[] {
  const { paint } = looks;
  switch (item.type) {
    case 'path':
      return pathElement(item, paint);
    case 'paper':
      return looks.isRaised ? raisedElements(item, group, paint) : paperElements(item, paint);
    case 'ribbon':
      return ribbonElements(item, paint);
    case 'image':
      return imageElement(item, looks);
    case 'emoji':
      return emojiElement(item);
    case 'portrait':
      return [];
    case 'text':
      return textElements(item, looks);
  }
}

function pathElement({ path, fill, stroke, opacity = 1 }: PathItem, paint: Paint): string {
  return element('path', {
    d: pathData(path),
    ...(opacity === 1 ? {} : { opacity }),
    ...(fill === null ? { fill: 'none' } : paint('fill', fill)),
    ...(stroke === null || stroke.width === 0
      ? {}
      : {
          ...paint('stroke', stroke.color),
          'stroke-width': stroke.width,
          'stroke-linejoin': 'round',
          'stroke-linecap': capOf(stroke),
          ...dashAttributes(path, stroke),
        }),
  });
}

/** The usual rule for filling, which fills an outline that crosses itself completely. */
function ribbonElements({ points, color, isMarker }: RibbonItem, paint: Paint): string[] {
  const shape = { d: pathData(outlineOf(points)), ...paint('fill', color) };
  if (!isMarker) return [element('path', shape)];
  return ['zk-marker', 'zk-marker-shine'].map((name) => element('path', { ...shape, class: name }));
}

function imageElement(item: ImageItem, { paint, pictureOf }: Looks): string {
  const { width, height } = item;
  const href = pictureOf(item);
  if (href === null) return element('rect', { width, height, ...paint('fill', 'line') });
  return element('image', { href, width, height, preserveAspectRatio: 'none' });
}

function emojiElement({ emoji, size }: EmojiItem): string {
  return element(
    'text',
    {
      x: size / 2,
      y: size / 2,
      'font-size': size * EMOJI_SHARE,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    },
    [escaped(emoji)],
  );
}

function dashAttributes(
  path: readonly PathCommand[],
  stroke: NonNullable<PathItem['stroke']>,
): Attributes {
  const dashes = dashesOf(path, stroke);
  if (dashes === null) return {};
  return {
    'stroke-dasharray': dashes.pattern.map(rounded).join(' '),
    'stroke-dashoffset': dashes.offset,
  };
}

/** The shadow is not blurred, which nobody sees at one unit. */
function paperElements({ width, height, scale, color }: PaperItem, paint: Paint): string[] {
  const radius = sheetLook.radius * scale;
  const sheet = { width, height, rx: radius };
  const edge = sheetLook.edge * scale;
  const right = width - radius;
  const arc = `a${[radius, radius, 0, 0, 1].map(rounded).join(' ')} `;
  const corners = [
    `M0 ${rounded(edge)}V${rounded(radius)}`,
    `${arc}${rounded(radius)} ${rounded(-radius)}`,
    `H${rounded(right)}`,
    `${arc}${rounded(radius)} ${rounded(radius)}`,
    `V${rounded(edge)}Z`,
  ];
  return [
    element('rect', { y: 1, ...sheet, ...paint('fill', 'shadow-near') }),
    element('rect', { ...sheet, ...paint('fill', color) }),
    element('path', { d: corners.join(''), ...paint('fill', 'note-edge-shade') }),
  ];
}

/** The names of its parts contain the object, because all pictures of a page share their names. */
function raisedElements(item: PaperItem, { object, matrix }: DrawGroup, paint: Paint): string[] {
  const { width, scale, color } = item;
  const { outline, light, softness, thrown } = raisedSheet(object, matrix, item);
  const [lightName, shadowName, sheetName] = ['light', 'shadow', 'sheet'].map(
    (part) => `${part}-${object}`,
  );
  const d = pathData(outline);
  return [
    element('defs', {}, [
      element(
        'linearGradient',
        { id: lightName ?? '', x1: 0, y1: 0, x2: 0, y2: 1 },
        light.map(({ at, factor }) =>
          element('stop', {
            offset: at,
            'stop-color': factor < 1 ? 'black' : 'white',
            'stop-opacity': Math.abs(1 - factor),
          }),
        ),
      ),
      element(
        'filter',
        { id: shadowName ?? '', x: '-50%', y: '-50%', width: '200%', height: '200%' },
        [element('feGaussianBlur', { stdDeviation: softness })],
      ),
      element('clipPath', { id: sheetName ?? '' }, [element('path', { d })]),
    ]),
    // It is stronger than the shadow of a flat sheet, so it lies there twice.
    ...Array.from({ length: SHADOW_LAYERS }, () =>
      element('path', {
        d: pathData(thrown),
        ...paint('fill', 'shadow-near'),
        filter: `url(#${shadowName ?? ''})`,
      }),
    ),
    element('path', { d, ...paint('fill', color) }),
    element('path', { d, fill: `url(#${lightName ?? ''})` }),
    element('rect', {
      width,
      height: sheetLook.edge * scale,
      'clip-path': `url(#${sheetName ?? ''})`,
      ...paint('fill', 'note-edge-shade'),
    }),
  ];
}

function textElements(item: TextItem, looks: Looks): string[] {
  const { turn = 0, x, y } = item;
  const lines = lineElements(item, looks);
  if (turn === 0) return lines;
  const angle = (turn * 180) / Math.PI;
  return [element('g', { transform: `rotate(${[angle, x, y].map(rounded).join(' ')})` }, lines)];
}

function lineElements(
  { text, color, x, y, scale }: TextItem,
  { paint, hasLinks }: Looks,
): string[] {
  const { fontSize, offsetTop, lines } = text.layout;
  return lines.flatMap((line) => {
    const isLeftToRight = line.direction === 'ltr';
    const placeOf = (distance: number): number =>
      x + (isLeftToRight ? distance : text.boxWidth - distance) * scale;
    const common = {
      y: y + (offsetTop + line.top + baselineIn(line)) * scale,
      'font-size': fontSize * scale,
      ...paint('fill', color),
      ...(isLeftToRight ? {} : { direction: 'rtl' }),
    };
    const marker = line.marker === null ? [] : [markerElement(line.marker, common, placeOf)];
    const spans = spansOf(line, text.paragraphs[line.paragraph] ?? '').map((span) => ({
      content: [escaped(span.content)],
      href: hasLinks ? span.look.href : null,
      attributes: {
        // Stretching would tear joined letters apart. A length keeps every other text at its laid
        // out width, even if another font has to stand in.
        ...(isLeftToRight && {
          x: placeOf(span.start),
          textLength: span.width * scale,
          lengthAdjust: 'spacing',
        }),
        ...(span.look.share !== undefined && {
          'font-size': sizeOfRun(span.look, fontSize) * scale,
        }),
        ...lookAttributes(span.look, color, paint),
      },
    }));
    const [first] = spans;
    if (first === undefined) return marker;
    // One element per line, so that people can select and search it as a whole.
    const start = { x: placeOf(line.inset), ...common };
    return [
      ...marker,
      spans.length === 1
        ? linked(first.href, element('text', { ...start, ...first.attributes }, first.content))
        : element(
            'text',
            start,
            spans.map(({ href, attributes, content }) =>
              linked(href, element('tspan', attributes, content)),
            ),
          ),
    ];
  });
}

function linked(href: string | null, content: string): string {
  return href === null ? content : element('a', { href }, [content]);
}

function lookAttributes(
  { face, color, underline, strike, href }: StyledRun,
  text: ColorName,
  paint: Paint,
): Attributes {
  const lines = [
    ...(underline || href !== null ? ['underline'] : []),
    ...(strike ? ['line-through'] : []),
  ];
  return {
    ...(face === 'mono' && { 'font-family': familyOf(face), 'font-weight': CODE_FONT.fontWeight }),
    ...(face.startsWith('bold') && { 'font-weight': BOARD_FONT.boldWeight }),
    ...(face.endsWith('italic') && { 'font-style': 'italic' }),
    ...(color !== null && paint('fill', inkWithin(text, color))),
    ...(lines.length > 0 && { 'text-decoration': lines.join(' ') }),
  };
}

function markerElement(
  { type, text, x, width, checked }: ListMarker,
  common: Attributes & { readonly y: number; readonly 'font-size': number },
  placeOf: (distance: number) => number,
): string {
  if (type !== 'check') return element('text', { x: placeOf(x), ...common }, [escaped(text)]);
  const { y, 'font-size': size, direction, fill, ...look } = common;
  const left = placeOf(direction === 'rtl' ? x + width : x);
  return element('path', {
    d: pathData(checkPaths.box) + (checked ? pathData(checkPaths.tick) : ''),
    transform: `translate(${rounded(left)} ${rounded(y)}) scale(${rounded(size)})`,
    fill: 'none',
    stroke: fill ?? 'none',
    'stroke-width': checkPaths.lineWidth,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    ...look,
  });
}
