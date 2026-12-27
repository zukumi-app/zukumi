import type { Id, PersonColor, Point } from '@zukumi/model';
import type { Palette } from '../render/palette.ts';
import { createSvg } from './elements.ts';

interface Trail {
  /** The connection of the person, null for the own one. */
  readonly by: Id | null;
  readonly color: PersonColor;
  readonly places: { readonly at: Point; readonly time: number }[];
  /** Null while the person still draws. */
  endedAt: number | null;
  readonly rim: SVGElement;
  readonly line: SVGElement;
}

/** How long a finished trail stays, in milliseconds. Then it goes as a whole, so nothing moves by itself. */
const SHOWN_FOR = 1_500;
/** Whoever draws on and on takes the oldest part along. */
const LONGEST = 3_000;
const WIDTH = 4;
const RIM = 2;

/** What people draw with the laser pointer. It is saved nowhere. */
export class Trails {
  palette: Palette;
  readonly #sheet: SVGElement;
  #trails: readonly Trail[] = [];

  constructor(layer: HTMLElement, palette: Palette) {
    this.palette = palette;
    this.#sheet = createSvg(
      layer.ownerDocument,
      'svg',
      'position:absolute;inset:0;width:100%;height:100%;',
    );
    this.#sheet.setAttribute('data-trails', '');
    layer.append(this.#sheet);
  }

  /** When the next trail goes, null if none is about to. */
  get nextChange(): number | null {
    const times = this.#trails.flatMap(({ endedAt }) =>
      endedAt === null ? [] : [endedAt + SHOWN_FOR],
    );
    return times.length === 0 ? null : Math.min(...times);
  }

  /** Goes on with the trail of the person, or begins one. */
  draw(by: Id | null, color: PersonColor, at: Point, now: number): void {
    const { places } = this.#open(by) ?? this.#begin(by, color);
    const last = places.at(-1)?.at;
    if (last?.x === at.x && last.y === at.y) return;
    places.push({ at, time: now });
    const oldest = places.findIndex(({ time }) => now - time <= LONGEST);
    places.splice(0, oldest);
  }

  end(by: Id | null, now: number): void {
    const trail = this.#open(by);
    if (trail !== undefined) trail.endedAt = now;
  }

  /** Takes trails away at once: the own ones, or those of all others. */
  clear(whose: 'own' | 'others'): void {
    this.#keep(({ by }) => (by === null) !== (whose === 'own'));
  }

  show(now: number, toScreen: (point: Point) => Point): void {
    this.#keep(({ endedAt }) => endedAt === null || now - endedAt < SHOWN_FOR);
    for (const { color, places, rim, line } of this.#trails) {
      const points = places.map(({ at }) => {
        const { x, y } = toScreen(at);
        return `${x.toFixed(1)} ${y.toFixed(1)}`;
      });
      // Doubled, so that a single place is a dot.
      const way = `M${points[0] ?? ''}L${points.join('L')}`;
      rim.setAttribute('d', way);
      line.setAttribute('d', way);
      rim.style.stroke = this.palette.css(this.palette.theme === 'dark' ? 'ink' : 'canvas');
      line.style.stroke = this.palette.css(`person-${color}`);
    }
  }

  #open(by: Id | null): Trail | undefined {
    return this.#trails.find((trail) => trail.by === by && trail.endedAt === null);
  }

  #begin(by: Id | null, color: PersonColor): Trail {
    const { ownerDocument } = this.#sheet;
    const lineOf = (width: number) =>
      createSvg(
        ownerDocument,
        'path',
        `fill:none;stroke-linecap:round;stroke-linejoin:round;stroke-width:${String(width)};`,
      );
    const [rim, line] = [lineOf(WIDTH + 2 * RIM), lineOf(WIDTH)];
    this.#sheet.append(rim, line);
    const trail: Trail = { by, color, places: [], endedAt: null, rim, line };
    this.#trails = [...this.#trails, trail];
    return trail;
  }

  #keep(stays: (trail: Trail) => boolean): void {
    if (this.#trails.every(stays)) return;
    for (const trail of this.#trails) {
      if (stays(trail)) continue;
      trail.rim.remove();
      trail.line.remove();
    }
    this.#trails = this.#trails.filter(stays);
  }
}
