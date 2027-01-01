import {
  emojiOf,
  plainText,
  type BoardObject,
  type RichText,
  type TextDirection,
} from '@zukumi/model';
import { targetOf } from '../kinds/link_card/link-address';
import { fieldsOf, rowsOfCells, textIn } from './words';

type Translate = (key: 'board.describe.empty' | 'writing.ticked' | 'writing.unticked') => string;

export interface Part {
  readonly words: string;
  /** Said by Zukumi in the language of the person, not written on the board. */
  readonly isAdded: boolean;
}

export interface Line {
  /** Without a choice of the writer, the first letter decides, as on the board. */
  readonly direction: TextDirection | 'auto';
  readonly parts: readonly Part[];
}

/** All that an object says, line by line. */
export function linesOf(object: BoardObject, text: Translate): Line[] {
  if (object.kind === 'image') return written(object.props.alternative);
  if (object.kind === 'link_card') {
    return [object.props.title, targetOf(object.props.url)].flatMap((words) => written(words));
  }
  if (object.kind === 'sticker') return written(emojiOf(object.props.emoji));
  const read = (field: string): Line[] => readText(object.texts[field]?.content, text);
  if (object.kind !== 'table') return fieldsOf(object).flatMap(read);
  const empty: Line = { direction: 'auto', parts: [added(text('board.describe.empty'))] };
  return rowsOfCells(object)
    .filter((cells) => cells.some((field) => textIn(object, field) !== ''))
    .map((cells) => {
      const row = cells.map((field) => {
        const lines = read(field);
        return { parts: joined(lines.length === 0 ? [empty] : lines, '\n') };
      });
      return { direction: 'auto', parts: joined(row, ' · ') };
    });
}

/** The text with the state of every item of a checklist in front of it. */
function readText(content: RichText | undefined, text: Translate): Line[] {
  return (content?.content ?? []).flatMap((paragraph) => {
    const words = plainText({ type: 'doc', content: [paragraph] }).trim();
    const direction = paragraph.direction ?? 'auto';
    if (paragraph.attrs?.list !== 'check' || words === '') return written(words, direction);
    const state = text(paragraph.attrs.checked === true ? 'writing.ticked' : 'writing.unticked');
    return [{ direction, parts: [added(state), { words: ` · ${words}`, isAdded: false }] }];
  });
}

function written(words: string, direction: Line['direction'] = 'auto'): Line[] {
  return words === '' ? [] : [{ direction, parts: [{ words, isAdded: false }] }];
}

function added(words: string): Part {
  return { words, isAdded: true };
}

function joined(groups: readonly Pick<Line, 'parts'>[], between: string): Part[] {
  return groups.flatMap(({ parts }, index) =>
    index === 0 ? parts : [{ words: between, isAdded: false }, ...parts],
  );
}
