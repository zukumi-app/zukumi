import type { Point, StickerName } from '@zukumi/model';
import { shallowRef, type ShallowRef } from 'vue';
import type { ContentKind } from '../kinds/new-content';
import { linkContent, stickerContent } from '../kinds/plain-content';
import { Adder, type ChosenTool, type InsertingSurroundings } from './adder';
import type { BuildingBlock } from './building-blocks';
import type { ListTarget } from './list-insertion';
import { Lists } from './lists';
import type { NoteRows } from './note-rows';

export { withInsertionTools } from './insertion-parts';

/** What is open above the toolbar. */
export type InsertMenu = 'blocks' | 'link' | 'stickers';

export interface Inserting {
  readonly menu: ShallowRef<InsertMenu | null>;
  /** Text the list begins with, `null` while the panel is closed. */
  readonly list: Readonly<ShallowRef<string | null>>;
  insert: (block: BuildingBlock) => void;
  insertSticker: (sticker: StickerName) => void;
  insertLink: (url: string) => void;
  /** Keeps what is in the panel for the next time. */
  rememberList: (text: string) => void;
  previewList: (rows: NoteRows, target: ListTarget) => void;
  confirmList: () => Promise<void>;
  closeList: () => void;
  /** Closes the panel only while nothing is in it. */
  leaveList: () => void;
  /** Text from another program. */
  paste: (text: string, at: Point) => void;
}

const contentKinds: ReadonlySet<BuildingBlock> = new Set<ContentKind>([
  'card',
  'document',
  'kanban',
  'lanes',
  'mindmap_node',
  'pad',
  'table',
]);

function isContent(block: BuildingBlock): block is ContentKind {
  return contentKinds.has(block);
}

/** Everything that comes onto the board without a place in the toolbar. */
export function useInserting(surroundings: InsertingSurroundings): Inserting {
  const { board, chooseTool } = surroundings;
  const menu: Inserting['menu'] = shallowRef(null);
  const list = shallowRef<string | null>(null);
  const adder = new Adder(surroundings);
  const lists = new Lists(surroundings, adder, list);

  /** What the other blocks do instead of adding something at once. */
  const beginnings: Readonly<Record<Exclude<BuildingBlock, ContentKind>, () => void>> = {
    ...toolBeginnings(chooseTool),
    room: () => {
      chooseTool('room');
      // Without a pointer Enter on the canvas asks for the distance.
      board()?.engine.focus();
    },
    list: () => {
      lists.open();
    },
    image: surroundings.choosePictures,
    template: surroundings.chooseTemplate,
    link_card: () => {
      menu.value = 'link';
    },
    sticker: () => {
      menu.value = 'stickers';
    },
  };

  return {
    menu,
    list,
    insert: (block) => {
      menu.value = null;
      if (isContent(block)) void adder.addBlock(block);
      else beginnings[block]();
    },
    insertSticker: (sticker) => void adder.add(stickerContent(sticker)),
    insertLink: (url) => {
      menu.value = null;
      void adder.add(linkContent(url)).then(() => board()?.engine.focus());
    },
    ...listActions(lists),
    paste: (text, at) => void adder.prepare(lists.paste(text, at)),
  };
}

function listActions(
  lists: Lists,
): Pick<Inserting, 'rememberList' | 'previewList' | 'confirmList' | 'closeList' | 'leaveList'> {
  return {
    rememberList: (text) => {
      lists.remember(text);
    },
    previewList: (rows, target) => void lists.preview(rows, target),
    confirmList: () => lists.confirm(),
    closeList: () => {
      lists.close();
    },
    leaveList: () => {
      lists.leave();
    },
  };
}

function toolBeginnings(
  chooseTool: InsertingSurroundings['chooseTool'],
): Record<Exclude<ChosenTool, 'room'>, () => void> {
  const choosing = (tool: ChosenTool) => (): void => {
    chooseTool(tool);
  };
  return {
    comment: choosing('comment'),
    connector: choosing('connector'),
    frame: choosing('frame'),
    hand: choosing('hand'),
    laser: choosing('laser'),
    note: choosing('note'),
    shape: choosing('shape'),
    stroke: choosing('stroke'),
    text: choosing('text'),
  };
}
