import type { GestureName } from '../contract.ts';
import { pan, pinch, rest } from './navigate.ts';
import { menuOrPan } from './select.ts';
import type { Begin, Effect, Gesture, PointerInput, ToolContext } from './tool.ts';

/** For how long a touch after the pen is taken for the hand that holds it, in milliseconds. */
const PEN_GRACE = 500;

/** Leads every pointer to the gesture it belongs to. There is only one gesture at a time. */
export class GestureRunner {
  #gesture: Gesture | null = null;
  /** What is pressed and belongs to a gesture. Null until a pointer from elsewhere first moves. */
  readonly #contacts = new Map<number, PointerInput | null>();
  #penUntil = -Infinity;

  get name(): GestureName {
    return this.#gesture?.name ?? 'none';
  }

  get isActive(): boolean {
    return this.#gesture !== null;
  }

  /** Whether the gesture may go on just because time passes. */
  get isWaiting(): boolean {
    return this.#gesture?.waits === true;
  }

  get pansAtEdge(): boolean {
    return this.#gesture?.pansAtEdge === true;
  }

  /** Only a mouse still points at something after it has let go. */
  pansWith({ device, pointer }: PointerInput): boolean {
    return this.pansAtEdge && (device === 'mouse' || this.#contacts.has(pointer));
  }

  isPenInUse(time: number): boolean {
    return time < this.#penUntil;
  }

  /** Whether the input means anything, or comes from a hand that only rests on the board. */
  accepts(input: PointerInput): boolean {
    const { type, device, pointer } = input;
    if (type === 'down') return !this.isActive || this.#mayJoin(input);
    if (this.#contacts.has(pointer)) return true;
    return type === 'move' && device !== 'touch' && this.#contacts.size === 0;
  }

  handle(input: PointerInput, begin: Begin, context: ToolContext): readonly Effect[] {
    if (!this.accepts(input)) return [];
    if (input.type !== 'down') {
      this.#follow(input);
      return this.#pass(input, context);
    }
    const first = this.#firstFingerFor(input);
    // A hand often touches the board before its pen does.
    const isTakenOver = input.device === 'pen' && this.#contacts.size > 0;
    const undone = first !== null || isTakenOver ? this.abort(context) : [];
    if (isTakenOver) this.#contacts.clear();
    this.#contacts.set(input.pointer, input);
    if (first !== null) {
      this.#gesture = pinch(first, input);
      return undone;
    }
    // The second press of a connector goes on with it.
    if (this.#gesture !== null) return [];
    const step = this.#beginOf(input, begin, context)(input, context);
    this.#gesture = step.gesture;
    return [...undone, ...step.effects];
  }

  /** Continues with a gesture that began elsewhere, and with the pointer that is pressed for it. */
  adopt(gesture: Gesture, context: ToolContext, pointer?: number): readonly Effect[] {
    const undone = this.abort(context);
    this.#contacts.clear();
    if (pointer !== undefined) this.#contacts.set(pointer, null);
    this.#gesture = gesture;
    return undone;
  }

  wait(time: number, context: ToolContext): readonly Effect[] {
    return this.#pass({ type: 'wait', time }, context);
  }

  abort(context: ToolContext): readonly Effect[] {
    return this.#pass({ type: 'abort' }, context);
  }

  /** The browser has taken the pointer away. */
  lose(pointer: number, context: ToolContext): readonly Effect[] {
    const contact = this.#contacts.get(pointer);
    if (contact === undefined) return [];
    this.#release(pointer, contact);
    return this.abort(context);
  }

  #pass(input: Parameters<Gesture['next']>[0], context: ToolContext): readonly Effect[] {
    if (this.#gesture === null) return [];
    const step = this.#gesture.next(input, context);
    this.#gesture = step.gesture;
    return step.effects;
  }

  #follow(input: PointerInput): void {
    const { type, pointer } = input;
    if (type === 'up') this.#release(pointer, input);
    else if (this.#contacts.has(pointer)) this.#contacts.set(pointer, input);
  }

  #release(pointer: number, last: PointerInput | null): void {
    this.#contacts.delete(pointer);
    if (last?.device === 'pen') this.#penUntil = last.time + PEN_GRACE;
  }

  /** Whether a press may change the gesture that is going on. */
  #mayJoin(press: PointerInput): boolean {
    const { device, time } = press;
    if (this.#contacts.size === 0) return device !== 'touch' || !this.isPenInUse(time);
    const isHeldByTouch = [...this.#contacts.values()].every((each) => each?.device === 'touch');
    return device === 'pen' ? isHeldByTouch : this.#firstFingerFor(press) !== null;
  }

  /** The only finger on the board, if the press is that of a second one. */
  #firstFingerFor({ device, pointer }: PointerInput): PointerInput | null {
    if (this.#gesture?.rests === true) return null;
    const [first = null] = this.#contacts.size === 1 ? this.#contacts.values() : [];
    const isSecond = device === 'touch' && first?.device === 'touch' && first.pointer !== pointer;
    return isSecond ? first : null;
  }

  #beginOf({ button, device, time }: PointerInput, begin: Begin, context: ToolContext): Begin {
    if (device === 'touch' && context.penInUse) {
      return (press) => ({ gesture: rest(press, this.isPenInUse(time)), effects: [] });
    }
    if (button === 1) return (press) => ({ gesture: pan(press), effects: [] });
    return button === 2 ? menuOrPan : begin;
  }
}
