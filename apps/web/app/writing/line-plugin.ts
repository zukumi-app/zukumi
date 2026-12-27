import type { TextFrame, WritingSession } from '@zukumi/engine';
import type { Node } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import type { DecorationSet, EditorView } from 'prosemirror-view';
import { contentOf } from './editor-schema';
import { lineDecorations, signDecorations } from './line-decorations';

interface Shown {
  readonly frame: TextFrame;
  readonly decorations: DecorationSet;
}

/** `composed`: an input method has finished. `moved`: the same text has got another frame. */
type Cause = 'composed' | 'moved';

export const linesKey = new PluginKey<Shown>('lines');

/** Keeps the lines of the field where the canvas breaks them, also when only its box changes. */
export function linePlugin(writing: WritingSession, isInFlow: boolean): Plugin<Shown> {
  let view: EditorView | null = null;
  const decorate = isInFlow ? signDecorations : lineDecorations;
  const shownIn = (doc: Node, frame: TextFrame): Shown => ({
    frame,
    decorations: decorate(doc, frame.lines),
  });
  const measured = (doc: Node): Shown => shownIn(doc, writing.setContent(contentOf(doc)));

  return new Plugin<Shown>({
    key: linesKey,
    state: {
      init: (_config, { doc }) => measured(doc),
      apply(transaction, shown, _before, { doc }) {
        const cause = transaction.getMeta(linesKey) as Cause | undefined;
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
    view(editor) {
      view = editor;
      const stop = writing.onFrame((frame) => {
        const shown = linesKey.getState(editor.state);
        if (editor.composing || shown === undefined || hasSameLines(shown.frame, frame)) return;
        editor.dispatch(editor.state.tr.setMeta(linesKey, 'moved' satisfies Cause));
      });
      return { destroy: stop };
    },
  });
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
        line.inset === other.inset
      );
    })
  );
}
