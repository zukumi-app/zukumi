import type { Id, Point, PresentPerson } from '@zukumi/model';
import type { OthersPointers } from '../contract.ts';
import type { Size } from '../geometry.ts';
import type { Palette } from '../render/palette.ts';
import { plateStyle } from './plate.ts';
import type { Sign, SignElement } from './sign.ts';
import type { Trails } from './trails.ts';

interface ShownPointer {
  readonly sign: Sign;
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
  trails: Pick<Trails, 'draw' | 'end'> | null = null;
  readonly #layer: Sign;
  readonly #pointers = new Map<Id, ShownPointer>();
  /** All alike, as many as there are other people. */
  readonly #gathered: Sign[] = [];
  #gatheredAt: Point | null = null;
  /** Where people stand who have not moved since the pointers were gathered. */
  #waiting: ReadonlyMap<Id, Point> = new Map();

  constructor(layer: Sign) {
    this.#layer = layer;
  }

  /** When the next pointer will be forgotten, null if none is shown. */
  nextChange(now: number): number | null {
    const times = [...this.#pointers.values()]
      .map(({ movedAt }) => movedAt + FORGOTTEN_AFTER)
      .filter((time) => time > now);
    return times.length === 0 ? null : Math.min(...times);
  }

  /**
   * With a point given, everybody stands there and looks the same, whoever moves. Afterwards people
   * stay there until they move, already with their name. With only the laser wanted, everybody is
   * seen as long as they draw with it.
   */
  update(
    people: readonly PresentPerson[],
    palette: Palette,
    now: number,
    wanted: Exclude<OthersPointers, 'hidden'> = 'moving',
  ): void {
    const gatheredAt = typeof wanted === 'string' ? null : wanted;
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
    const chosen = wanted === 'laser' ? this.#drawingAmong(people, now) : people;
    this.#showOnly(chosen, palette, now);
  }

  #showOnly(people: readonly PresentPerson[], palette: Palette, now: number): void {
    const seen = new Set<Id>();
    for (const person of people) {
      if (this.#show(person, palette, now)) seen.add(person.connection);
    }
    for (const connection of this.#pointers.keys()) {
      if (!seen.has(connection)) this.#remove(connection, now);
    }
  }

  /** Whoever has just let go still ends their trail at the right place. */
  #drawingAmong(people: readonly PresentPerson[], now: number): PresentPerson[] {
    return people.filter((person) => {
      if (isDrawing(person)) return true;
      const { pointer } = person.presence;
      const known = this.#pointers.get(person.connection);
      if (known !== undefined && pointer !== null) this.#follow(known, person, pointer, now);
      return false;
    });
  }

  /** Returns whether the person has a pointer. */
  #show(person: PresentPerson, palette: Palette, now: number): boolean {
    const pointer = this.#placeOf(person, now);
    if (pointer === null) return false;
    const known = this.#pointers.get(person.connection);
    if (known === undefined) this.#appear(person, pointer, palette, now);
    else {
      this.#follow(known, person, pointer, now);
      decorate(known.sign, person, palette);
    }
    return true;
  }

  /** Whoever has not moved since the pointers were gathered still stands there. */
  #placeOf({ connection, presence: { pointer } }: PresentPerson, now: number): Point | null {
    const waiting = this.#waiting.get(connection);
    if (waiting === undefined || pointer === null) return pointer ?? waiting ?? null;
    // Shows the pointer at its place at once instead of gliding there.
    this.#waiting = new Map([...this.#waiting].filter(([other]) => other !== connection));
    this.#remove(connection, now);
    return pointer;
  }

  #follow(known: ShownPointer, person: PresentPerson, pointer: Point, now: number): void {
    const isResting = known.target.x === pointer.x && known.target.y === pointer.y;
    const [wasDrawing, isStillDrawing] = [isDrawing(known.person), isDrawing(person)];
    known.target = pointer;
    known.person = person;
    // A trail begins and ends exactly where the person has pressed and let go.
    if (wasDrawing !== isStillDrawing) known.shown = pointer;
    if (wasDrawing && !isStillDrawing) {
      this.trails?.draw(person.connection, person.color, pointer, now);
      this.trails?.end(person.connection, now);
    }
    if (!isResting) known.movedAt = now;
  }

  #appear(person: PresentPerson, pointer: Point, palette: Palette, now: number): void {
    const sign = this.#layer.add('');
    // Until it has got its place it would stand in the corner of the board.
    sign.element.hidden = true;
    decorate(sign, person, palette);
    this.#pointers.set(person.connection, {
      sign,
      person,
      target: pointer,
      shown: pointer,
      movedAt: now,
    });
  }

  /** Moves on in time and with the view. Returns whether pointers are still gliding. */
  advance(elapsed: number, now: number, toScreen: (point: Point) => Point, size: Size): boolean {
    const share = this.reducedMotion ? 1 : 1 - Math.exp(-FOLLOW * elapsed);
    let isGliding = false;
    for (const [connection, pointer] of this.#pointers) {
      const { sign, target, shown, movedAt } = pointer;
      const rest = { x: target.x - shown.x, y: target.y - shown.y };
      const isClose = Math.hypot(rest.x, rest.y) < CLOSE;
      pointer.shown = isClose
        ? target
        : { x: shown.x + rest.x * share, y: shown.y + rest.y * share };
      isGliding ||= !isClose;
      const isKnown = now - movedAt < FORGOTTEN_AFTER;
      show(sign.element, toScreen(pointer.shown), size, isKnown);
      const { person } = pointer;
      if (!isKnown) this.trails?.end(connection, now);
      else if (isDrawing(person)) {
        this.trails?.draw(connection, person.color, pointer.shown, now);
      }
    }
    if (this.#gatheredAt !== null) this.#showGathered(toScreen(this.#gatheredAt), size);
    return isGliding;
  }

  #showGathered({ x, y }: Point, size: Size): void {
    for (const [index, { element }] of this.#gathered.entries()) {
      const beside = { x: (index % IN_ROW) * BESIDE, y: Math.floor(index / IN_ROW) * BESIDE };
      show(element, { x: x + beside.x, y: y + beside.y }, size, true);
    }
  }

  #gather(count: number, palette: Palette): void {
    while (this.#gathered.length > count) this.#gathered.pop()?.element.remove();
    while (this.#gathered.length < count) {
      const sign = this.#layer.add(POINTER_STYLE);
      sign.element.hidden = true;
      this.#gathered.push(sign);
    }
    for (const sign of this.#gathered) {
      const { element } = sign;
      if (element.dataset['look'] === palette.theme) continue;
      element.dataset['look'] = palette.theme;
      sign.clear();
      addArrow(sign, 'ink-soft', palette);
    }
  }

  #remove(connection: Id, now: number): void {
    const known = this.#pointers.get(connection);
    if (known === undefined) return;
    if (isDrawing(known.person)) {
      this.trails?.draw(connection, known.person.color, known.target, now);
    }
    this.trails?.end(connection, now);
    known.sign.element.remove();
    this.#pointers.delete(connection);
  }
}

const isDrawing = ({ presence }: PresentPerson): boolean => presence.laser === true;

function show(element: SignElement, { x, y }: Point, size: Size, isKnown: boolean): void {
  const isVisible = isKnown && x > -MARGIN && y > -MARGIN && x < size.width && y < size.height;
  element.hidden = !isVisible;
  if (isVisible) element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
}

const ARROW = {
  path: 'M1 1 L1 15 L5 11.4 L7.6 17.4 L10.2 16.2 L7.6 10.4 L13 10.2 Z',
  width: 16,
  height: 20,
};

function decorate(sign: Sign, { name, color }: PresentPerson, palette: Palette): void {
  const { element } = sign;
  const look = `${name} ${color} ${palette.theme}`;
  if (element.dataset['look'] === look) return;
  element.dataset['look'] = look;
  element.style.cssText += POINTER_STYLE;
  sign.clear();
  addArrow(sign, `person-${color}`, palette);
  const label = sign.add(`${plateStyle(color, palette)}position:absolute;top:18px;left:12px;`);
  label.element.textContent = name;
}

function addArrow(sign: Sign, fill: Parameters<Palette['css']>[0], palette: Palette): void {
  const rim = palette.css(palette.theme === 'dark' ? 'ink' : 'canvas');
  const style = `display:block;fill:${palette.css(fill)};stroke:${rim};stroke-width:1.2;`;
  sign.addIcon(ARROW, style);
}
