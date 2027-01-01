import { kinds, type Density, type LinkCardProps, type ObjectOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize, linesWithin } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import type { KindView } from './kind-view.ts';
import { firstLines } from './one-line.ts';
import { ellipsePath, roundedPath } from './paths.ts';

interface Measures {
  readonly radius: number;
  readonly padding: number;
  /** The sign for a link, on the left of the texts. */
  readonly sign: number;
  readonly title: { readonly fontSize: number; readonly height: number };
  readonly host: { readonly fontSize: number; readonly height: number };
}
const MEASURES: Readonly<Record<Density, Measures>> = {
  compact: {
    ...{ radius: 6, padding: 12, sign: 24 },
    title: { fontSize: 16, height: 42 },
    host: { fontSize: 13, height: 17 },
  },
  regular: {
    ...{ radius: 12, padding: 16, sign: 36 },
    title: { fontSize: 26, height: 68 },
    host: { fontSize: 20, height: 26 },
  },
};

/** What people recognise a site by, or the address behind a link for mail. */
export function hostOf({ url }: LinkCardProps): string {
  if (!URL.canParse(url)) return url;
  const { protocol, hostname, pathname } = new URL(url);
  return protocol === 'mailto:' ? pathname : hostname.replace(/^www\./, '');
}

function sizeOf({ props }: ObjectOf<'link_card'>): { width: number; height: number } {
  const { width, height } = kinds.link_card.size(props);
  return { width, height: Number(height) };
}

export const linkCardView: KindView<'link_card'> = {
  captions: ({ props }) => ({
    title: props.title === '' ? hostOf(props) : props.title,
    host: hostOf(props),
  }),

  textBox(object, field) {
    const isTitle = field === 'title';
    const { width, height } = sizeOf(object);
    const { padding, sign, title, host } = MEASURES[object.props.density];
    const left = padding + sign + padding;
    return {
      x: left,
      y: isTitle ? padding : height - padding - host.height,
      scale: 1,
      // Behind the last line there is always room for the sign that the text goes on.
      width: width - left - padding - title.fontSize,
      height: isTitle ? title.height : host.height,
      align: 'start',
      verticalAlign: 'top',
      attempts: fixedSize(isTitle ? title.fontSize : host.fontSize),
      color: isTitle ? 'ink' : 'ink-soft',
      growsTo: null,
    };
  },

  draw(object, context) {
    const { width, height: usualHeight } = sizeOf(object);
    const { radius, padding, sign, title, host } = MEASURES[object.props.density];
    const missing = Math.max(0, context.sizeOf('title').height - title.height);
    const more = context.expanded ? missing : 0;
    const height = usualHeight + more;
    const texts = [
      { field: 'title', room: title.height + more, down: 0 },
      { field: 'host', room: host.height, down: more },
    ].flatMap(({ field, room, down }): DrawItem[] => {
      const text = context.text(field);
      if (text === null) return [];
      const { x, y, color } = linkCardView.textBox(object, field, context.way, context);
      const lines = linesWithin(text.layout, room).length;
      return firstLines(text, lines, title.fontSize).map((part) => ({
        type: 'text',
        text: part.text,
        color,
        x: x + part.start,
        y: y + down + part.down,
        scale: 1,
      }));
    });
    return [
      {
        type: 'path',
        path: roundedPath({ x: 0, y: 0, width, height }, radius),
        fill: 'raised',
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      },
      ...linkSign(padding, sign),
      ...texts,
    ];
  },

  hit(object, point, tolerance) {
    const rect = { x: 0, y: 0, ...sizeOf(object) };
    return contains(grow(rect, tolerance), point) ? { type: 'body' } : null;
  },

  opacity: () => 1,
};

/** A globe: what leaves the board. */
function linkSign(corner: number, size: number): DrawItem[] {
  const stroke = { color: 'ink-soft', width: 1.5, style: 'solid' } as const;
  const edge = size / 12;
  const globe = {
    x: corner + edge,
    y: corner + edge,
    width: size - 2 * edge,
    height: size - 2 * edge,
  };
  const middle = corner + size / 2;
  const meridian = (size * 3) / 8;
  return [
    ellipsePath(globe),
    ellipsePath({ ...globe, x: middle - meridian / 2, width: meridian }),
    [['M', globe.x, middle] as const, ['L', globe.x + globe.width, middle] as const],
  ].map((path) => ({ type: 'path', path, fill: null, stroke }));
}
