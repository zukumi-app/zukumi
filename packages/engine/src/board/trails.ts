import type { Id, PersonColor, Point } from '@zukumi/model';
import type { Palette } from '../render/palette.ts';
import type { DrawnLine, Sign } from './sign.ts';
import { curveAlong, type TimedPlace, wayBetween } from './trail-curve.ts';

interface Trail {
  /** The connection of the person, null for the own one. */
  readonly by: Id | null;
  readonly color: PersonColor;
  /** Their times leave out where the person has paused. */
  readonly places: TimedPlace[];
  /** When the last place was added. */
  drawnAt: number;
  /** Null while the person still draws. */
  endedAt: number | null;
  readonly rims: readonly DrawnLine[];
  readonly lines: readonly DrawnLine[];
}

/** How long a finished trail stays, in milliseconds, with the time in which it runs out. */
const SHOWN_FOR = 1_500;
/** Whoever draws on and on takes the oldest part along. */
const LONGEST = 3_000;
/** The part at the end that gets thinner and fainter, in the time in which it was drawn. */
const FADING = 500;
/** A longer rest counts as this long. */
const LONGEST_REST = 100;
const WIDTH = 4;
const RIM = 2;
/** Each layer of the end lies on the one before, begins later and is wider. The last one is the line. */
const LAYERS = 8;

/** What people draw with the laser pointer. It is saved nowhere. */
export class Trails {
  palette: Palette;
  /** Trails then go as a whole. */
  reducedMotion = false;
  readonly #addLine: (style: string) => DrawnLine;
  #trails: readonly Trail[] = [];

  constructor(layer: Sign, palette: Palette) {
    this.palette = palette;
    this.#addLine = layer.addDrawing('position:absolute;inset:0;width:100%;height:100%;', {
      'data-trails': '',
    });
  }

  /** When the next trail begins to run out or goes, null if none is about to. */
  nextChange(now: number): number | null {
    const times = this.#trails
      .flatMap((trail) => {
        if (trail.endedAt === null) return [];
        const end = trail.endedAt + SHOWN_FOR;
        return this.reducedMotion ? [end] : [end - runningTime(trail), end];
      })
      .filter((time) => time > now);
    return times.length === 0 ? null : Math.min(...times);
  }

  /** Goes on with the trail of the person, or begins one. */
  draw(by: Id | null, color: PersonColor, at: Point, now: number): void {
    this.drawAll(by, color, [at], now);
  }

  /** The same for places that the browser has reported together. */
  drawAll(by: Id | null, color: PersonColor, places: readonly Point[], now: number): void {
    const trail = this.#open(by) ?? this.#begin(by, color, now);
    const known = trail.places.at(-1);
    const added = places.filter((at, index) => {
      const before = places[index - 1] ?? known?.at;
      return before?.x !== at.x || before.y !== at.y;
    });
    if (added.length === 0) return;
    const step = Math.min(now - trail.drawnAt, LONGEST_REST) / added.length;
    const start = known?.time ?? now;
    trail.places.push(...added.map((at, index) => ({ at, time: start + step * (index + 1) })));
    trail.drawnAt = now;
    const oldest = trail.places.findIndex(({ time }) => time > start - LONGEST);
    // The curve through the first place left still depends on the ones before.
    trail.places.splice(0, Math.max(0, oldest - 2));
  }

  end(by: Id | null, now: number): void {
    const trail = this.#open(by);
    if (trail !== undefined) trail.endedAt = now;
  }

  /** Takes trails away at once: the own ones, or those of all others. */
  clear(whose: 'own' | 'others'): void {
    this.#keep(({ by }) => (by === null) !== (whose === 'own'));
  }

  /** Returns whether a trail is running out. */
  show(now: number, toScreen: (point: Point) => Point): boolean {
    this.#keep(({ endedAt }) => endedAt === null || now - endedAt < SHOWN_FOR);
    const rim = this.palette.css(this.palette.theme === 'dark' ? 'ink' : 'canvas');
    let isRunningOut = false;
    for (const trail of this.#trails) {
      const done = this.reducedMotion ? 0 : shareDone(trail, now);
      isRunningOut ||= done > 0;
      const ways = waysOf(trail, done, toScreen);
      dye(trail.rims, ways, rim);
      dye(trail.lines, ways, this.palette.css(`person-${trail.color}`));
    }
    return isRunningOut;
  }

  #open(by: Id | null): Trail | undefined {
    return this.#trails.find((trail) => trail.by === by && trail.endedAt === null);
  }

  #begin(by: Id | null, color: PersonColor, now: number): Trail {
    const linesOf = (width: number): DrawnLine[] =>
      Array.from({ length: LAYERS }, (...[, index]) => {
        const share = (index + 1) / LAYERS;
        // Together with the layers below, each one is as opaque as it is wide.
        const opacity = 1 / (LAYERS - index);
        return this.#addLine(
          `fill:none;stroke-linecap:round;stroke-linejoin:round;stroke-width:${String(width * share)};opacity:${opacity.toFixed(3)};`,
        );
      });
    const [rims, lines] = [linesOf(WIDTH + 2 * RIM), linesOf(WIDTH)];
    lines.at(-1)?.setAttribute('data-trail', '');
    const trail: Trail = { by, color, places: [], drawnAt: now, endedAt: null, rims, lines };
    this.#trails = [...this.#trails, trail];
    return trail;
  }

  #keep(stays: (trail: Trail) => boolean): void {
    if (this.#trails.every(stays)) return;
    for (const trail of this.#trails) {
      if (stays(trail)) continue;
      for (const line of [...trail.rims, ...trail.lines]) line.remove();
    }
    this.#trails = this.#trails.filter(stays);
  }
}

/** Where the end of a trail is when the person lets go, and where it is when nothing is left. */
function wayOut({ places }: Trail): readonly [start: number, end: number] {
  const [first, last] = [places[0]?.time ?? 0, places.at(-1)?.time ?? 0];
  return [Math.max(first - FADING, last - LONGEST), last];
}

/** As long as the person has drawn, but never longer than a trail stays. */
function runningTime(trail: Trail): number {
  const [start, end] = wayOut(trail);
  return Math.min(end - start, SHOWN_FOR);
}

/** How much of a trail has run out already, from 0 to 1. */
function shareDone(trail: Trail, now: number): number {
  if (trail.endedAt === null) return 0;
  const time = runningTime(trail);
  return Math.max(0, (now - trail.endedAt - SHOWN_FOR + time) / time);
}

/** The way of each layer. All but the last one end where the line begins. */
function waysOf(trail: Trail, done: number, toScreen: (point: Point) => Point): string[] {
  const curve = curveAlong(trail.places.map(({ at, time }) => ({ at: toScreen(at), time })));
  const [start, end] = wayOut(trail);
  const back = start + (end - start) * done;
  const startOf = (layer: number): number => back + (FADING * (layer + 1)) / LAYERS;
  return Array.from({ length: LAYERS }, (...[, layer]) =>
    wayBetween(curve, startOf(layer), layer === LAYERS - 1 ? Infinity : startOf(LAYERS - 1)),
  );
}

function dye(lines: readonly DrawnLine[], ways: readonly string[], stroke: string): void {
  for (const [index, line] of lines.entries()) {
    line.setAttribute('d', ways[index] ?? '');
    line.style.stroke = stroke;
  }
}
