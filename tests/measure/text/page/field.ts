import { Schema, type Node } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import type { TextLine } from '../../../../packages/engine/src/text/index.ts';
import type { StyledRun } from '../../../../packages/engine/src/text/styled.ts';

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*', toDOM: () => ['p', 0], parseDOM: [{ tag: 'p' }] },
    text: {},
  },
});

const COMPOSED = 'composed';

/** Where lines break, however that was found out. */
interface Lines {
  readonly lines: readonly TextLine[];
}

interface Shown<L extends Lines> {
  readonly layout: L;
  readonly decorations: DecorationSet;
}

export interface WritingField<L extends Lines> {
  readonly view: EditorView;
  layout: () => L;
  paragraphs: () => string[];
  placeCursor: (paragraph: number, offset: number) => void;
  cursor: () => { paragraph: number; offset: number; left: number; top: number };
}

function docOf(paragraphs: readonly string[]): Node {
  return schema.node(
    'doc',
    null,
    paragraphs.map((text) =>
      schema.node('paragraph', null, text === '' ? [] : [schema.text(text)]),
    ),
  );
}

/** What a test does with the field and reads of it. */
function controlsOf<L extends Lines>(view: EditorView, layoutOf: () => L): WritingField<L> {
  return {
    view,
    layout: layoutOf,
    paragraphs: () => paragraphsOf(view.state.doc),
    placeCursor(paragraph, offset) {
      const position = (startsOf(view.state.doc)[paragraph] ?? 0) + offset;
      const selection = TextSelection.create(view.state.doc, position);
      view.dispatch(view.state.tr.setSelection(selection));
      view.focus();
    },
    cursor() {
      const { $head, head } = view.state.selection;
      const { left, top } = view.coordsAtPos(head);
      return { paragraph: $head.index(0), offset: $head.parentOffset, left, top };
    },
  };
}

function shownFor<L extends Lines>(doc: Node, layout: L): Shown<L> {
  return { layout, decorations: DecorationSet.create(doc, decorationsFor(doc, layout)) };
}

function splitOnEnter(view: EditorView, event: KeyboardEvent): boolean {
  if (event.key !== 'Enter' || event.isComposing) return false;
  view.dispatch(view.state.tr.split(view.state.selection.head));
  return true;
}

/** An editable field that breaks lines exactly where the given layout does. */
export function createField<L extends Lines>(
  parent: HTMLElement,
  paragraphs: readonly string[],
  layoutOf: (paragraphs: readonly string[]) => L,
  onUpdate: () => void,
): WritingField<L> {
  const show = (doc: Node): Shown<L> => shownFor(doc, layoutOf(paragraphsOf(doc)));
  const lines: Plugin<Shown<L>> = new Plugin<Shown<L>>({
    state: {
      init: (_config, state) => show(state.doc),
      apply(transaction, shown, _before, after) {
        const composed = transaction.getMeta(lines) === COMPOSED;
        if (!transaction.docChanged && !composed) return shown;
        // Moving text under an input method would end its composition.
        if (view.composing && !composed) {
          const decorations = shown.decorations.map(transaction.mapping, transaction.doc);
          return { layout: shown.layout, decorations };
        }
        return show(after.doc);
      },
    },
    props: {
      decorations: (state) => lines.getState(state)?.decorations,
      handleKeyDown: splitOnEnter,
      handleDOMEvents: {
        compositionend(current) {
          // The editor reads the composed text first.
          setTimeout(() => {
            current.dispatch(current.state.tr.setMeta(lines, COMPOSED));
          });
          return false;
        },
      },
    },
  });

  const doc = docOf(paragraphs);
  const state = EditorState.create({ doc, plugins: [lines] });
  const view: EditorView = new EditorView(parent, {
    state: state.apply(state.tr.setSelection(TextSelection.atEnd(doc))),
    attributes: { class: 'field' },
    dispatchTransaction(transaction) {
      view.updateState(view.state.apply(transaction));
      onUpdate();
    },
  });
  return controlsOf(view, () => {
    const shown = lines.getState(view.state);
    if (shown === undefined) throw new Error('The field has no layout.');
    return shown.layout;
  });
}

function paragraphsOf(doc: Node): string[] {
  return doc.children.map((paragraph) => paragraph.textContent);
}

/** Document position of the first character of every paragraph. */
function startsOf(doc: Node): number[] {
  const starts: number[] = [];
  doc.forEach((_paragraph, offset) => {
    starts.push(offset + 1);
  });
  return starts;
}

function decorationsFor(doc: Node, layout: Lines): Decoration[] {
  const starts = startsOf(doc);
  return layout.lines.flatMap((line, index) => {
    const start = starts[line.paragraph] ?? 0;
    const isLast = layout.lines[index + 1]?.paragraph !== line.paragraph;
    const paragraph = Decoration.node(
      start - 1,
      start + (doc.child(line.paragraph).content.size + 1),
      {
        dir: line.direction,
        // An empty paragraph has nothing that could carry the distance.
        style: line.next === 0 ? `padding-inline-start:${String(line.inset)}px` : '',
      },
    );
    return [...(line.start === 0 ? [paragraph] : []), ...runsOf(line, isLast, start)];
  });
}

/**
 * Pixels between two texts, taken back by the margin. Without any distance some browsers kern the
 * letters of two elements with each other. Elsewhere it would only make them round differently.
 */
const APART = 0.02;

/** One element per part: the first carries the distance to the side, the last ends the line. */
function runsOf(line: TextLine, isLast: boolean, offset: number): Decoration[] {
  return line.parts.map(({ start, end, look, inset, isPicture }, index) => {
    const before = inset + (index === 0 ? line.inset : 0);
    const endsLine = index === line.parts.length - 1 && !isLast;
    const next = line.parts[index + 1];
    const apart = next === undefined || next.isPicture || isPicture ? 0 : APART;
    return Decoration.inline(
      offset + start,
      offset + end,
      {
        nodeName: 'span',
        class: endsLine ? `line-end${line.hyphen ? ' hyphen' : ''}` : 'run',
        style: `margin-inline:${String(before)}px ${String(inset - apart)}px;padding-inline-end:${String(apart)}px;${styleOf(look, isPicture)}`,
      },
      { inclusiveStart: index === 0, inclusiveEnd: true },
    );
  });
}

/** Colours of the page stand for those of the palette. */
const inks: Readonly<Partial<Record<string, string>>> = { brick: '#732617', blue: '#1f3a78' };

export function inkOf(color: string): string {
  const ink = inks[color];
  if (ink === undefined) throw new Error(`The page has no ${color}`);
  return ink;
}

/** The canvas draws lines at letters itself, even while somebody writes. */
function styleOf({ face, color }: StyledRun, isPicture: boolean): string {
  return [
    ...(face.startsWith('bold') && !isPicture ? ['font-weight:700'] : []),
    ...(face.endsWith('italic') && !isPicture ? ['font-style:italic'] : []),
    ...(color === null ? [] : [`color:${inkOf(color)}`]),
  ].join(';');
}
