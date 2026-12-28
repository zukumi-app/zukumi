import type { Rect } from '@zukumi/model';

export type Place = [x: number, y: number, width: number, height: number];

/** An element that knows its place and nothing else. */
export class Box {
  readonly dataset: Record<string, string>;
  getBoundingClientRect: () => Rect;

  constructor([x, y, width, height]: Place, dataset: Record<string, string> = {}) {
    this.dataset = dataset;
    this.getBoundingClientRect = () => ({ x, y, width, height });
  }
}
