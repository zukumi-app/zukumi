import { hasName } from '@zukumi/model';
import type { PageEvent } from '../pointer-events.ts';
import { Emitter } from './emitter.ts';

const heard = { keydown: true, keyup: true, pointerdown: true };

type SentEvent = Event &
  Partial<Pick<PageEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'repeat' | 'shiftKey'>>;

/** A page that hears keys, and presses beside the canvas. */
export class TestPage extends Emitter<Record<keyof typeof heard, PageEvent>> {
  constructor() {
    super({ keydown: [], keyup: [], pointerdown: [] });
  }

  dispatchEvent(event: SentEvent): void {
    const { type, shiftKey = false, ctrlKey = false, altKey = false, metaKey = false } = event;
    if (!hasName(heard, type)) return;
    this.send(type, Object.assign(event, { shiftKey, ctrlKey, altKey, metaKey }));
  }
}
