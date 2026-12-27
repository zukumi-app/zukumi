import {
  type coats,
  figureLabel,
  figureLook,
  type hats,
  type Id,
  kinds,
  type ObjectOf,
} from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize, lineHeightOf } from '../text/index.ts';
import type { ColorName, DrawItem, PathCommand } from './draw-item.ts';
import { figureDrawing as DRAWING } from './figure-size.ts';
import type { Figure, KindView } from './kind-view.ts';
import { oneLine } from './one-line.ts';
import { ellipsePath, placedPath } from './paths.ts';

type Paths = readonly (readonly PathCommand[])[];

const FONT_SIZE = 16;
const LINE_HEIGHT = lineHeightOf(FONT_SIZE);
const FOLD_OPACITY = 0.2;
/** Of the figure of somebody who is not here. The name stays readable. */
const AWAY_OPACITY = 0.45;

const cape: PathCommand[] = [['M', 24, 20], ['L', 43, 54], ['L', 5, 54], ['Z']];
const coat: PathCommand[] = [['M', 17, 24], ['L', 31, 24], ['L', 40, 54], ['L', 8, 54], ['Z']];
const robe: PathCommand[] = [
  ['M', 24, 20],
  ['C', 32, 22, 37, 28, 38, 54],
  ['L', 10, 54],
  ['C', 11, 28, 16, 22, 24, 20],
  ['Z'],
];
const coatPaths: Readonly<Record<(typeof coats)[number], PathCommand[]>> = { cape, coat, robe };

/** The half that lies in the shade. */
const foldPaths: Readonly<Record<(typeof coats)[number], PathCommand[]>> = {
  cape: [['M', 24, 20], ['L', 43, 54], ['L', 24, 54], ['Z']],
  coat: [['M', 24, 24], ['L', 31, 24], ['L', 40, 54], ['L', 24, 54], ['Z']],
  robe: [['M', 24, 20], ['C', 32, 22, 37, 28, 38, 54], ['L', 24, 54], ['Z']],
};

const hatPaths: Readonly<Record<(typeof hats)[number], Paths>> = {
  brim: [
    [
      ['M', 11, 12.5],
      ['L', 37, 12.5],
      ['L', 32.5, 9.5],
      ['L', 31, 3],
      ['L', 17, 3],
      ['L', 15.5, 9.5],
      ['Z'],
    ],
  ],
  beret: [[['M', 13, 12], ['C', 10, 4, 34, -1, 37, 9], ['C', 30, 13, 20, 13, 13, 12], ['Z']]],
  knitted: [
    [['M', 14, 13.5], ['C', 14, 7.7, 18.48, 3, 24, 3], ['C', 29.52, 3, 34, 7.7, 34, 13.5], ['Z']],
  ],
  paper: [[['M', 10.5, 13], ['L', 24, 1], ['L', 37.5, 13], ['Z']]],
  bun: [
    [
      ['M', 14.5, 13.5],
      ['C', 14.5, 8.53, 18.75, 4.5, 24, 4.5],
      ['C', 29.25, 4.5, 33.5, 8.53, 33.5, 13.5],
      ['C', 27.5, 9.5, 20.5, 9.5, 14.5, 13.5],
      ['Z'],
    ],
    ellipsePath({ x: 19.5, y: 0.5, width: 9, height: 7 }),
  ],
};

/** Without a hat, as nobody has it, so that nobody is recognised by it. */
const NOBODY = { coat: 'robe', hat: null } as const;

function sizeOf({ props }: ObjectOf<'person_figure'>): { width: number; height: number } {
  const { width, height } = kinds.person_figure.size(props);
  return { width, height: Number(height) };
}

/** A figure whose middle is at `center`, from `y` down. Without anything known it is nobody's. */
export function figureItems(
  person: Id,
  shown: Pick<Figure, 'color'> | null,
  { center, y, height, opacity }: { center: number; y: number; height: number; opacity: number },
): DrawItem[] {
  const scale = height / DRAWING.height;
  const by = { x: center - DRAWING.middle * scale, y };
  const part = (
    path: readonly PathCommand[],
    fill: ColorName | null,
    stroke: { color: ColorName; width: number } | null = null,
    strength = 1,
  ): DrawItem => ({
    type: 'path',
    path: placedPath(path, scale, by),
    fill,
    stroke: stroke === null ? null : { ...stroke, width: stroke.width * scale, style: 'solid' },
    opacity: opacity * strength,
  });
  const circle = (x: number, at: number, radius: number): PathCommand[] =>
    ellipsePath({ x: x - radius, y: at - radius, width: 2 * radius, height: 2 * radius });

  const known = shown?.color ?? null;
  const color: ColorName = known === null ? 'ink-soft' : `person-${known}`;
  const look = shown === null ? NOBODY : figureLook(person);
  const hat = look.hat === null ? [] : hatPaths[look.hat];
  return [
    // Behind the coat, because a line takes the place of the fill below it, even an invisible one.
    part(coatPaths[look.coat], null, { color: 'person-edge', width: 1 }),
    part(coatPaths[look.coat], color),
    part(foldPaths[look.coat], 'note-ink', null, FOLD_OPACITY),
    part(circle(24, 17, 9.5), 'note-sand'),
    part(circle(20.8, 18, 1.1), 'note-ink'),
    part(circle(27.2, 18, 1.1), 'note-ink'),
    ...hat.map((path) => part(path, color, { color: 'note-sand', width: 0.8 })),
  ];
}

export const personFigureView: KindView<'person_figure'> = {
  captions({ props: { person } }, tools): Readonly<Record<string, string>> {
    const { label = '', remark = '' } = tools.figureOf?.(person) ?? {};
    return {
      ...(label === '' ? {} : { name: label }),
      ...(remark === '' ? {} : { remark }),
    };
  },

  textBox(figure, field) {
    const { width, height } = sizeOf(figure);
    return {
      x: (width - figureLabel.width) / 2,
      y: height + figureLabel.distance + (field === 'remark' ? LINE_HEIGHT : 0),
      scale: 1,
      width: figureLabel.width - FONT_SIZE,
      height: LINE_HEIGHT,
      align: 'start',
      attempts: fixedSize(FONT_SIZE),
      color: 'ink',
      growsTo: null,
    };
  },

  draw(figure, context) {
    const { figure: shown = null } = context;
    const { width, height } = sizeOf(figure);
    const opacity = shown?.isHere === true ? 1 : AWAY_OPACITY;
    const label = ['name', 'remark'].flatMap((field): DrawItem[] => {
      const text = context.text(field);
      if (text === null) return [];
      const { y } = personFigureView.textBox(figure, field, context.way, context.sizeOf);
      const line = oneLine(text, FONT_SIZE);
      return line.parts.map((each) => ({
        type: 'text',
        text: each.text,
        color: shown?.isHere === true ? 'ink' : 'ink-soft',
        x: (width - line.width) / 2 + each.start,
        y,
        scale: 1,
      }));
    });
    const place = { center: width / 2, y: 0, height, opacity };
    return [...figureItems(figure.props.person, shown, place), ...label];
  },

  hit(figure, point, tolerance) {
    const area = { x: 0, y: 0, ...sizeOf(figure) };
    return contains(grow(area, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,

  extent(figure) {
    const { width, height } = sizeOf(figure);
    const { distance, ...label } = figureLabel;
    const x = (width - label.width) / 2;
    return { x, y: 0, width: label.width, height: height + distance + label.height };
  },
};
