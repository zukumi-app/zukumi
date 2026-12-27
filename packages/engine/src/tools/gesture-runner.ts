import type { GestureName } from '../contract.ts';
import { pan, pinch } from './navigate.ts';
import { menuOrPan } from './select.ts';
import type { Begin, Effect, Gesture, PointerInput, ToolContext } from './tool.ts';

/** Leads every pointer to the gesture it belongs to. There is only one gesture at a time. */
export class GestureRunner {
  #gesture: Gesture | null = null;
  readonly #fingers = new Map<number, PointerInput>();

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

  handle(input: PointerInput, begin: Begin, context: ToolContext): readonly Effect[] {
    const before = this.#fingers.size === 1 ? [...this.#fingers.values()][0] : undefined;
    this.#follow(input);
    if (input.type !== 'down') return this.#pass(input, context);

    if (before !== undefined && input.device === 'touch') {
      const undone = this.abort(context);
      this.#gesture = pinch(before, input);
      return undone;
    }
    // Further buttons during a gesture have no meaning.
    if (this.#gesture !== null) return [];
    const step = this.#beginOf(input, begin)(input, context);
    this.#gesture = step.gesture;
    return step.effects;
  }

  /** Continues with a gesture that began elsewhere. */
  adopt(gesture: Gesture, context: ToolContext): readonly Effect[] {
    const undone = this.abort(context);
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
    this.#fingers.delete(pointer);
    return this.abort(context);
  }

  #pass(input: Parameters<Gesture['next']>[0], context: ToolContext): readonly Effect[] {
    if (this.#gesture === null) return [];
    const step = this.#gesture.next(input, context);
    this.#gesture = step.gesture;
    return step.effects;
  }

  #follow(input: PointerInput): void {
    if (input.device !== 'touch') return;
    if (input.type === 'up') this.#fingers.delete(input.pointer);
    else this.#fingers.set(input.pointer, input);
  }

  #beginOf({ button }: PointerInput, begin: Begin): Begin {
    if (button === 1) return (press) => ({ gesture: pan(press), effects: [] });
    return button === 2 ? menuOrPan : begin;
  }
}
