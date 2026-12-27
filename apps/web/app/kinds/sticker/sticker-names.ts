import { stickerNames, type StickerName } from '@zukumi/model';

/** Text of a sticker in one language: its name, then further words to find it by. */
export type StickerTexts = Readonly<Record<StickerName, string>>;

/** The name without the further words. */
export function nameIn(texts: StickerTexts, sticker: StickerName): string {
  return texts[sticker].split(',')[0] ?? '';
}

/** Stickers with a word that begins like each one of the search, in any of the languages. */
export function findStickers(search: string, languages: readonly StickerTexts[]): StickerName[] {
  const wanted = wordsOf(search);
  return stickerNames.filter((sticker) => {
    const words = languages.flatMap((texts) => wordsOf(texts[sticker]));
    return wanted.every((start) => words.some((word) => word.startsWith(start)));
  });
}

function wordsOf(text: string): string[] {
  return text
    .toLocaleLowerCase()
    .split(/[\s,-]+/)
    .filter((word) => word !== '');
}
