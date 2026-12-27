import { kinds, type LinkCardProps, type ObjectOf } from '@zukumi/model';
import { contains, grow } from '../geometry.ts';
import { fixedSize } from '../text/index.ts';
import type { DrawItem } from './draw-item.ts';
import type { KindView } from './kind-view.ts';
import { firstLines } from './one-line.ts';
import { ellipsePath, roundedPath } from './paths.ts';

const RADIUS = 6;
const PADDING = 12;
/** The sign for a link on the left, and the texts beside it. */
const SIGN = 24;
const TEXT_LEFT = PADDING + SIGN + PADDING;
const TITLE = { fontSize: 16, height: 42 };
const HOST = { fontSize: 13, height: 17 };
const MORE_WIDTH = TITLE.fontSize;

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
    return {
      x: TEXT_LEFT,
      y: isTitle ? PADDING : height - PADDING - HOST.height,
      scale: 1,
      // Behind the last line there is always room for the sign that the text goes on.
      width: width - TEXT_LEFT - PADDING - MORE_WIDTH,
      height: isTitle ? TITLE.height : HOST.height,
      align: 'start',
      verticalAlign: 'top',
      attempts: fixedSize(isTitle ? TITLE.fontSize : HOST.fontSize),
      color: isTitle ? 'ink' : 'ink-soft',
      growsTo: null,
    };
  },

  draw(object, context) {
    const { width, height: usualHeight } = sizeOf(object);
    const missing = Math.max(0, context.sizeOf('title').height - TITLE.height);
    const more = context.expanded ? missing : 0;
    const height = usualHeight + more;
    const texts = [
      { field: 'title', room: TITLE.height + more, down: 0 },
      { field: 'host', room: HOST.height, down: more },
    ].flatMap(({ field, room, down }): DrawItem[] => {
      const text = context.text(field);
      if (text === null) return [];
      const { x, y, color } = linkCardView.textBox(object, field, context.way, context.sizeOf);
      const lines = Math.floor(room / text.layout.lineHeight);
      return firstLines(text, lines, MORE_WIDTH).map((part) => ({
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
        path: roundedPath({ x: 0, y: 0, width, height }, RADIUS),
        fill: 'raised',
        stroke: { color: 'frame-line', width: 1, style: 'solid' },
      },
      ...linkSign(PADDING, PADDING),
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
function linkSign(x: number, y: number): DrawItem[] {
  const stroke = { color: 'ink-soft', width: 1.5, style: 'solid' } as const;
  const globe = { x: x + 2, y: y + 2, width: SIGN - 4, height: SIGN - 4 };
  const middle = { x: x + SIGN / 2, y: y + SIGN / 2 };
  return [
    ellipsePath(globe),
    ellipsePath({ ...globe, x: middle.x - 4.5, width: 9 }),
    [['M', globe.x, middle.y] as const, ['L', globe.x + globe.width, middle.y] as const],
  ].map((path) => ({ type: 'path', path, fill: null, stroke }));
}
