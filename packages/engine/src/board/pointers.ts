import type { Id, Point, PresentPerson } from '@zukumi/model';
import type { Size } from '../geometry.ts';
import type { Palette } from '../render/palette.ts';
import { createElement, createIcon, plateStyle } from './elements.ts';
import type { Trails } from './trails.ts';

interface ShownPointer {
  readonly element: HTMLElement;
  person: PresentPerson;
  target: Point;
  shown: Point;
  movedAt: number;
}

const FOLLOW = 0.03;
/** After this time without movement a pointer only distracts. */
const FORGOTTEN_AFTER = 10_000;
const CLOSE = 0.05;
/** Gathered pointers lie side by side, so that their number can be seen. */
const BESIDE = 12;
const IN_ROW = 5;
const POINTER_STYLE = 'position:absolute;top:0;left:0;will-change:transform;';
/** Room for the name next to a pointer that is just outside. */
const MARGIN = 160;

/** The pointers of other people, with their names. */
export class ForeignPointers {
  reducedMotion = false;
  /** Null until somebody points with the laser. */
  trails: Trails | null = null;
  readonly #layer: HTMLElement;
  readonly #pointers = new Map<Id, ShownPointer>();
  /** All alike, as many as there are other people. */
  readonly #gathered: HTMLElement[] = [];
  #gatheredAt: Point | null = null;
  /** Where people stand who have not moved since the pointers were gathered. */
  #waiting: ReadonlyMap<Id, Point> = new Map();

  constructor(layer: HTMLElement) {
    this.#layer = layer;
  }

  /** When the next pointer will be forgotten, null if none is shown. */
  get nextChange(): number | null {
    const times = [...this.#pointers.values()].map(({ movedAt }) => movedAt + FORGOTTEN_AFTER);
    return times.length === 0 ? null : Math.min(...times);
  }

  /**
   * With a point given, everybody stands there and looks the same, whoever moves. Afterwards people
   * stay there until they move, already with their name.
   */
  update(
    people: readonly PresentPerson[],
    palette: Palette,
    now: number,
    gatheredAt: Point | null = null,
  ): void {
    const before = this.#gatheredAt;
    this.#gatheredAt = gatheredAt;
    this.#gather(gatheredAt === null ? 0 : people.length, palette);
    if (gatheredAt !== null) {
      for (const connection of this.#pointers.keys()) this.#remove(connection, now);
      return;
    }
    if (before !== null) {
      this.#waiting = new Map(people.map(({ connection }) => [connection, before]));
    }
    const seen = new Set<Id>();
    for (const person of people) {
      const { connection, presence } = person;
      const pointer = presence.pointer ?? this.#waiting.get(connection) ?? null;
      if (presence.pointer !== null && this.#waiting.has(connection)) {
        // Shows the pointer at its place at once instead of gliding there.
        this.#waiting = new Map([...this.#waiting].filter(([other]) => other !== connection));
        this.#remove(connection, now);
      }
      const known = this.#pointers.get(connection);
      if (pointer === null) continue;
      const isResting = known?.target.x === pointer.x && known.target.y === pointer.y;
      seen.add(person.connection);
      if (known !== undefined) {
        const [wasDrawing, isStillDrawing] = [isDrawing(known.person), isDrawing(person)];
        known.target = pointer;
        known.person = person;
        // A trail begins and ends exactly where the person has pressed and let go.
        if (wasDrawing !== isStillDrawing) known.shown = pointer;
        if (wasDrawing && !isStillDrawing) {
          this.trails?.draw(connection, person.color, pointer, now);
          this.trails?.end(connection, now);
        }
        if (!isResting) known.movedAt = now;
        decorate(known.element, person, palette);
        continue;
      }
      const element = createElement(this.#layer.ownerDocument, '');
      // Until it has got its place it would stand in the corner of the board.
      element.hidden = true;
      decorate(element, person, palette);
      this.#layer.append(element);
      this.#pointers.set(person.connection, {
        element,
        person,
        target: pointer,
        shown: pointer,
        movedAt: now,
      });
    }
    for (const connection of this.#pointers.keys()) {
      if (!seen.has(connection)) this.#remove(connection, now);
    }
  }

  /** Moves on in time and with the view. Returns whether pointers are still gliding. */
  advance(elapsed: number, now: number, toScreen: (point: Point) => Point, size: Size): boolean {
    const share = this.reducedMotion ? 1 : 1 - Math.exp(-FOLLOW * elapsed);
    let isGliding = false;
    for (const [connection, pointer] of this.#pointers) {
      const { element, target, shown, movedAt } = pointer;
      const rest = { x: target.x - shown.x, y: target.y - shown.y };
      const isClose = Math.hypot(rest.x, rest.y) < CLOSE;
      pointer.shown = isClose
        ? target
        : { x: shown.x + rest.x * share, y: shown.y + rest.y * share };
      isGliding ||= !isClose;
      const isKnown = now - movedAt < FORGOTTEN_AFTER;
      show(element, toScreen(pointer.shown), size, isKnown);
      const { person } = pointer;
      if (!isKnown) this.trails?.end(connection, now);
      else if (isDrawing(person)) {
        this.trails?.draw(connection, person.color, pointer.shown, now);
      }
    }
    if (this.#gatheredAt !== null) {
      const { x, y } = toScreen(this.#gatheredAt);
      for (const [index, element] of this.#gathered.entries()) {
        const beside = { x: (index % IN_ROW) * BESIDE, y: Math.floor(index / IN_ROW) * BESIDE };
        show(element, { x: x + beside.x, y: y + beside.y }, size, true);
      }
    }
    return isGliding;
  }

  #gather(count: number, palette: Palette): void {
    while (this.#gathered.length > count) this.#gathered.pop()?.remove();
    while (this.#gathered.length < count) {
      const element = createElement(this.#layer.ownerDocument, POINTER_STYLE);
      element.hidden = true;
      this.#layer.append(element);
      this.#gathered.push(element);
    }
    for (const element of this.#gathered) {
      if (element.dataset.look === palette.theme) continue;
      element.dataset.look = palette.theme;
      element.replaceChildren(arrowIn('ink-soft', element, palette));
    }
  }

  #remove(connection: Id, now: number): void {
    const known = this.#pointers.get(connection);
    if (known === undefined) return;
    if (isDrawing(known.person)) {
      this.trails?.draw(connection, known.person.color, known.target, now);
    }
    this.trails?.end(connection, now);
    known.element.remove();
    this.#pointers.delete(connection);
  }
}

const isDrawing = ({ presence }: PresentPerson): boolean => presence.laser === true;

function show(element: HTMLElement, { x, y }: Point, size: Size, isKnown: boolean): void {
  const isVisible = isKnown && x > -MARGIN && y > -MARGIN && x < size.width && y < size.height;
  element.hidden = !isVisible;
  if (isVisible) element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
}

const ARROW = {
  path: 'M1 1 L1 15 L5 11.4 L7.6 17.4 L10.2 16.2 L7.6 10.4 L13 10.2 Z',
  width: 16,
  height: 20,
};

function decorate(element: HTMLElement, { name, color }: PresentPerson, palette: Palette): void {
  const look = `${name} ${color} ${palette.theme}`;
  if (element.dataset.look === look) return;
  element.dataset.look = look;
  element.style.cssText += POINTER_STYLE;
  const arrow = arrowIn(`person-${color}`, element, palette);
  const label = createElement(
    element.ownerDocument,
    `${plateStyle(color, palette)}position:absolute;top:18px;left:12px;`,
  );
  label.textContent = name;
  element.replaceChildren(arrow, label);
}

function arrowIn(
  fill: Parameters<Palette['css']>[0],
  { ownerDocument }: HTMLElement,
  palette: Palette,
): Element {
  const rim = palette.css(palette.theme === 'dark' ? 'ink' : 'canvas');
  const style = `display:block;fill:${palette.css(fill)};stroke:${rim};stroke-width:1.2;`;
  return createIcon(ownerDocument, ARROW, style);
}
