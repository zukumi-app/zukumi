import type { TextFrame, WritingSession } from '@zukumi/engine';
import type { Node } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import type { DecorationSet } from 'prosemirror-view';
import { contentOf } from './editor-schema';
import { lineDecorations, signDecorations } from './line-decorations';

interface Shown {
  readonly frame: TextFrame;
  readonly decorations: DecorationSet;
}

/** `composed`: an input method has finished. `moved`: the same text has got another frame. */
const causes = ['composed', 'moved'] as const;
type Cause = (typeof causes)[number];

export const linesKey = new PluginKey<Shown>('lines');

/** Whether an input method has just finished. */
export function isComposed(transaction: Transaction): boolean {
  return transaction.getMeta(linesKey) === ('composed' satisfies Cause);
}

/** The part of an editor that its lines need. */
interface LinedEditor {
  readonly composing: boolean;
  readonly state: EditorState;
  dispatch: (transaction: Transaction) => void;
}

/** The plugin, and what it does once an editor is there. */
export function linesFor(
  writing: WritingSession,
  isInFlow: boolean,
): {
  readonly plugin: Plugin<Shown>;
  readonly follow: (editor: LinedEditor) => { readonly destroy: () => void };
} {
  let view: LinedEditor | null = null;
  const decorate = isInFlow ? signDecorations : lineDecorations;
  const shownIn = (doc: Node, frame: TextFrame): Shown => ({
    frame,
    decorations: decorate(doc, frame.lines, frame.fontSize),
  });
  const measured = (doc: Node): Shown => shownIn(doc, writing.setContent(contentOf(doc)));

  const follow = (editor: LinedEditor): { readonly destroy: () => void } => {
    view = editor;
    const stop = writing.onFrame((frame) => {
      const shown = linesKey.getState(editor.state);
      if (editor.composing || shown === undefined || hasSameLines(shown.frame, frame)) return;
      editor.dispatch(editor.state.tr.setMeta(linesKey, 'moved' satisfies Cause));
    });
    return { destroy: stop };
  };

  const plugin = new Plugin<Shown>({
    key: linesKey,
    state: {
      init: (_config, { doc }) => measured(doc),
      apply(transaction, shown, _before, { doc }) {
        const meta: unknown = transaction.getMeta(linesKey);
        const cause = causes.find((known) => known === meta);
        if (cause === 'moved') return shownIn(doc, writing.frame);
        if (cause === undefined && !transaction.docChanged) return shown;
        // Moving text under an input method would end its composition.
        if (view?.composing === true && cause === undefined) {
          return { ...shown, decorations: shown.decorations.map(transaction.mapping, doc) };
        }
        return measured(doc);
      },
    },
    props: { decorations: (state) => linesKey.getState(state)?.decorations },
    view: follow,
  });
  return { plugin, follow };
}

/** Keeps the lines of the field where the canvas breaks them, also when only its box changes. */
export function linePlugin(writing: WritingSession, isInFlow: boolean): Plugin<Shown> {
  return linesFor(writing, isInFlow).plugin;
}

/** The camera moves the field all the time, which leaves its lines as they are. */
function hasSameLines(a: TextFrame, b: TextFrame): boolean {
  return (
    a.fontSize === b.fontSize &&
    a.lines.length === b.lines.length &&
    a.lines.every((line, index) => {
      const other = b.lines[index];
      return (
        line.paragraph === other?.paragraph &&
        line.start === other.start &&
        line.next === other.next &&
        line.height === other.height &&
        line.inset === other.inset
      );
    })
  );
}
