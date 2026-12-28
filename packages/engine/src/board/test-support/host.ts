import type { WheelHost, WheelTurn } from '../pointer-events.ts';
import { Emitter } from './emitter.ts';

interface HostEvents {
  readonly wheel: WheelTurn;
  readonly gesturestart: Pick<Event, 'preventDefault'>;
  readonly gesturechange: Pick<Event, 'preventDefault'>;
}

/** The element around the canvas. */
export class TestHost extends Emitter<HostEvents> implements WheelHost {
  /** How often somebody has asked for its height. In a browser that can lay out the page. */
  measured = 0;

  constructor() {
    super({ wheel: [], gesturestart: [], gesturechange: [] });
  }

  get clientHeight(): number {
    this.measured += 1;
    return 600;
  }
}
