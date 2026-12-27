import { labelNamesOf, type BoardObject } from '@zukumi/model';
import { shortText } from '../announce/describe-change';
import type { TextKey } from '../composables/useText';

type Translate = (key: TextKey, values?: Record<string, string | number>) => string;

export interface Circumstances {
  /** What holds the object, if it is no frame. */
  readonly holder: BoardObject | null;
  /** Who has written a note, if everybody may see that. */
  readonly author: string | null;
  readonly votes: string | null;
}

/** What an object is, apart from its words. Of a hidden note nothing else is told. */
export function aboutObject(
  object: BoardObject,
  { holder, author, votes }: Circumstances,
  text: Translate,
): string {
  if (object.kind === 'hidden_sheet') return text('kind.hidden_sheet');
  const isPaper = object.kind === 'note' || object.kind === 'card';
  const about = [
    object.kind === 'shape' ? text(`variant.${object.props.variant}`) : text(`kind.${object.kind}`),
    ...(isPaper ? [text(`color.${object.props.color}`), ...labelNamesOf(object)] : []),
    ...(holder === null ? [] : [text('outline.within', { holder: titleOf(holder, text) })]),
    ...(object.props.locked ? [text('selection.locked')] : []),
    ...(object.props.protected ? [text('selection.protected')] : []),
    ...(votes === null ? [] : [votes]),
  ].join(', ');
  return author === null ? about : text('board.describe.by', { object: about, name: author });
}

/** A short name, to mention the object elsewhere. */
export function titleOf(object: BoardObject, text: Translate): string {
  const words = object.kind === 'hidden_sheet' ? '' : shortText(object);
  return words === '' ? text(`kind.${object.kind}`) : words;
}
