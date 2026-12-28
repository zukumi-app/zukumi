import type { Id } from './base.ts';
import type { InkColor, PaperColor } from './colors.ts';
import { foldText, type FoldedText } from './fold-text.ts';
import type { ObjectKind } from './kinds/index.ts';
import { acceptsField } from './object-changes.ts';
import { propsOf, type BoardObject, type AnyObjectOf } from './objects.ts';
import { plainText } from './rich-text.ts';
import { labelNamesOf, uniqueLabels } from './label-names.ts';

export type SearchColor = PaperColor | InkColor;

/** An empty list lets everything through. One match in each of the others is enough. */
export interface SearchFilter {
  readonly kinds: readonly ObjectKind[];
  readonly colors: readonly SearchColor[];
  readonly labels: readonly string[];
}

export interface SearchQuery extends SearchFilter {
  /** Empty: the filter alone decides. */
  readonly text: string;
}

export interface SearchPlace {
  /** Text field, or the property that holds the text. */
  readonly field: string;
  readonly paragraph: number;
  /** In UTF-16 units of the original paragraph. A character that only matches in part counts whole. */
  readonly start: number;
  readonly end: number;
}

export interface SearchHit {
  readonly object: Id;
  /** `null` if only the filters match. Then the object as a whole is the hit. */
  readonly place: SearchPlace | null;
}

/** Properties with text that people have written, besides labels. */
const writtenProps: ReadonlySet<string> = new Set(['alternative', 'title', 'url']);

/** Finds text regardless of case and accents, in the order of the objects. */
export function searchObjects(
  objects: Iterable<BoardObject>,
  { text, ...filter }: SearchQuery,
): SearchHit[] {
  const { folded: wanted } = foldText(text.trim());
  const passes = passing(filter);
  if (wanted === '' && passes === null) return [];
  const hits: SearchHit[] = [];
  for (const object of objects) {
    if (passes?.(object) === false) continue;
    if (wanted === '') hits.push({ object: object.id, place: null });
    else for (const place of placesIn(object, wanted)) hits.push({ object: object.id, place });
  }
  return hits;
}

/** Everything the objects can be filtered by. */
export function filterChoices(objects: Iterable<BoardObject>): SearchFilter {
  const kinds = new Set<ObjectKind>();
  const colors = new Set<SearchColor>();
  const labels: string[] = [];
  for (const object of objects) {
    kinds.add(object.kind);
    const color = colorOf(object);
    if (color !== null) colors.add(color);
    labels.push(...labelsOf(object));
  }
  return {
    kinds: [...kinds],
    colors: [...colors],
    labels: uniqueLabels(labels),
  };
}

/** `null` if the filter lets everything through. */
function passing({
  kinds,
  colors,
  labels,
}: SearchFilter): ((object: BoardObject) => boolean) | null {
  const wanted = new Set(labels.map((label) => foldText(label).folded));
  if (kinds.length + colors.length + wanted.size === 0) return null;
  return (object) =>
    (kinds.length === 0 || kinds.includes(object.kind)) &&
    (colors.length === 0 || isOneOf(colorOf(object), colors)) &&
    (wanted.size === 0 || labelsOf(object).some((label) => wanted.has(foldText(label).folded)));
}

function isOneOf<T>(value: T | null, wanted: readonly T[]): boolean {
  return value !== null && wanted.includes(value);
}

function labelsOf(object: BoardObject): string[] {
  return object.kind === 'note' || object.kind === 'card' ? labelNamesOf(object) : [];
}

/** The one colour they have is the one people would name. */
const coloredKinds = ['note', 'card', 'text', 'connector', 'mindmap_node'] as const;

function hasOneColor(object: BoardObject): object is AnyObjectOf<(typeof coloredKinds)[number]> {
  return coloredKinds.some((kind) => kind === object.kind);
}

/** Colour people would name: that of the paper or the fill, otherwise that of the line or the text. */
export function colorOf(object: BoardObject): SearchColor | null {
  if (hasOneColor(object)) return object.props.color;
  if (object.kind === 'frame') return visibleOf(object.props.fill);
  if (object.kind !== 'shape') return null;
  return visibleOf(object.props.fill) ?? visibleOf(object.props.stroke);
}

function visibleOf<Color extends string>(color: Color | 'none'): Color | null {
  return color === 'none' ? null : color;
}

/** A paragraph or property that people can search in. */
interface SearchedText {
  readonly field: string;
  readonly paragraph: number;
  readonly text: FoldedText;
}
/** Every character typed asks for the same texts again. Objects never change, they are replaced. */
const searched = new WeakMap<BoardObject, readonly SearchedText[]>();

function* placesIn(object: BoardObject, wanted: string): Generator<SearchPlace> {
  const texts = searched.get(object) ?? [...searchedTexts(object)];
  searched.set(object, texts);
  for (const { field, paragraph, text } of texts) {
    for (const range of rangesIn(text, wanted)) yield { field, paragraph, ...range };
  }
}

function* searchedTexts(object: BoardObject): Generator<SearchedText> {
  for (const [field, { content }] of Object.entries(object.texts)) {
    // Texts of a former kind are kept, but nobody sees them.
    if (!acceptsField(object, field)) continue;
    for (const [paragraph, { content: nodes = [] }] of content.content.entries()) {
      const [only, ...others] = nodes;
      if (only === undefined) continue;
      const text = others.reduce((sum, node) => sum + node.text, only.text);
      yield { field, paragraph, text: foldText(text) };
    }
  }
  for (const [field, value] of Object.entries(propsOf(object))) {
    if (typeof value !== 'string') continue;
    if (!writtenProps.has(field) && !field.startsWith('labels/')) continue;
    yield { field, paragraph: 0, text: foldText(value) };
  }
}

/** Everything people can read in an object, one entry for each paragraph or property. */
export function writtenIn(object: BoardObject): string[] {
  const paragraphs = Object.entries(object.texts)
    .filter(([field]) => acceptsField(object, field))
    .flatMap(([, { content }]) => plainText(content).split('\n'));
  const properties = Object.entries(propsOf(object)).flatMap(([name, value]) =>
    typeof value === 'string' && (writtenProps.has(name) || name.startsWith('labels/'))
      ? [value]
      : [],
  );
  return [...paragraphs, ...properties].filter((text) => text.trim() !== '');
}

export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/** Every match in a text regardless of case and accents, in order and without overlaps. */
export function matchesOf(text: string, search: string): TextRange[] {
  const { folded } = foldText(search.trim());
  return folded === '' ? [] : [...rangesIn(foldText(text), folded)];
}

/** The part of a text around the first match, or `null` without a match. */
export function excerptAround(text: string, wanted: string, longest: number): string | null {
  const { folded } = foldText(wanted.trim());
  if (folded === '') return null;
  const [range] = rangesIn(foldText(text), folded);
  if (range === undefined) return null;
  const spare = Math.max(0, longest - (range.end - range.start));
  const latest = Math.max(0, text.length - longest);
  const start = Math.min(Math.max(0, range.start - Math.floor(spare / 2)), latest);
  const end = Math.min(text.length, start + longest);
  // Never cuts a character in two.
  const part = text.slice(start, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '');
  return `${start > 0 ? '…' : ''}${part.trim()}${end < text.length ? '…' : ''}`;
}

function* rangesIn({ folded, originAt }: FoldedText, wanted: string): Generator<TextRange> {
  let at = folded.indexOf(wanted);
  while (at !== -1) {
    let behind = at + wanted.length;
    // One character may have become several, and the match may end between them.
    while (behind < folded.length && originAt(behind) === originAt(behind - 1)) behind += 1;
    yield { start: originAt(at), end: originAt(behind) };
    at = folded.indexOf(wanted, behind);
  }
}
