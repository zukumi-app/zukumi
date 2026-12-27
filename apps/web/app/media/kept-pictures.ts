import type { Id } from '@zukumi/model';

/** Enough for the pictures of a large board. */
const mostBytes = 128 * 1024 * 1024;

interface Kept {
  readonly media: Id;
  readonly picture: Blob;
  readonly owner: KeptPictures;
}

/** Of everything open in this tab, because it shares the room. Asked for longest ago first. */
const inTab = new Set<Kept>();
let bytesInTab = 0;

/**
 * Pictures this tab has loaded, for as long as it needs them. The browser itself stores none of them,
 * because whoever uses it next could find them there. If all in the tab together need too much room,
 * those go first that nobody has asked for the longest time.
 */
export class KeptPictures {
  readonly #pictures = new Map<Id, Kept>();

  get(media: Id): Blob | undefined {
    const kept = this.#pictures.get(media);
    if (kept === undefined) return undefined;
    inTab.delete(kept);
    inTab.add(kept);
    return kept.picture;
  }

  put(media: Id, picture: Blob): void {
    this.#remove(media);
    const kept = { media, picture, owner: this };
    this.#pictures.set(media, kept);
    inTab.add(kept);
    bytesInTab += picture.size;
    for (const oldest of inTab) {
      if (bytesInTab <= mostBytes) return;
      oldest.owner.#remove(oldest.media);
    }
  }

  /** Gives up all others. */
  keepOnly(shown: ReadonlySet<Id>): void {
    for (const media of this.#pictures.keys()) if (!shown.has(media)) this.#remove(media);
  }

  clear(): void {
    this.keepOnly(new Set());
  }

  #remove(media: Id): void {
    const kept = this.#pictures.get(media);
    if (kept === undefined) return;
    this.#pictures.delete(media);
    inTab.delete(kept);
    bytesInTab -= kept.picture.size;
  }
}
