import type { Id } from '@zukumi/model';
import type { DrawItem } from '../kinds/draw-item.ts';
import type { PictureSource, Surface } from './surface.ts';

export type PictureItem = Extract<DrawItem, { type: 'image' | 'emoji' | 'portrait' }>;
/** Fails only if there is no such picture. */
export type LoadMedia = (media: Id) => Promise<ImageBitmap>;

export interface PictureTools {
  readonly loadMedia: LoadMedia;
  drawEmoji: (emoji: string) => PictureSource;
  /** The same picture with a smaller size. */
  shrink: (source: PictureSource, width: number, height: number) => PictureSource;
  /** A picture has arrived and can be drawn. */
  onArrival: () => void;
}

interface Known {
  /** Longest side in pixels, 0 before it has arrived. */
  side: number;
  /** Whether a larger one would show more. */
  isWhole: boolean;
  bytes: number;
  lastUsed: number;
  isLoading: boolean;
  hasFailed: boolean;
}

const LARGEST_TOTAL = 256 * 1024 * 1024;
const SMALLEST_SIDE = 128;
const MOST_AT_ONCE = 4;
/** Four bytes for each pixel, and a third more for the smaller versions. */
const BYTES_PER_PIXEL = 16 / 3;

export function pictureKey(item: PictureItem): string {
  if (item.type === 'portrait') return `person:${item.portrait.key}`;
  return item.type === 'image' ? item.media : `emoji:${item.emoji}`;
}

/**
 * Keeps pictures on the graphics card, no larger than they are shown. If they need too much room,
 * those give way that nobody has seen for the longest time.
 */
export class Pictures {
  /** Rises when a picture arrives or goes. */
  revision = 0;
  readonly #surface: Pick<Surface, 'putPicture' | 'dropPicture'>;
  readonly #tools: PictureTools;
  readonly #known = new Map<string, Known>();
  #clock = 0;
  #loading = 0;
  #isStopped = false;

  constructor(surface: Pick<Surface, 'putPicture' | 'dropPicture'>, tools: PictureTools) {
    this.#surface = surface;
    this.#tools = tools;
  }

  /** From here on, everything asked for counts as visible. */
  beginFrame(): void {
    this.#clock += 1;
  }

  /** Once everything visible is asked for, the rest gives way if there is too much. */
  endFrame(): void {
    this.#makeRoom();
  }

  /** The surface is gone, so whatever still arrives has no place any more. */
  stop(): void {
    this.#isStopped = true;
  }

  /** The side is the longest one of the whole picture as it is shown, in device pixels. */
  ask(item: PictureItem, side: number): void {
    const key = pictureKey(item);
    const known = this.#known.get(key) ?? {
      side: 0,
      isWhole: false,
      bytes: 0,
      lastUsed: 0,
      isLoading: false,
      hasFailed: false,
    };
    this.#known.set(key, known);
    known.lastUsed = this.#clock;
    const wanted = Math.max(SMALLEST_SIDE, 2 ** Math.ceil(Math.log2(side)));
    const isEnough = known.side > 0 && (known.isWhole || known.side >= wanted);
    if (isEnough || known.isLoading || known.hasFailed || this.#loading >= MOST_AT_ONCE) return;
    void this.#load(key, known, this.#request(item), wanted);
  }

  #request(item: PictureItem): Promise<PictureSource> {
    if (item.type === 'emoji') return Promise.resolve(this.#tools.drawEmoji(item.emoji));
    return item.type === 'portrait' ? item.portrait.load() : this.#tools.loadMedia(item.media);
  }

  async #load(
    key: string,
    known: Known,
    request: Promise<PictureSource>,
    wanted: number,
  ): Promise<void> {
    known.isLoading = true;
    this.#loading += 1;
    try {
      const source = await request;
      try {
        if (!this.#isStopped) this.#put(key, known, source, wanted);
      } finally {
        if ('close' in source) source.close();
      }
    } catch {
      // Its place stays an area. Asking again would give the same answer.
      known.hasFailed = true;
    } finally {
      known.isLoading = false;
      this.#loading -= 1;
    }
    // Others may have waited for their turn.
    if (!this.#isStopped) this.#tools.onArrival();
  }

  #put(key: string, known: Known, source: PictureSource, wanted: number): void {
    const { width, height } = source;
    const share = Math.min(1, wanted / Math.max(width, height));
    const [shownWidth, shownHeight] = [width, height].map((side) =>
      Math.max(1, Math.round(side * share)),
    );
    const fitting =
      share < 1 ? this.#tools.shrink(source, shownWidth ?? 1, shownHeight ?? 1) : source;
    this.#surface.putPicture(key, fitting);
    known.side = Math.max(fitting.width, fitting.height);
    known.isWhole = share === 1;
    known.bytes = fitting.width * fitting.height * BYTES_PER_PIXEL;
    this.revision += 1;
    this.#makeRoom();
  }

  #makeRoom(): void {
    const kept = [...this.#known].sort(([, a], [, b]) => b.lastUsed - a.lastUsed);
    let total = 0;
    for (const [key, known] of kept) {
      total += known.bytes;
      if (total <= LARGEST_TOTAL || known.lastUsed === this.#clock || known.bytes === 0) continue;
      this.#surface.dropPicture(key);
      this.#known.delete(key);
      total -= known.bytes;
    }
  }
}
