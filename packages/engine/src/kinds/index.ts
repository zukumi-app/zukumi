import type { ObjectKind } from '@zukumi/model';
import { connectorView } from './connector.ts';
import { frameView } from './frame.ts';
import { imageView } from './image.ts';
import type { KindView } from './kind-view.ts';
import { later } from '../later/index.ts';
import { noteView } from './note.ts';
import { shapeView } from './shape.ts';
import { stickerView } from './sticker.ts';
import { strokeView } from './stroke.ts';
import { textView } from './text.ts';

/**
 * Kinds that are there from the start come first. A new kind is one file and one line, or for a later
 * one a line here and one with the later views.
 */
const kindViews: { readonly [K in ObjectKind]: KindView<K> } = {
  note: noteView,
  text: textView,
  shape: shapeView,
  connector: connectorView,
  frame: frameView,
  stroke: strokeView,
  image: imageView,
  sticker: stickerView,
  get card() {
    return later().laterViews.card;
  },
  get hidden_sheet() {
    return later().laterViews.hidden_sheet;
  },
  get kanban() {
    return later().laterViews.kanban;
  },
  get lanes() {
    return later().laterViews.lanes;
  },
  get link_card() {
    return later().laterViews.link_card;
  },
  get mindmap_node() {
    return later().laterViews.mindmap_node;
  },
  get pad() {
    return later().laterViews.pad;
  },
  get person_figure() {
    return later().laterViews.person_figure;
  },
  get stack() {
    return later().laterViews.stack;
  },
  get table() {
    return later().laterViews.table;
  },
};

/** Keeps the link between kind and object for the compiler. */
export function viewOf<K extends ObjectKind>({ kind }: { readonly kind: K }): KindView<K> {
  return kindViews[kind];
}
