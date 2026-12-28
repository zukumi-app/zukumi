import type { Id, PaperColor, Point } from '@zukumi/model';
import type { Way } from '../kinds/kind-view.ts';

export interface PlaceFromOthers extends Point {
  /** What else is different from the object itself, for example its size. */
  readonly props: Readonly<Record<string, unknown>>;
  /** From a topic to the one it belongs to. */
  readonly way: Way;
}

/** What holders decide about the objects they hold, and what they need for them. */
export class Arranged {
  /** Where a kanban, a stack or a mind map puts its objects, whatever their own place says. */
  readonly places = new Map<Id, PlaceFromOthers>();
  /** Topics that a collapsed one hides, and all but the top note of a closed stack. */
  readonly folded = new Set<Id>();
  /** How many topics each collapsed one hides. */
  readonly hiddenTopics = new Map<Id, number>();
  /** Colours of the notes in each stack, from the top one down. */
  readonly papers = new Map<Id, readonly PaperColor[]>();
  /** What the cards in a kanban need. */
  readonly heights = new Map<Id, number>();

  clear(): void {
    for (const known of [this.places, this.folded, this.hiddenTopics]) known.clear();
    for (const known of [this.papers, this.heights]) known.clear();
  }
}
