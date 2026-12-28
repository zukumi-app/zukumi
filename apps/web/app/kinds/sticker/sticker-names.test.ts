import { stickerNames } from '@zukumi/model';
import { expect, it } from 'vitest';
import deTexts from '../../../i18n/locales/de.json';
import enTexts from '../../../i18n/locales/en.json';
import { findStickers, nameIn } from './sticker-names';

const { stickers: german } = deTexts;
const { stickers: english } = enTexts;

const both = [german.sticker, english.sticker];

it('SPR-05 AK4, OBJ-12 AK1: with a word in the language of the person should find the sticker', () => {
  expect(findStickers('Rakete', both)).toEqual(['rocket']);
});

it('SPR-05 AK4, OBJ-12 AK1: with an English word should find it as well', () => {
  expect(findStickers('rocket', both)).toEqual(['rocket']);
});

it('OBJ-12 AK1: with the beginning of several words should need all of them', () => {
  expect(findStickers('her rot', both)).toContain('red_heart');
  expect(findStickers('her rot', both)).not.toContain('blue_heart');
});

it('OBJ-12 AK1: with nothing to search for should offer all stickers', () => {
  expect(findStickers('', both)).toEqual(stickerNames);
});

it('OBJ-12 AK1: with every sticker should have a name of its own in both languages', () => {
  for (const { sticker } of [german, english]) {
    const names = stickerNames.map((name) => nameIn(sticker, name));
    expect(new Set(names).size).toBe(stickerNames.length);
  }
});
