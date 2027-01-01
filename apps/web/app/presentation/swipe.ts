import type { Point } from '@zukumi/model';

const shortest = 48;
const still = 8;

type Place = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;

/** Follows one finger or the left button from the press to the end. */
export class SlidePress {
  #start: Place | null = null;

  begin(event: Place & Pick<PointerEvent, 'isPrimary' | 'button'>): void {
    this.#start = event.isPrimary && event.button === 0 ? event : null;
  }

  end({ pointerId, clientX, clientY }: Place): 1 | -1 | null {
    const start = this.#start;
    if (start?.pointerId !== pointerId) return null;
    this.#start = null;
    return swipeOf({ x: start.clientX, y: start.clientY }, { x: clientX, y: clientY });
  }

  cancel(): void {
    this.#start = null;
  }
}

/** What a finger or the mouse wants on a slide. A tap goes on, like a click in other programs. */
export function swipeOf(from: Point, to: Point): 1 | -1 | null {
  const across = to.x - from.x;
  const along = Math.abs(to.y - from.y);
  if (Math.abs(across) <= still && along <= still) return 1;
  if (Math.abs(across) < shortest || Math.abs(across) < 2 * along) return null;
  return across < 0 ? 1 : -1;
}
