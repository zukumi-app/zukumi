import type { Id } from './base.ts';

export const hats = ['brim', 'beret', 'knitted', 'paper', 'bun'] as const;
export const coats = ['cape', 'coat', 'robe'] as const;

export interface FigureLook {
  readonly hat: (typeof hats)[number];
  readonly coat: (typeof coats)[number];
}

/** Derives the paper figure of a person. The id is random, so the look says nothing about them. */
export function figureLook(id: Id): FigureLook {
  const codes = Array.from(id, (letter) => letter.charCodeAt(0));
  const value = codes.reduce((sum, code) => (sum * 31 + code) % 65_521, 7);
  return {
    hat: hats[value % hats.length] ?? 'brim',
    coat: coats[Math.floor(value / hats.length) % coats.length] ?? 'coat',
  };
}
