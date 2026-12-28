import type { Rect } from '@zukumi/model';
import type { EditorView } from 'prosemirror-view';
import { listOf } from './editor-schema';

/** The item of a check list whose box lies under the pointer: everything ahead of its words. */
export function boxAt(editor: EditorView, { target, clientX }: MouseEvent): number | null {
  const line = target instanceof Element ? target.closest('[role=textbox] > p') : null;
  if (line === null) return null;
  const start = editor.posAtDOM(line, 0);
  const node = editor.state.doc.nodeAt(start - 1);
  if (node === null || listOf(node)?.list !== 'check') return null;
  const { left, right } = editor.coordsAtPos(start, 1);
  const isAhead = line.getAttribute('dir') === 'rtl' ? clientX > right : clientX < left;
  return isAhead ? start - 1 : null;
}

/** Where the marked text stands on the screen. Several lines take the width of the field. */
export function markedIn(editor: EditorView, parent: HTMLElement): Rect | null {
  const { from, to, empty } = editor.state.selection;
  if (empty) return null;
  const [start, end] = [editor.coordsAtPos(from, 1), editor.coordsAtPos(to, -1)];
  const field = editor.dom.getBoundingClientRect();
  const isOneLine = start.top === end.top;
  const { left, right } = isOneLine ? { left: start.left, right: end.right } : field;
  const origin = parent.getBoundingClientRect();
  return {
    x: Math.min(left, right) - origin.left,
    y: start.top - origin.top,
    width: Math.abs(right - left),
    height: end.bottom - start.top,
  };
}
