import { type z } from 'zod';
import { entryFieldPattern, idSchema } from '../base.ts';
import { card } from './card.ts';
import { connector } from './connector.ts';
import { baseShape, turnableShape, type KindDefinition } from './definition.ts';
import { frame } from './frame.ts';
import { hiddenSheet } from './hidden-sheet.ts';
import { image } from './image.ts';
import { kanban } from './kanban.ts';
import { lanes } from './lanes.ts';
import { linkCard } from './link-card.ts';
import { mindmapNode } from './mindmap-node.ts';
import { note } from './note.ts';
import { pad } from './pad.ts';
import { personFigure } from './person-figure.ts';
import { shape } from './shape.ts';
import { stack } from './stack.ts';
import { sticker } from './sticker.ts';
import { stroke } from './stroke.ts';
import { table } from './table.ts';
import { text } from './text.ts';

/** The only registry. A new kind is one file and one line here. */
export const kinds = {
  note,
  text,
  shape,
  connector,
  frame,
  stroke,
  image,
  table,
  card,
  kanban,
  mindmap_node: mindmapNode,
  sticker,
  link_card: linkCard,
  lanes,
  stack,
  person_figure: personFigure,
  pad,
  hidden_sheet: hiddenSheet,
} as const;

export type ObjectKind = keyof typeof kinds;
/** Kinds that people create. All others only come from the server. */
export type CreatableKind = Exclude<ObjectKind, 'hidden_sheet'>;
export type PropsByKind = {
  [K in ObjectKind]: z.infer<(typeof kinds)[K]['schema']>;
};

export const objectKinds = Object.keys(kinds).filter(isObjectKind);

export const creatableKinds = objectKinds.filter(
  (kind): kind is CreatableKind => kind !== 'hidden_sheet',
);

export function isObjectKind(name: string): name is ObjectKind {
  return Object.hasOwn(kinds, name);
}

const definitions: { [K in ObjectKind]: KindDefinition<PropsByKind[K]> } = kinds;

/** Keeps the link between kind and properties, which the compiler loses when reading the registry. */
export function kindDefinition<K extends ObjectKind>(kind: K): KindDefinition<PropsByKind[K]> {
  return definitions[kind];
}

const writableProperties = new Set(objectKinds.flatMap(writablePropertiesOf));
const collections = new Set(objectKinds.flatMap((kind) => Object.keys(kinds[kind].collections)));
const textFields = new Set<string>(objectKinds.flatMap((kind) => kinds[kind].textFields));

/** Whether any kind lets a browser write the property. Also answers for objects that are gone. */
export function isWritableProperty(name: string): boolean {
  return writableProperties.has(name) || isEntry(name);
}

/** Whether any kind has the text field. */
export function isTextField(name: string): boolean {
  return textFields.has(name) || entryFieldPattern.test(name);
}

/** Whether the property is an entry of a collection some kind has. */
export function isEntry(name: string): boolean {
  const [collection = '', id, ...rest] = name.split('/');
  return collections.has(collection) && rest.length === 0 && idSchema.safeParse(id).success;
}

/** Whether objects of the kind can have the property, entries of collections included. */
export function hasProperty(kind: ObjectKind, name: string): boolean {
  if (propertyNames(kind).includes(name)) return true;
  return isEntry(name) && Object.hasOwn(kinds[kind].collections, name.split('/')[0] ?? '');
}

/** Names of all properties of a kind. */
export function propertyNames(kind: ObjectKind): string[] {
  return [...new Set([...Object.keys(baseShape), ...Object.keys(kinds[kind].defaults())])];
}

/** Names of the properties only this kind has or shares with few others. */
export function ownPropertyNames(kind: ObjectKind): string[] {
  const common = { ...baseShape, ...turnableShape };
  return propertyNames(kind).filter((name) => !Object.hasOwn(common, name));
}

function writablePropertiesOf(kind: ObjectKind): string[] {
  const reserved: readonly string[] = kinds[kind].serverProps;
  return propertyNames(kind).filter((name) => !reserved.includes(name));
}
