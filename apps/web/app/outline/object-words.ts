import { emojiOf, type BoardObject } from '@zukumi/model';
import { targetOf } from '../kinds/link_card/link-address';
import { fieldsOf, rowsOfCells, textIn } from './words';

/** All that an object says, one part per line. */
export function wordsOf(object: BoardObject): string {
  if (object.kind === 'image') return object.props.alternative;
  if (object.kind === 'link_card') return lines([object.props.title, targetOf(object.props.url)]);
  if (object.kind === 'sticker') return emojiOf(object.props.emoji);
  if (object.kind !== 'table') return lines(fieldsOf(object).map((field) => textIn(object, field)));
  return lines(
    rowsOfCells(object).map((cells) =>
      cells
        .map((field) => textIn(object, field))
        .filter((text) => text !== '')
        .join(' · '),
    ),
  );
}

function lines(parts: readonly string[]): string {
  return parts.filter((part) => part !== '').join('\n');
}
