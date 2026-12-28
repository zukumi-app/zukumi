import type { Engine } from '@zukumi/engine';
import type { BoardObject, Id, Point } from '@zukumi/model';
import { nextTick } from 'vue';
import type { NewContent } from '../kinds/plain-content';
import { roomForBar } from '../selection/bar-place';
import type { Adding, InsertingBoard, InsertingSurroundings } from './adder';
import type { loadTextFormat } from './insertion-parts';
import { newTexts, type NewTexts } from './new-texts';
import { around, creationOf } from './object-creation';

type Size = Parameters<Engine['freePlace']>[0];
type LoadFormat = () => ReturnType<typeof loadTextFormat>;
type Prepared = NewTexts & { readonly content: NewContent };

interface AddingPorts {
  readonly surroundings: InsertingSurroundings;
  readonly loadFormat: LoadFormat;
}

/** The format of texts is loaded only when there is one. */
async function preparedFor(
  object: Id,
  wanted: NewContent | Promise<NewContent>,
  loadFormat: LoadFormat,
): Promise<Prepared> {
  const content = await wanted;
  const hasTexts = Object.keys(content.texts).length > 0;
  const format = hasTexts ? await loadFormat() : null;
  const texts: NewTexts =
    format === null
      ? { operations: [], texts: [] }
      : newTexts(object, content.texts, format.textUpdateFrom);
  return { ...texts, content };
}

/** Puts an object on free space, or around a point. */
export async function addContent(
  { surroundings, loadFormat }: AddingPorts,
  wanted: NewContent | Promise<NewContent>,
  { object = crypto.randomUUID(), middle, typed }: Adding = {},
): Promise<void> {
  const prepared = await preparedFor(object, wanted, loadFormat).finally(() => typed?.arrived());
  // The menu it was chosen from must no longer count as covering the board.
  await nextTick();
  surroundings.measureRoom();
  const board = surroundings.board();
  const view = board?.session?.view;
  if (board === null || view === undefined) return;
  const { content, operations, texts } = prepared;
  const placeFor =
    middle === undefined
      ? (size: Size) => freePlaceIn(board.engine, size, content)
      : around(middle);
  const measure = (created: BoardObject): Size => board.engine.sizeOf(created);
  const creation = creationOf(content.template, object, placeFor, { view, measure });
  board.perform([creation, ...operations], [object], texts);
  board.engine.camera.include([object], roomForBar);
  goOn(surroundings, board, { created: view.get(object), field: content.writeIn });
}

/** Somebody writes in the new object next, unless it is a pad. */
function goOn(
  surroundings: InsertingSurroundings,
  board: InsertingBoard,
  { created, field }: { created: BoardObject | undefined; field: string | null },
): void {
  if (created === undefined) return;
  if (field !== null) surroundings.write(created, field);
  if (created.kind !== 'pad') return;
  board.engine.focus();
  surroundings.explainPad();
}

/** In the middle of the room, as it can grow to all sides. */
function freePlaceIn(
  engine: Pick<Engine, 'freePlace'>,
  size: Size,
  { template, room = size }: Pick<NewContent, 'template' | 'room'>,
): Point {
  const width = Math.max(size.width, room.width);
  const height = Math.max(size.height, room.height);
  const { x, y } = engine.freePlace({ width, height }, template.kind);
  return { x: x + (width - size.width) / 2, y: y + (height - size.height) / 2 };
}
