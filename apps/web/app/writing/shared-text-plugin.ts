import { plainText, type RichText } from '@zukumi/model';
import { marksOf, readRichText } from '@zukumi/model/text';
import { Slice, type Node } from 'prosemirror-model';
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import * as Y from 'yjs';
import { contentOf, docFrom, editorMark, editorSchema, plainContent } from './editor-schema';
import {
  anchorAt,
  changeBetween,
  indexOf,
  joinLines,
  typing,
  writeContent,
  type Replaced,
} from './shared-text';
import { looksBetween, runsOf, type LookChange } from './text-looks';

const fromShared = new PluginKey<Replaced | null>('shared text');

/** Whether a transaction shows what the shared text has already become. */
export function isFromShared(transaction: Transaction): boolean {
  return transaction.getMeta(fromShared) === true;
}

interface ShownCaret {
  readonly anchor: number;
  readonly head: number;
}

/** The part of an editor that is needed to know where its caret is. */
export interface CaretEditor {
  readonly composing: boolean;
  readonly state: EditorState;
  readonly hasFocus: boolean;
  /** Where the page shows the caret, `null` if that is outside of the editor. */
  readonly shown: () => ShownCaret | null;
  readonly dispatch: (transaction: Transaction) => void;
}

/** An editor of the page, always as it is right now. */
export function caretEditorOf(view: EditorView): CaretEditor {
  const { ownerDocument: page } = view.dom;
  return {
    get composing() {
      return view.composing;
    },
    get state() {
      return view.state;
    },
    get hasFocus() {
      return page.activeElement === view.dom;
    },
    shown: () => {
      const { anchorNode, anchorOffset, focusNode, focusOffset } = page.getSelection() ?? {};
      if (!isIn(view, anchorNode) || !isIn(view, focusNode)) return null;
      return {
        anchor: view.posAtDOM(anchorNode, anchorOffset ?? 0),
        head: view.posAtDOM(focusNode, focusOffset ?? 0),
      };
    },
    dispatch: (transaction) => {
      view.dispatch(transaction);
    },
  };
}

function isIn(
  { dom }: EditorView,
  node: globalThis.Node | null | undefined,
): node is globalThis.Node {
  return node !== null && node !== undefined && dom.contains(node);
}

interface Following {
  readonly update: (before: EditorState) => void;
  readonly destroy: () => void;
}

/** Keeps the editor and the shared text equal. Only what differs is touched on either side. */
export function sharedTextPlugin(
  fragment: Y.XmlFragment,
  isOneLine = false,
): Plugin<Replaced | null> {
  return new Plugin<Replaced | null>({
    key: fromShared,
    state: { init: () => null, apply: replacedBy },
    view(view) {
      const { update, destroy } = followShared(fragment, caretEditorOf(view), isOneLine);
      return {
        update: (_view, before) => {
          update(before);
        },
        destroy,
      };
    },
  });
}

/** What the plugin does once an editor is there. */
export function followShared(
  fragment: Y.XmlFragment,
  view: CaretEditor,
  isOneLine = false,
): Following {
  let isShowing = false;
  let anchors: (Y.RelativePosition | null)[] = [];

  const remember = (): void => {
    const [anchor, head] = selectionIn(view);
    // What others write right beside the marked text does not become a part of it.
    const first = anchor === head ? null : Math.min(anchor, head);
    anchors = [anchor, head].map((position) =>
      anchorAt(fragment, indexAt(view.state.doc, position), position === first ? 'right' : 'left'),
    );
  };
  const show = (events: Y.YEvent<Y.XmlElement>[], { origin }: Y.Transaction): void => {
    if (origin === typing) return;
    isShowing = true;
    const undone = origin instanceof Y.UndoManager ? endOfChange(fragment, events) : null;
    view.dispatch(shown(view, fragment, anchors, undone));
    isShowing = false;
  };

  fragment.doc?.on('beforeTransaction', remember);
  fragment.observeDeep(show);
  return {
    update: (before) => {
      if (isShowing || before.doc.eq(view.state.doc)) return;
      const { doc, selection } = view.state;
      const caret = indexAt(doc, selection.head);
      fragment.doc?.transact(() => {
        const hasJoined = isOneLine && doc.childCount === 1 && joinLines(fragment);
        const replaced = hasJoined ? null : fromShared.getState(view.state);
        writeContent(fragment, contentOf(doc), caret, replaced);
      }, typing);
    },
    destroy: () => {
      fragment.doc?.off('beforeTransaction', remember);
      fragment.unobserveDeep(show);
    },
  };
}

/** The browser reports a moved caret a little later, so the page itself knows best where it is. */
export function selectionIn(view: CaretEditor): [anchor: number, head: number] {
  const { anchor, head } = view.state.selection;
  const place = view.hasFocus && !view.composing ? view.shown() : null;
  return place === null ? [anchor, head] : [place.anchor, place.head];
}

function shown(
  { state }: Pick<CaretEditor, 'state'>,
  fragment: Y.XmlFragment,
  anchors: readonly (Y.RelativePosition | null)[],
  undone: number | null,
): Transaction {
  const content = contentIn(fragment);
  const { at, removed, inserted } = changeBetween(charactersOf(state.doc), plainText(content));
  const { tr } = state;
  if (removed > 0 || inserted !== '') {
    const { content: lines } = docFrom(plainContent(inserted));
    const slice = inserted === '' ? Slice.empty : new Slice(lines, 1, 1);
    tr.replace(positionAt(state.doc, at), positionAt(state.doc, at + removed), slice);
  }
  // Replacing takes over the look beside it, so this also gives new characters their own.
  for (const difference of looksBetween(runsOf(contentOf(tr.doc)), runsOf(content))) {
    changeLook(tr, difference);
  }
  const places = anchors.map((place) => (place === null ? null : indexOf(fragment, place)));
  selectBetween(tr, undone === null ? places : [undone, undone]);
  // A look chosen for the next character is still meant.
  if (state.storedMarks !== null && tr.selection.empty) tr.setStoredMarks(state.storedMarks);
  return tr.setMeta(fromShared, true);
}

/** Without a place of its own the selection follows the change. */
function selectBetween(tr: Transaction, [anchor, head]: readonly (number | null)[]): void {
  if (anchor === undefined || anchor === null || head === undefined || head === null) return;
  const [from, to] = [positionAt(tr.doc, anchor), positionAt(tr.doc, head)];
  tr.setSelection(TextSelection.create(tr.doc, from, to));
}

/** Where the last characters came or went, `null` if only their look has changed. */
function endOfChange(
  fragment: Y.XmlFragment,
  events: readonly Y.YEvent<Y.XmlElement>[],
): number | null {
  const ends = events.flatMap(({ target, delta }) => {
    const text: unknown = target;
    if (!(text instanceof Y.XmlText)) return [];
    const last = delta.findLastIndex(({ retain }) => retain === undefined);
    if (last === -1) return [];
    const offset = delta
      .slice(0, last + 1)
      .reduce(
        (sum, { retain = 0, insert }) =>
          sum + retain + (typeof insert === 'string' ? insert.length : 0),
        0,
      );
    const end = indexOf(fragment, Y.createRelativePositionFromTypeIndex(text, offset, -1));
    return end === null ? [] : [end];
  });
  return ends.length === 0 ? null : Math.max(...ends);
}

/** What a step has written over, `null` if it was in several places. */
function replacedBy({ before, mapping }: Transaction): Replaced | null {
  const [first, ...others] = mapping.maps.flatMap((map, number) => {
    const back = mapping.slice(0, number).invert();
    const ranges: { from: number; to: number }[] = [];
    map.forEach((from, to) => {
      ranges.push({ from: back.map(from, -1), to: back.map(to, 1) });
    });
    return ranges;
  });
  if (first === undefined) return null;
  let { from, to } = first;
  for (const other of others) {
    if (other.from > to || other.to < from) return null;
    [from, to] = [Math.min(from, other.from), Math.max(to, other.to)];
  }
  const at = indexAt(before, from);
  return { at, removed: indexAt(before, to) - at };
}

function contentIn({ doc }: Y.XmlFragment): RichText {
  if (doc === null) throw new Error('The shared text belongs to no document');
  return readRichText(doc);
}

/** Steps that move nothing, so that the selection stays where it is. */
function changeLook(tr: Transaction, { at, length, changed }: LookChange): void {
  const { list, level, checked, direction, ...look } = changed;
  const lineStart = positionAt(tr.doc, at + 1) - 1;
  // Whatever ends goes back to what a line without a list has.
  if (list !== undefined) tr.setNodeAttribute(lineStart, 'list', list);
  if (level !== undefined) tr.setNodeAttribute(lineStart, 'level', level ?? 0);
  if (checked !== undefined) tr.setNodeAttribute(lineStart, 'checked', checked ?? false);
  if (direction !== undefined) tr.setNodeAttribute(lineStart, 'direction', direction);
  const [from, to] = [positionAt(tr.doc, at), positionAt(tr.doc, at + length)];
  for (const [name, value] of Object.entries(look)) {
    if (value === null) tr.removeMark(from, to, editorSchema.marks[name]);
    else for (const mark of marksOf({ [name]: value })) tr.addMark(from, to, editorMark(mark));
  }
}

function charactersOf(doc: Node): string {
  return doc.textBetween(0, doc.content.size, '\n');
}

/** Number of characters ahead of a position. The gap between paragraphs counts as one. */
function indexAt(doc: Node, position: number): number {
  const { depth, parentOffset } = doc.resolve(position);
  const paragraph = doc.resolve(position).index(0);
  let index = depth === 0 ? 0 : parentOffset;
  for (let number = 0; number < paragraph; number += 1) index += doc.child(number).content.size + 1;
  return index;
}

function positionAt(doc: Node, index: number): number {
  let rest = index;
  let position = 1;
  for (const paragraph of doc.children) {
    if (rest <= paragraph.content.size) return position + rest;
    rest -= paragraph.content.size + 1;
    position += paragraph.nodeSize;
  }
  return doc.content.size - 1;
}
