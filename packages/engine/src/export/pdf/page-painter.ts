import type { Rect } from '@zukumi/model';
import { boundsOf, grow, placedAt, transformed, type Matrix } from '../../geometry.ts';
import type { ColorName, DrawGroup, DrawItem, PathCommand } from '../../kinds/draw-item.ts';
import { roundedPath } from '../../kinds/paths.ts';
import { markerShine, toneOnPaper } from '../../render/marker-look.ts';
import { createPalette, type Palette, parseColor, type Rgba } from '../../render/palette.ts';
import { sheetLook } from '../../render/paper-look.ts';
import { outlineOf } from '../../strokes/outline.ts';
import { checkPaths } from '../../text/draw.ts';
import type { ListMarker } from '../../text/lists.ts';
import { Grounds, type Region, regionsOf } from '../grounds.ts';
import { baselineIn, dashesOf, lit, type Look } from '../look.ts';
import { raisedSheet, type SheetShadow } from '../raised-sheet.ts';
import { LinePainter, paintPicture, type TextTools } from './line-painter.ts';
import { decimal } from './pdf-file.ts';
import { operator, type PdfPicture, type Resources } from './resources.ts';

type Item<T extends DrawItem['type']> = Extract<DrawItem, { type: T }>;

/** What only a browser can draw. */
export interface PictureTools extends TextTools {
  /** The visible part of a picture, null if it cannot be shown. */
  drawImage: (item: Item<'image'>) => Promise<PdfPicture | null>;
  drawEmoji: (emoji: string) => PdfPicture;
}

export interface Link {
  readonly href: string;
  /** On the board. */
  readonly rect: Rect;
}

/** Distance of the control points that makes a curve with two of them out of one with one. */
const TWO_THIRDS = 2 / 3;

const UNCHANGED: Matrix = [1, 0, 0, 1, 0, 0];

/** Turns drawings into instructions of a page, in units of the board. */
export class PagePainter {
  readonly #resources: Resources;
  readonly #palette: Palette;
  readonly #tools: PictureTools;
  readonly #lines: LinePainter;
  readonly #isRaised: boolean;
  readonly #grounds: Grounds;

  constructor(resources: Resources, { scheme, notePaper }: Look, tools: PictureTools) {
    this.#resources = resources;
    this.#palette = createPalette(scheme);
    this.#isRaised = notePaper === 'raised';
    this.#grounds = new Grounds(this.#palette, this.#isRaised);
    this.#tools = tools;
    this.#lines = new LinePainter(resources, tools, (color) => this.#fill(color));
  }

  async paint(group: DrawGroup): Promise<string> {
    const { matrix, opacity, items } = group;
    const operators: string[] = [];
    for (const item of items) operators.push(...(await this.#paintItem(item, group)));
    this.#grounds.add(group);
    const place = operator('cm', ...matrix);
    if (opacity === 1) return ['q', place, ...operators, 'Q'].join('\n');
    const whole = await this.#resources.addGroup(operators.join('\n'));
    const state = `/${this.#resources.state(opacity)} gs`;
    return ['q', place, state, `/${whole} Do`, 'Q'].join('\n');
  }

  cover({ x, y, width, height }: Rect): string {
    return [this.#fill('canvas'), operator('re', x, y, width, height), 'f'].join('\n');
  }

  async #paintItem(item: DrawItem, group: DrawGroup): Promise<string[]> {
    switch (item.type) {
      case 'path':
        return this.#paintPath(item);
      case 'paper':
        return this.#isRaised ? this.#paintRaised(item, group) : this.#paintPaper(item);
      case 'ribbon':
        return this.#paintRibbon(item, group);
      case 'image':
        return this.#paintImage(item);
      case 'emoji': {
        const name = await this.#resources.addPicture(this.#tools.drawEmoji(item.emoji));
        return paintPicture(name, { x: 0, y: 0, width: item.size, height: item.size });
      }
      case 'text':
        return this.#paintText(item);
    }
  }

  #paintPath({ path, fill, stroke, opacity = 1 }: Item<'path'>): string[] {
    const hasLine = stroke !== null && stroke.width > 0;
    if (fill === null && !hasLine) return [];
    const filled = hasLine ? 'B' : 'f';
    const finish = fill === null ? 'S' : filled;
    const operators = [
      ...(fill === null ? [] : [this.#fill(fill)]),
      ...(hasLine ? [this.#colored('RG', stroke.color), ...lineLook(path, stroke)] : []),
      ...pathOperators(path),
      finish,
    ];
    if (opacity === 1) return operators;
    return ['q', `/${this.#resources.state(opacity)} gs`, ...operators, 'Q'];
  }

  #paintPaper({ width, height, scale, color }: Item<'paper'>): string[] {
    const sheet = pathOperators(
      roundedPath({ x: 0, y: 0, width, height }, sheetLook.radius * scale),
    );
    const below = roundedPath({ x: 0, y: 1, width, height }, sheetLook.radius * scale);
    return [
      ...this.#shining(this.#palette.shadowNear, [...pathOperators(below), 'f']),
      this.#fill(color),
      ...sheet,
      'f',
      ...this.#paintEdge(sheet, width, scale),
    ];
  }

  async #paintRaised(item: Item<'paper'>, { object, matrix }: DrawGroup): Promise<string[]> {
    const { width, height, scale, color } = item;
    const { outline, light, shadow } = raisedSheet(object, matrix, item);
    const own = parseColor(this.#palette.css(color));
    const paper = this.#resources.shading(
      light.map(({ at, factor }) => ({ at, color: lit(own, factor) })),
    );
    const sheet = pathOperators(outline);
    const below = await this.#resources.addPicture(shadowPicture(shadow, this.#palette.shadowNear));
    return [
      ...paintPicture(below, shadow.rect),
      'q',
      ...sheet,
      'W',
      'n',
      operator('cm', width, 0, 0, height, 0, 0),
      `/${paper} sh`,
      'Q',
      ...this.#paintEdge(sheet, width, scale),
    ];
  }

  #paintEdge(sheet: readonly string[], width: number, scale: number): string[] {
    return [
      'q',
      ...sheet,
      'W',
      'n',
      ...this.#shining(this.#palette.paperEdge, [
        operator('re', 0, 0, width, sheetLook.edge * scale),
        'f',
      ]),
      'Q',
    ];
  }

  #paintRibbon({ points, color, isMarker }: Item<'ribbon'>, group: DrawGroup): string[] {
    const path = outlineOf(points);
    const drawn = [...pathOperators(path), 'f'];
    if (!isMarker) return [this.#fill(color), ...drawn];
    const darkened = [
      'q',
      `/${this.#resources.state(1, 'Darken')} gs`,
      this.#fill(toneOnPaper(color)),
      ...drawn,
      'Q',
    ];
    const shine = markerShine[this.#palette.theme];
    const area = boundsOf(path);
    if (shine === 0 || area === null) return darkened;
    const shining = [
      'q',
      `/${this.#resources.state(1, 'Lighten')} gs`,
      colorOperator('rg', parseColor(this.#palette.css(color)), shine),
      ...drawn,
      'Q',
    ];
    const grounds = this.#grounds.below(group);
    // Painted twice at the same place, both stay as they are.
    return [true, false].flatMap((isBright) =>
      regionsOf(grounds, isBright).flatMap((region) => [
        'q',
        ...clipTo(region, area),
        ...(isBright ? darkened : shining),
        'Q',
      ]),
    );
  }

  async #paintImage(item: Item<'image'>): Promise<string[]> {
    const { width, height } = item;
    const picture = await this.#tools.drawImage(item);
    if (picture === null) return [this.#fill('line'), operator('re', 0, 0, width, height), 'f'];
    const name = await this.#resources.addPicture(picture);
    return paintPicture(name, { x: 0, y: 0, width, height });
  }

  async #paintText(item: Item<'text'>): Promise<string[]> {
    const { text, color, scale } = item;
    const { fontSize, lineHeight, offsetTop, lines } = text.layout;
    const toBaseline = baselineIn(text.layout);
    const operators: string[] = [];
    for (const [index, line] of lines.entries()) {
      const top = offsetTop + index * lineHeight;
      const baseline = top + toBaseline;
      if (line.marker !== null) {
        const { marker, direction } = line;
        const { x: distance, width } = marker;
        const left = direction === 'rtl' ? text.boxWidth - distance - width : distance;
        operators.push(...this.#paintMarker(marker, color, { x: left, y: baseline, fontSize }));
      }
      operators.push(...(await this.#lines.paint({ text, line, top, baseline, color })));
    }
    if (operators.length === 0) return [];
    const [a, b, c, d, x, y] = placedAt(UNCHANGED, item);
    const place = operator('cm', a * scale, b * scale, c * scale, d * scale, x, y);
    return ['q', place, ...operators, 'Q'];
  }

  #paintMarker(
    { type, text, checked }: ListMarker,
    color: ColorName,
    { x, y, fontSize }: { x: number; y: number; fontSize: number },
  ): string[] {
    if (type !== 'check') {
      return [this.#fill(color), ...this.#lines.writeAt(text, 'regular', { x, y, fontSize })];
    }
    return [
      'q',
      operator('cm', fontSize, 0, 0, fontSize, x, y),
      this.#colored('RG', color),
      operator('w', checkPaths.lineWidth),
      '1 J',
      '1 j',
      ...pathOperators(checkPaths.box),
      ...(checked ? pathOperators(checkPaths.tick) : []),
      'S',
      'Q',
    ];
  }

  #fill(color: ColorName): string {
    return this.#colored('rg', color);
  }

  #colored(name: 'rg' | 'RG', color: ColorName): string {
    return colorOperator(name, parseColor(this.#palette.css(color)));
  }

  /** Something in a colour that lets through what lies below it. */
  #shining(color: Rgba, operators: readonly string[]): string[] {
    const state = this.#resources.state(color[3]);
    return ['q', `/${state} gs`, colorOperator('rg', color), ...operators, 'Q'];
  }
}

function shadowPicture({ columns, rows, strengths }: SheetShadow, color: Rgba): PdfPicture {
  const [red, green, blue, alpha] = color.map((part) => Math.round(part * 255));
  const bytes = new Uint8Array(3 * strengths.length);
  for (let index = 0; index < strengths.length; index += 1) {
    bytes.set([red ?? 0, green ?? 0, blue ?? 0], 3 * index);
  }
  return {
    width: columns,
    height: rows,
    colors: { type: 'rgb', bytes },
    alpha: Uint8Array.from(strengths, (strength) =>
      Math.min(255, Math.round((alpha ?? 0) * strength)),
    ),
  };
}

/** The links of a drawing, each as large as its characters in one line. */
export function linksOf({ matrix, items }: DrawGroup): Link[] {
  return items.flatMap((item) => {
    if (item.type !== 'text') return [];
    const { layout, boxWidth } = item.text;
    const corner = placedAt(matrix, item);
    return layout.lines.flatMap((line, index) => {
      let reached = line.inset;
      return line.parts.flatMap(({ start, look, width }): Link[] => {
        const left = line.direction === 'rtl' ? boxWidth - reached - width : reached;
        reached += width;
        if (look.href === null || start >= line.end) return [];
        const top = layout.offsetTop + index * layout.lineHeight;
        const corners = [
          [left, top],
          [left + width, top],
          [left, top + layout.lineHeight],
          [left + width, top + layout.lineHeight],
        ].map(([x = 0, y = 0]) => transformed(corner, { x: x * item.scale, y: y * item.scale }));
        const xs = corners.map(({ x }) => x);
        const ys = corners.map(({ y }) => y);
        const [x, y] = [Math.min(...xs), Math.min(...ys)];
        const rect = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
        return [{ href: look.href, rect }];
      });
    });
  });
}

/** Lets everything after it appear only within a region. */
function clipTo({ inside, outside }: Region, area: Rect): string[] {
  const { x, y, width, height } = grow(area, 1);
  return [
    ...(inside === null ? [] : [...pathOperators(inside), 'W', 'n']),
    ...outside.flatMap((path) => [
      operator('re', x, y, width, height),
      ...pathOperators(path),
      'W*',
      'n',
    ]),
  ];
}

function colorOperator(name: 'rg' | 'RG', [red, green, blue]: Rgba, light = 1): string {
  return operator(name, red * light, green * light, blue * light);
}

function lineLook(
  path: readonly PathCommand[],
  stroke: NonNullable<Item<'path'>['stroke']>,
): string[] {
  const dashes = dashesOf(path, stroke);
  const pattern = dashes === null ? '' : [dashes.dash, dashes.gap].map(decimal).join(' ');
  return [
    operator('w', stroke.width),
    '1 j',
    stroke.style === 'dashed' ? '0 J' : '1 J',
    operator('d', `[${pattern}]`, dashes?.offset ?? 0),
  ];
}

export function pathOperators(path: readonly PathCommand[]): string[] {
  let [x, y] = [0, 0];
  const operatorOf = (command: PathCommand): string => {
    switch (command[0]) {
      case 'M':
      case 'L': {
        [, x, y] = command;
        return operator(command[0] === 'M' ? 'm' : 'l', x, y);
      }
      case 'Q': {
        const [, a, b, endX, endY] = command;
        const first = [x + TWO_THIRDS * (a - x), y + TWO_THIRDS * (b - y)];
        const second = [endX + TWO_THIRDS * (a - endX), endY + TWO_THIRDS * (b - endY)];
        [x, y] = [endX, endY];
        return operator('c', ...first, ...second, x, y);
      }
      case 'C': {
        const [, ...points] = command;
        [, , , , x, y] = points;
        return operator('c', ...points);
      }
      case 'Z':
        return 'h';
    }
  };
  return path.map(operatorOf);
}
