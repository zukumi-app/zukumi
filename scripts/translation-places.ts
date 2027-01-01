import { visibleLength } from './translation-writing.ts';

const kinds = [
  ['read aloud', /^\S* (?:aria-\w+|alt)$/],
  ['placeholder', /^\S* placeholder$/],
  // Shows an icon, its name appears only when somebody points at it.
  ['tooltip', /^(?:UTooltip |BarButton |\S* v-tip$)/],
  ['button', /^\w*[bB]utton /],
  ['title', /^(?:h[1-4] |\S* title$)/],
  ['column', /^th /],
  ['label', /^\S* label$/],
] as const;

export type Kind = (typeof kinds)[number][0];

/** Where the components use a text, by key without its area or by the beginning of such keys. */
export type Places = ReadonlyMap<string, ReadonlySet<Kind>>;

/** Finds out from the tag and the attribute around each text what it is for. */
export function placesOf(components: readonly string[]): Places {
  const places = new Map<string, Set<Kind>>();
  for (const component of components) {
    const template = component.slice(Math.max(0, component.indexOf('\n<template>')));
    for (const match of template.matchAll(/['`]([a-z]\w*\.(?:\w+\.)*\w*)(?=['`]|\$\{)/g)) {
      const kind = kindOf(template.slice(0, match.index));
      const [, key = ''] = match;
      if (kind !== undefined) places.set(key, (places.get(key) ?? new Set()).add(kind));
    }
  }
  return places;
}

function kindOf(before: string): Kind | undefined {
  const inTag = before.slice(before.lastIndexOf('<'));
  const tag = /^<([\w-]+)/.exec(inTag)?.[1] ?? '';
  const attribute = /([\w-]+)="[^"]*$/.exec(inTag)?.[1] ?? '';
  return kinds.find(([, pattern]) => pattern.test(`${tag} ${attribute}`))?.[0];
}

export function kindsOf(keys: readonly string[], places: Places): Kind[] {
  const found = keys.flatMap((key) => {
    const name = key.slice(key.indexOf('.') + 1);
    const start = name.slice(0, name.lastIndexOf('.') + 1);
    return [...(places.get(name) ?? []), ...(places.get(start) ?? [])];
  });
  return [...new Set(found)];
}

/** Room that even the shortest button has. */
const leastRoom = 14;

/** How many times as long a text may get, by its length in English. Short words grow most. */
const growths = [
  [10, 2],
  [20, 1.8],
  [Infinity, 1.4],
] as const;

/** The longest text for a button, at least as long as the second language needs. Others can wrap. */
export function limitOf(text: string, second: string, found: readonly Kind[]): number | null {
  if (!found.includes('button')) return null;
  const length = visibleLength(text);
  const [, growth] = growths.find(([longest]) => length <= longest) ?? growths[2];
  const grown = Math.ceil(length * growth);
  return Math.max(leastRoom, grown, visibleLength(second));
}
