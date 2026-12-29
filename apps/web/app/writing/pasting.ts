import { linkSchema, type RichText } from '@zukumi/model';
import { DOMSerializer, Slice, type Node } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { directionIn, docFrom, editorSchema, listOf, plainContent } from './editor-schema';
import { addressWritten, commanded, setList } from './text-commands';

export interface Pasted {
  readonly plain: string;
  /** `null` if the other program only offers plain text. */
  readonly formatted: RichText | null;
}

/** `null` if there is nothing to insert. */
export function pasted(state: EditorState, { plain, formatted }: Pasted): Transaction | null {
  const address = linkSchema.safeParse(plain.trim());
  if (address.success) {
    const { data: href } = address;
    // Only marked words get a link. One beside the caret already leads somewhere.
    if (state.selection.empty) return addressWritten(state, href);
    return commanded(state, { type: 'link', href });
  }
  // Some programs send along formatting that holds nothing but a picture.
  const shown = formatted?.content.some(({ content = [] }) => content.length > 0) === true;
  if (plain === '' && !shown) return null;
  const { tr, selection, storedMarks } = state;
  if (shown) return inserted(state, tr, formatted);
  const { $from, from } = selection;
  const marks = storedMarks ?? $from.marks();
  inserted(state, tr, plainContent(plain.replaceAll('\t', ' ')));
  // Characters without a look of their own go on like the text around them.
  for (const mark of marks) tr.addMark(from, tr.selection.from, mark);
  return tr;
}

function inserted({ selection }: EditorState, tr: Transaction, content: RichText): Transaction {
  const { $from } = selection;
  const around = listOf($from.parent);
  const isLineEmpty = $from.parent.content.size === 0;
  tr.replaceSelection(new Slice(docFrom(content).content, 1, 1));
  if (isLineEmpty) takeDirection(tr, $from.before(), content);
  const goingOn = around === null ? null : withoutTick(around);
  let at = $from.before();
  for (const [index, { attrs }] of content.content.entries()) {
    const list = attrs ?? goingOn;
    // Text pasted into a line leaves the line what it is.
    if (index > 0 || (isLineEmpty && around === null)) setList(tr, at, list);
    at += tr.doc.nodeAt(at)?.nodeSize ?? 0;
  }
  return tr.scrollIntoView();
}

function takeDirection(tr: Transaction, at: number, { content: [first] }: RichText): void {
  if (first?.direction !== undefined) tr.setNodeAttribute(at, 'direction', first.direction);
}

function withoutTick<T extends { checked?: boolean }>(list: T): T {
  return list.checked === undefined ? list : { ...list, checked: false };
}

/** What copied text brings along, readable for other programs as well. */
export const clipboardSerializer = new DOMSerializer(
  {
    ...DOMSerializer.nodesFromSchema(editorSchema),
    paragraph: (node: Node) => {
      const list = listOf(node);
      const direction = directionIn(node);
      return [
        'p',
        {
          style: 'white-space: pre-wrap',
          ...(direction !== null && { dir: direction, 'data-direction': direction }),
          ...(list !== null && {
            'data-list': list.list,
            'data-level': String(list.level),
            'data-checked': String(list.checked === true),
          }),
        },
        0,
      ];
    },
  },
  {
    ...DOMSerializer.marksFromSchema(editorSchema),
    link: ({ attrs }) => ['a', { href: String(attrs['href']) }, 0],
  },
);
