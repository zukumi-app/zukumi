import type { Id, Point, Rect } from '@zukumi/model';
import type { Ref, ShallowRef } from 'vue';
import type { PictureDesk } from './picture-desk';
import { roomForBar } from '../selection/bar-place';
import { browserCodec } from './browser-codec';
import { rowsFrom, startSize } from './picture-place';
import {
  PictureError,
  preparePicture,
  type PictureProblem,
  type PreparedPicture,
  type Size,
} from './prepare-picture';
import type { PictureTarget } from './waiting-picture';

export interface AddingPorts {
  readonly canvasSize: Readonly<Ref<Size>>;
  /** Files that are still being made smaller. */
  readonly preparing: ShallowRef<number>;
  /** `null` until the board is open. */
  deskOf: () => PictureDesk | null;
  send: (picture: PreparedPicture, target: PictureTarget) => Promise<void>;
  refused: (problem: PictureProblem) => void;
  /** The round of the moment the person has added them, if that keeps the name. */
  readonly unnamedBy: Id | undefined;
}

/** Adds pictures around a point, or on free space. */
export async function addPictures(
  files: readonly Blob[],
  at: Point | null,
  ports: AddingPorts,
): Promise<void> {
  let place: ((size: Size) => Rect) | null = at === null ? null : rowsFrom(at);
  for (const file of files) {
    const picture = await prepared(file, ports);
    const desk = ports.deskOf();
    if (picture === null || desk === null) continue;
    const { camera } = desk.engine;
    const { width, height } = ports.canvasSize.value;
    const { zoom } = camera.view;
    const size = startSize(picture.shown, { width: width / zoom, height: height / zoom });
    place ??= rowsFrom(middleOf(desk.engine.freePlace(size), size));
    const object = crypto.randomUUID();
    const box = place(size);
    if (at === null) camera.ensureVisible(box, roomForBar);
    await ports.send(picture, { type: 'new', object, box, ...madeIn(ports) });
  }
}

/** Asks for a file and shows it in place of what the picture shows now. */
export async function replacePicture(file: Blob, object: Id, ports: AddingPorts): Promise<void> {
  const picture = await prepared(file, ports);
  if (picture !== null) await ports.send(picture, { type: 'replace', object, ...madeIn(ports) });
}

function madeIn({ unnamedBy }: AddingPorts): Pick<PictureTarget, 'unnamedBy'> {
  return unnamedBy === undefined ? {} : { unnamedBy };
}

async function prepared(
  file: Blob,
  { preparing, refused }: AddingPorts,
): Promise<PreparedPicture | null> {
  preparing.value += 1;
  try {
    return await preparePicture(file, browserCodec);
  } catch (error) {
    refused(error instanceof PictureError ? error.code : 'unreadable');
    return null;
  } finally {
    preparing.value -= 1;
  }
}

function middleOf({ x, y }: Point, { width, height }: Size): Point {
  return { x: x + width / 2, y: y + height / 2 };
}
