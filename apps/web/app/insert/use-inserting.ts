import type { Engine } from '@zukumi/engine';
import type { BoardObject, Id, Point, StickerName } from '@zukumi/model';
import { nextTick, shallowRef, type ShallowRef } from 'vue';
import { loadEngineParts } from '../board/engine-parts';
import { linkIn } from '../kinds/link_card/link-address';
import type { ContentKind } from '../kinds/new-content';
import { linkContent, stickerContent, type NewContent } from '../kinds/plain-content';
import type { WaitingField } from '../loading/waiting-field';
import { roomForBar } from '../selection/bar-place';
import type { Templates } from '../toolbar/templates';
import { isOffered, type BuildingBlock } from './building-blocks';
import type { ListBoard, ListInsertion, ListTarget } from './list-insertion';
import type { NoteRows } from './note-rows';
import type { NewTexts } from './new-texts';

export interface InsertingBoard extends ListBoard {
  readonly engine: ListBoard['engine'] & Pick<Engine, 'focus' | 'sizeOf'>;
}

type Size = Parameters<Engine['freePlace']>[0];
type ChosenTool = 'connector' | 'frame' | 'laser' | 'note' | 'room' | 'shape' | 'stroke' | 'text';

export interface InsertingSurroundings {
  board(): InsertingBoard | null;
  templates(): Templates;
  /** Names of the first columns of a kanban board. */
  columnTitles(): readonly string[];
  /** The person puts it on the canvas next. */
  chooseTool(tool: ChosenTool): void;
  choosePictures(): void;
  chooseTemplate(): void;
  write(object: BoardObject, field: string): void;
  /** Keeps what the person types until the new object can take it. */
  keepTyped(object: Id): WaitingField;
  /** Tells the canvas what covers it right now. */
  measureRoom(): void;
  /** A pad looks like an empty note, so somebody has to say what it is for. */
  explainPad(): void;
}

/** What is open above the toolbar. */
export type InsertMenu = 'blocks' | 'link' | 'stickers';

interface Adding {
  readonly object?: Id;
  /** Free space without one. */
  readonly middle?: Point;
  readonly typed?: WaitingField;
}

export interface Inserting {
  readonly menu: ShallowRef<InsertMenu | null>;
  /** Text the list begins with, `null` while the panel is closed. */
  readonly list: Readonly<ShallowRef<string | null>>;
  insert(block: BuildingBlock): void;
  insertSticker(sticker: StickerName): void;
  insertLink(url: string): void;
  previewList(rows: NoteRows, target: ListTarget): void;
  confirmList(): Promise<void>;
  closeList(): void;
  /** Text from another program. */
  paste(text: string, at: Point): void;
}

/** Everything that comes onto the board without a place in the toolbar. */
export function useInserting(surroundings: InsertingSurroundings): Inserting {
  const menu: Inserting['menu'] = shallowRef(null);
  const list = shallowRef<string | null>(null);
  let insertion: ListInsertion | null = null;

  async function lists(): Promise<ListInsertion> {
    const { ListInsertion: Insertion } = await loadInsertionTools();
    insertion ??= new Insertion({
      board: () => surroundings.board(),
      templates: () => surroundings.templates(),
    });
    return insertion;
  }

  function closeList(): void {
    if (list.value === null) return;
    insertion?.giveUp();
    list.value = null;
    surroundings.board()?.engine.focus();
  }

  function insert(block: BuildingBlock): void {
    menu.value = null;
    switch (block) {
      case 'list':
        list.value = '';
        break;
      case 'connector':
      case 'frame':
      case 'laser':
      case 'note':
      case 'shape':
      case 'stroke':
      case 'text':
        surroundings.chooseTool(block);
        break;
      case 'room':
        surroundings.chooseTool(block);
        // Without a pointer Enter on the canvas asks for the distance.
        surroundings.board()?.engine.focus();
        break;
      case 'image':
        surroundings.choosePictures();
        break;
      case 'template':
        surroundings.chooseTemplate();
        break;
      case 'link_card':
        menu.value = 'link';
        break;
      case 'sticker':
        menu.value = 'stickers';
        break;
      default:
        void addBlock(block);
    }
  }

  async function addBlock(kind: ContentKind): Promise<void> {
    const object = crypto.randomUUID();
    // Nobody writes in a pad, so nothing would ever take the text and the focus over.
    const typed = kind === 'pad' ? null : surroundings.keepTyped(object);
    const titles = surroundings.columnTitles();
    const content = loadInsertionTools().then(({ newContent }) =>
      newContent(kind, surroundings.templates(), titles, () => crypto.randomUUID()),
    );
    await add(content, { object, ...(typed !== null && { typed }) });
  }

  async function paste(text: string, at: Point): Promise<void> {
    const url = isOffered('link_card') ? linkIn(text) : null;
    if (url !== null) {
      await add(linkContent(url), { middle: at });
      return;
    }
    const { noteRows } = await loadInsertionTools();
    const [first, ...others] = noteRows(text).flat();
    if (first === undefined) return;
    if (others.length === 0) await (await lists()).addAt(first, at);
    else list.value = text;
  }

  /** Puts an object on free space, or around a point. */
  async function add(
    wanted: NewContent | Promise<NewContent>,
    { object = crypto.randomUUID(), middle, typed }: Adding = {},
  ): Promise<void> {
    const { content, operations, texts, around, creationOf } = await prepared(
      object,
      wanted,
    ).finally(() => typed?.arrived());
    // The menu it was chosen from must no longer count as covering the board.
    await nextTick();
    surroundings.measureRoom();
    const board = surroundings.board();
    const view = board?.session?.view;
    if (board === null || view === undefined) return;
    const placeFor =
      middle === undefined
        ? (size: Size) => freePlaceIn(board.engine, size, content)
        : around(middle);
    const creation = creationOf(content.template, object, view, placeFor, (created) =>
      board.engine.sizeOf(created),
    );
    board.perform([creation, ...operations], [object], texts);
    board.engine.camera.include([object], roomForBar);
    const created = view.get(object);
    if (created !== undefined && content.writeIn !== null) {
      surroundings.write(created, content.writeIn);
    }
    if (created?.kind === 'pad') {
      board.engine.focus();
      surroundings.explainPad();
    }
  }

  return {
    menu,
    list,
    insert,
    insertSticker: (sticker) => void add(stickerContent(sticker)),
    insertLink: (url) => {
      menu.value = null;
      void add(linkContent(url)).then(() => surroundings.board()?.engine.focus());
    },
    previewList: (rows, target) => {
      void lists().then((opened) => {
        if (list.value !== null) opened.preview(rows, target);
      });
    },
    confirmList: async () => {
      await (await lists()).confirm();
      closeList();
    },
    closeList,
    paste: (text, at) => void paste(text, at),
  };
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

const loadTextFormat = () => import('@zukumi/model/text');
export async function loadInsertionTools() {
  const [tools] = await Promise.all([import('./insertion-tools'), loadEngineParts()]);
  return tools;
}

/**
 * For the panels: they only appear together with what they need, so that whoever types right after
 * inserting writes into the new object.
 */
export async function withInsertionTools<Part>(load: () => Promise<Part>): Promise<Part> {
  const [part] = await Promise.all([load(), loadInsertionTools(), loadTextFormat()]);
  return part;
}

async function prepared(object: Id, wanted: NewContent | Promise<NewContent>) {
  const content = await wanted;
  const [tools, texts] = await Promise.all([loadInsertionTools(), textsOf(object, content)]);
  return { ...tools, ...texts, content };
}

/** The format of texts is loaded only when there is one. */
async function textsOf(object: Id, { texts }: NewContent): Promise<NewTexts> {
  if (Object.keys(texts).length === 0) return { operations: [], texts: [] };
  const [{ newTexts }, { textUpdateFrom }] = await Promise.all([
    loadInsertionTools(),
    loadTextFormat(),
  ]);
  return newTexts(object, texts, textUpdateFrom);
}
