import type { PointerRoot, PressEvent, PressType } from '../pointer-events.ts';
import { Emitter } from './emitter.ts';
import { TestPage } from './page.ts';

/** The element of the canvas, whose upper left corner is that of the page. */
export class TestRoot extends Emitter<Record<PressType, PressEvent>> implements PointerRoot {
  readonly ownerDocument: TestPage;
  readonly style = { cursor: '' };
  /** How often somebody has asked where it lies. In a browser that can lay out the page. */
  measured = 0;

  constructor(page = new TestPage()) {
    super({
      ...{ contextmenu: [], pointercancel: [], pointerdown: [] },
      ...{ pointerleave: [], pointermove: [], pointerup: [] },
    });
    this.ownerDocument = page;
  }

  setPointerCapture(): void {
    // There is nothing else that could hear the pointer.
  }

  getBoundingClientRect(): { left: number; top: number } {
    this.measured += 1;
    return { left: 0, top: 0 };
  }
}
