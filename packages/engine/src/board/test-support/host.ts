import type { WheelHost, WheelTurn } from '../pointer-events.ts';
import { Emitter } from './emitter.ts';

interface HostEvents {
  readonly wheel: WheelTurn;
  readonly gesturestart: Pick<Event, 'preventDefault'>;
  readonly gesturechange: Pick<Event, 'preventDefault'>;
}

/** The element around the canvas. */
export class TestHost extends Emitter<HostEvents> implements WheelHost {
  readonly clientHeight = 600;

  constructor() {
    super({ wheel: [], gesturestart: [], gesturechange: [] });
  }
}
