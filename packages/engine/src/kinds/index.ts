import type { ObjectKind } from '@zukumi/model';
import { connectorView } from './connector.ts';
import { frameView } from './frame.ts';
import { imageView } from './image.ts';
import type { KindView } from './kind-view.ts';
import { isLaterKind, later, type LaterKind } from '../later/index.ts';
import { noteView } from './note.ts';
import { shapeView } from './shape.ts';
import { stickerView } from './sticker.ts';
import { strokeView } from './stroke.ts';
import { textView } from './text.ts';

/** Kinds that are there from the start. A new kind is one file and one line, here or with the later ones. */
const kindViews: { readonly [K in Exclude<ObjectKind, LaterKind>]: KindView<K> } = {
  note: noteView,
  text: textView,
  shape: shapeView,
  connector: connectorView,
  frame: frameView,
  stroke: strokeView,
  image: imageView,
  sticker: stickerView,
};

/** Keeps the link between kind and object for the compiler. */
export function viewOf<K extends ObjectKind>(object: { readonly kind: K }): KindView<K> {
  const { kind }: { readonly kind: ObjectKind } = object;
  const view = isLaterKind(kind) ? later().laterViews[kind] : kindViews[kind];
  // Both tables name the view of a kind under that very kind.
  return view as unknown as KindView<K>;
}
