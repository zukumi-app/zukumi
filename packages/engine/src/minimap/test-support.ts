import type { MapCanvas, MapPress } from './minimap.ts';

type Listen = Parameters<MapCanvas['addEventListener']>[1];

/** A canvas for the map that a test can press on, so that no browser is needed. */
export class TestMapCanvas implements MapCanvas {
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly getContext: MapCanvas['getContext'];
  width = 0;
  height = 0;
  readonly #listeners = new Map<string, Listen>();

  constructor(size: { width: number; height: number }, getContext: MapCanvas['getContext']) {
    this.clientWidth = size.width;
    this.clientHeight = size.height;
    this.getContext = getContext;
  }

  addEventListener(type: string, listener: Listen, { signal }: { signal: AbortSignal }): void {
    this.#listeners.set(type, listener);
    signal.addEventListener('abort', () => {
      this.#listeners.delete(type);
    });
  }

  dispatchEvent(event: MapPress & { readonly type: string }): void {
    this.#listeners.get(event.type)?.(event);
  }

  setPointerCapture(): void {
    // There is only one pointer.
  }
}
