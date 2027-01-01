import { z } from 'zod';
import {
  base64Schema,
  idSchema,
  languageSchema,
  recordSchema,
  type Base64,
  type Id,
  type Language,
} from './base.ts';
import { isAssigneeProperty } from './kinds/assignees.ts';
import { isObjectKind, kindDefinition } from './kinds/index.ts';
import { limits } from './limits.ts';
import { acceptsField } from './object-changes.ts';
import { boardObjectSchema, type BoardObject } from './objects.ts';
import {
  emptyTextField,
  plainText,
  richTextSchema,
  type RichText,
  type TextField,
} from './rich-text.ts';

/** Neither what is still secret nor who was there. */
const leftOutKinds: ReadonlySet<string> = new Set(['hidden_sheet', 'person_figure']);
/** Raised when an older version of the app could no longer read the file. */
const fileVersion = 1;
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'] as const;

const fileImageSchema = z.object({ type: z.enum(imageTypes), data: base64Schema });
export type FileImage = z.infer<typeof fileImageSchema>;

/** A whole board as a file. It names no people and has no editing state. */
export interface BoardFile {
  format: 'zukumi-board';
  version: typeof fileVersion;
  name: string;
  language: Language;
  /** From bottom to top. */
  objects: FileObject[];
  images: Record<Id, FileImage>;
}
interface FileObject {
  id: Id;
  kind: string;
  props: Record<string, unknown>;
  texts: Record<string, RichText>;
}

/** Only the frame of the file. The objects are checked one by one, so that one can be wrong. */
const envelopeSchema = z.object({
  format: z.literal('zukumi-board'),
  version: z.int().min(1),
  name: z.string(),
  language: languageSchema,
  objects: z.array(z.unknown()),
  images: z.record(z.string(), z.unknown()),
});
const fileObjectSchema = z.object({
  id: idSchema,
  kind: z.string().max(100),
  props: recordSchema,
  texts: z.record(z.string(), richTextSchema),
});

export function writeBoardFile(board: {
  readonly name: string;
  readonly language: Language;
  readonly objects: readonly BoardObject[];
  readonly images: Readonly<Record<Id, FileImage>>;
}): BoardFile {
  const { name, language, objects, images } = board;
  return {
    format: 'zukumi-board',
    version: fileVersion,
    name,
    language,
    objects: objects.filter(({ kind }) => !leftOutKinds.has(kind)).map(fileObjectOf),
    images: { ...images },
  };
}

/** Whether the file of these objects could be read in again. A reveal can exceed the limit of a board. */
export function fitsBoardFile(objects: readonly BoardObject[]): boolean {
  return objects.filter(({ kind }) => !leftOutKinds.has(kind)).length <= limits.objectsPerBoard;
}

function fileObjectOf(object: BoardObject): FileObject {
  const { id, kind, props, texts } = object;
  // A former kind may have left a text that this one has no place for.
  const contents = Object.entries(texts)
    .filter(([field]) => acceptsField(object, field))
    .map(([field, { content }]) => [field, content] as const);
  return { id, kind, props: withoutServerProps(kind, props), texts: Object.fromEntries(contents) };
}

/** Everything about people is among the properties of the server, except whose a card or pad is. */
function withoutServerProps(kind: BoardObject['kind'], props: object): Record<string, unknown> {
  const reserved: readonly string[] = kindDefinition(kind).serverProps;
  const own = Object.entries(props).filter(
    ([name]) => !reserved.includes(name) && !isAssigneeProperty(name),
  );
  return {
    ...Object.fromEntries(own),
    ...('assignee' in props && { assignee: null }),
    // Next to the pad of one person it would name the writer.
    ...('pad' in props && { pad: null }),
  };
}

/** How many objects of a kind were left out. */
export interface LeftOut {
  readonly kind: string;
  readonly count: number;
}

export type ReadBoardFile =
  | {
      readonly ok: true;
      readonly name: string;
      readonly language: Language;
      /** With the ids of the file. Whoever takes them over gives them new ones. */
      readonly objects: BoardObject[];
      readonly images: ReadonlyMap<Id, { type: FileImage['type']; data: Base64 }>;
      /** Of kinds this version does not know. */
      readonly unknown: LeftOut[];
      /** Damaged, for example a picture without its data. */
      readonly damaged: LeftOut[];
    }
  | { readonly ok: false; readonly reason: 'no_board' | 'newer_version' | 'too_many_objects' };

/** Checks every object like one that a browser creates. */
export function readBoardFile(content: unknown): ReadBoardFile {
  const envelope = envelopeSchema.safeParse(content);
  if (!envelope.success) return { ok: false, reason: 'no_board' };
  const { version, name, language, objects: entries } = envelope.data;
  if (version > fileVersion) return { ok: false, reason: 'newer_version' };
  if (entries.length > limits.objectsPerBoard) return { ok: false, reason: 'too_many_objects' };

  const images = readImages(envelope.data.images);
  const { objects, unknown, damaged } = readObjects(entries, images);
  return {
    ok: true,
    name: name.trim().slice(0, limits.boardNameCharacters),
    language,
    objects: [...objects.values()],
    images,
    unknown: counted(unknown),
    damaged: counted(damaged),
  };
}

interface ReadObjects {
  readonly objects: ReadonlyMap<Id, BoardObject>;
  /** Kinds of what was left out, one for each object. */
  readonly unknown: readonly string[];
  readonly damaged: readonly string[];
}

function readObjects(entries: readonly unknown[], images: ReadonlyMap<Id, FileImage>): ReadObjects {
  const objects = new Map<Id, BoardObject>();
  const unknown: string[] = [];
  const damaged: string[] = [];
  for (const entry of entries) {
    const read = fileObjectSchema.safeParse(entry);
    if (!read.success) {
      damaged.push(kindIn(entry));
      continue;
    }
    const { id, kind } = read.data;
    if (!isObjectKind(kind) || leftOutKinds.has(kind)) {
      unknown.push(kind);
      continue;
    }
    const object = objects.has(id) ? null : objectOf(read.data, kind);
    const isComplete = object?.kind !== 'image' || images.has(object.props.media);
    if (object === null || !isComplete) damaged.push(kind);
    else objects.set(id, object);
  }
  return { objects, unknown, damaged };
}

function objectOf(
  { id, props, texts }: z.infer<typeof fileObjectSchema>,
  kind: BoardObject['kind'],
): BoardObject | null {
  const definition = kindDefinition(kind);
  const checked = definition.createSchema.safeParse(withoutServerProps(kind, props));
  if (!checked.success) return null;
  const object = boardObjectSchema.parse({
    id,
    kind,
    props: { ...definition.defaults(), ...checked.data },
    texts: {},
    createdSeq: 0,
    changedSeqs: {},
  });
  const isFitting = Object.entries(texts).every(
    ([field, text]) => acceptsField(object, field) && isWritable(text),
  );
  if (!isFitting) return null;
  const nothing = definition.textFields.map(
    (field) => [field, emptyTextField(id).content] as const,
  );
  const contents = { ...Object.fromEntries(nothing), ...texts };
  const fields = Object.entries(contents).map(([field, content]): [string, TextField] => [
    field,
    { generation: id, content, state: '' },
  ]);
  return { ...object, texts: Object.fromEntries(fields) };
}

/** What the server would accept as a text. */
function isWritable(content: RichText): boolean {
  const text = plainText(content);
  return text.length <= limits.textCharacters && !text.includes('\0') && text.isWellFormed();
}

function readImages(entries: Record<string, unknown>): Map<Id, FileImage> {
  return new Map(
    Object.entries(entries).flatMap(([id, entry]): [Id, FileImage][] => {
      const image = fileImageSchema.safeParse(entry);
      return idSchema.safeParse(id).success && image.success ? [[id, image.data]] : [];
    }),
  );
}

function kindIn(entry: unknown): string {
  const read = z.object({ kind: z.string().max(100) }).safeParse(entry);
  return read.success ? read.data.kind : '';
}

function counted(kinds: readonly string[]): LeftOut[] {
  const groups = Map.groupBy(kinds, (kind) => kind);
  return [...groups].map(([kind, all]) => ({ kind, count: all.length }));
}
