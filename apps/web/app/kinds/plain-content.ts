import type { ObjectTemplate } from '@zukumi/engine';
import { kinds, type CreatableKind, type StickerName } from '@zukumi/model';

/** A new object that needs more than the usual values of its kind. */
export interface NewContent {
  readonly template: ObjectTemplate<CreatableKind>;
  /** By field. */
  readonly texts: Readonly<Record<string, string>>;
  /** The least free space it is put on, for what grows while people write. */
  readonly room?: { readonly width: number; readonly height: number };
  /** Where the person goes on writing, `null` if there is nothing to write first. */
  readonly writeIn: string | null;
}

export function stickerContent(emoji: StickerName): NewContent {
  const props = { ...kinds.sticker.defaults(), emoji };
  return { template: { kind: 'sticker', props }, texts: {}, writeIn: null };
}

export function linkContent(url: string): NewContent {
  const props = { ...kinds.link_card.defaults(), url };
  return { template: { kind: 'link_card', props }, texts: {}, writeIn: null };
}
