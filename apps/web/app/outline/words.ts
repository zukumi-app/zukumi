import {
  acceptsField,
  captionsOf,
  cellField,
  columnsOf,
  columnTitleField,
  emojiOf,
  kanbanColumnsOf,
  lanesOf,
  plainText,
  rowsOf,
  type BoardObject,
} from '@zukumi/model';
import { targetOf } from '../kinds/link_card/link-address';

/** The texts of an object people write in, in the order they read them. */
export function fieldsOf(object: BoardObject): string[] {
  switch (object.kind) {
    // Whatever it may contain, only its writer gets to see it.
    case 'hidden_sheet':
      return [];
    case 'table':
      return rowsOfCells(object).flat();
    case 'kanban':
      return ['text', ...kanbanColumnsOf(object.props).map(({ id }) => columnTitleField(id))];
    case 'lanes':
      return ['text', ...lanesOf(object.props).map(({ id }) => `title/${id}`)];
    case 'card':
      return ['text', 'description'];
    case 'connector': {
      const written = captionsOf(object).map(({ field }) => field);
      return written.length === 0 ? ['text'] : written;
    }
    default:
      return acceptsField(object, 'text') ? ['text'] : [];
  }
}

/** All that an object says, one part per line. */
export function wordsOf(object: BoardObject): string {
  switch (object.kind) {
    case 'image':
      return object.props.alternative;
    case 'link_card':
      return lines([object.props.title, targetOf(object.props.url)]);
    case 'sticker':
      return emojiOf(object.props.emoji);
    case 'table':
      return lines(
        rowsOfCells(object).map((cells) =>
          cells
            .map((field) => textIn(object, field))
            .filter((text) => text !== '')
            .join(' · '),
        ),
      );
    default:
      return lines(fieldsOf(object).map((field) => textIn(object, field)));
  }
}

function rowsOfCells({ props }: Extract<BoardObject, { kind: 'table' }>): string[][] {
  const columns = columnsOf(props);
  return rowsOf(props).map((row) => columns.map((column) => cellField(row.id, column.id)));
}

export function textIn({ texts }: BoardObject, field: string): string {
  const content = texts[field]?.content;
  return content === undefined ? '' : plainText(content).trim();
}

function lines(parts: readonly string[]): string {
  return parts.filter((part) => part !== '').join('\n');
}
