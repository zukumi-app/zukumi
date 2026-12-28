import {
  limits,
  outerRect,
  readBoardFile,
  type BoardObject,
  type DocumentView,
  type FileImage,
  type Id,
  type Operation,
  type OwnText,
  type Point,
  type ReadBoardFile,
  type Rect,
} from '@zukumi/model';
import { cloneOperations } from '@zukumi/model/text';
import { highestOrder } from '../connection/adoption';
import { unionOf } from '../selection/move';

/** What a file contains, read and checked. */
export type FileContents = Extract<ReadBoardFile, { ok: true }>;
type Refusal = Extract<ReadBoardFile, { ok: false }>['reason'];
export type OpenedFile =
  FileContents | { readonly ok: false; readonly reason: Refusal | 'too_large' };

/** Looks into a file without changing anything. The size counts before anything is read. */
export async function openBoardFile(file: Pick<Blob, 'size' | 'text'>): Promise<OpenedFile> {
  if (file.size > limits.boardFileBytes) return { ok: false, reason: 'too_large' };
  const content = parsed(await file.text());
  return readBoardFile(content);
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Not a board file, like anything else the schema refuses.
    return undefined;
  }
}

export interface BringInPorts {
  /** Stores a picture for the board. */
  store: (media: Id, picture: Blob) => Promise<unknown>;
  newId: () => Id;
}

/** Every picture the objects show, once. */
export function picturesIn({ objects }: Pick<FileContents, 'objects'>): Id[] {
  const media = objects.flatMap((object) => (object.kind === 'image' ? [object.props.media] : []));
  return [...new Set(media)];
}

/** Stores the pictures under new ids and answers with the objects that use them. */
export async function withStoredPictures(
  contents: Pick<FileContents, 'objects' | 'images'>,
  { store, newId }: BringInPorts,
): Promise<BoardObject[]> {
  const stored = new Map<Id, Id>();
  for (const original of picturesIn(contents)) {
    const image = contents.images.get(original);
    if (image === undefined) continue;
    const media = newId();
    await store(media, toBlob(image));
    stored.set(original, media);
  }
  return contents.objects.map((object) => {
    const media = object.kind === 'image' ? stored.get(object.props.media) : undefined;
    return object.kind === 'image' && media !== undefined
      ? { ...object, props: { ...object.props, media } }
      : object;
  });
}

/** What the board has to say before objects can come onto it. */
export interface Destination {
  readonly view: DocumentView;
  /** The upper left corner of an area where nothing lies. */
  freePlace: (size: Pick<Rect, 'width' | 'height'>) => Point;
}

interface Arranged {
  readonly operations: Operation[];
  readonly texts: OwnText[];
  readonly created: Id[];
}
/** Finds the place only when everything else is ready, because the board goes on changing. */
export type Arrange = (destination: Destination) => Arranged;

/** Puts the objects on free space, as new ones that nobody here has written. */
export function arrangementOf(objects: readonly BoardObject[]): Arrange {
  return ({ view, freePlace }) => {
    const area = areaOf(objects);
    if (area === null) return { operations: [], texts: [], created: [] };
    const { operations, texts } = cloneOperations(objects, {
      newId: () => crypto.randomUUID(),
      by: offsetTo(area, freePlace(area)),
      order: { below: highestOrder(view), above: null },
      origin: 'import',
    });
    const created = operations.flatMap((operation) =>
      operation.op === 'create' ? [operation.object] : [],
    );
    return { operations, texts, created };
  };
}

/** The area the objects take up, `null` for an empty file. */
export function areaOf(objects: readonly BoardObject[]): Rect | null {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return unionOf(objects.map((object) => outerRect(object, (id) => byId.get(id))));
}

/** How far the objects have to move for their upper left corner to lie at the place. */
export function offsetTo(area: Rect, corner: Point): Point {
  return { x: corner.x - area.x, y: corner.y - area.y };
}

function toBlob({ type, data }: FileImage): Blob {
  const text = atob(data);
  return new Blob([Uint8Array.from(text, (character) => character.charCodeAt(0))], { type });
}
