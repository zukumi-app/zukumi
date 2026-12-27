import { linkSchema, type RichText } from '@zukumi/model';
import { DOMSerializer, Slice, type Node } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { docFrom, editorSchema, listOf, plainContent } from './editor-schema';
import { commanded, setList } from './text-commands';

export interface Pasted {
  readonly plain: string;
  /** `null` if the other program only offers plain text. */
  readonly formatted: RichText | null;
}

/** `null` if there is nothing to insert. */
export function pasted(state: EditorState, { plain, formatted }: Pasted): Transaction | null {
  const address = linkSchema.safeParse(plain.trim());
  if (address.success) return commanded(state, { type: 'link', href: address.data });
  // Some programs send along formatting that holds nothing but a picture.
  const shown = formatted?.content.some(({ content = [] }) => content.length > 0) === true;
  if (plain === '' && !shown) return null;
  const content = shown ? formatted : plainContent(plain.replaceAll('\t', ' '));
  const { tr, selection, storedMarks } = state;
  const { $from, from } = selection;
  const around = listOf($from.parent);
  const isLineEmpty = $from.parent.content.size === 0;
  const marks = storedMarks ?? $from.marks();

  tr.replaceSelection(new Slice(docFrom(content).content, 1, 1));

  // Characters without a look of their own go on like the text around them.
  if (!shown) for (const mark of marks) tr.addMark(from, tr.selection.from, mark);
  let at = $from.before();
  for (const [index, { attrs }] of content.content.entries()) {
    const list = attrs ?? (around === null ? null : withoutTick(around));
    // Text pasted into a line leaves the line what it is.
    if (index > 0 || (isLineEmpty && around === null)) setList(tr, at, list);
    at += tr.doc.nodeAt(at)?.nodeSize ?? 0;
  }
  return tr.scrollIntoView();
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
      return [
        'p',
        {
          style: 'white-space: pre-wrap',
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
    link: ({ attrs }) => ['a', { href: String(attrs.href) }, 0],
  },
);
