import type { Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { markedIn } from './field-places';
import { commanded, lookOf, type TextCommand } from './text-commands';
import type { TextFieldOptions } from './text-field-contract';
import { toolOf, type TextTool } from './text-tools';

/** What keys, the pointer and the bar have in common in one field. */
export class FieldActions {
  readonly options: TextFieldOptions;
  #isWaiting: boolean;
  /** Missing while the view is still being built, although plugins already work then. */
  #view: EditorView | null = null;

  constructor(options: TextFieldOptions) {
    this.options = options;
    this.#isWaiting = options.isWaiting;
  }

  get isWaiting(): boolean {
    return this.#isWaiting;
  }

  attach(view: EditorView): void {
    this.#view = view;
  }

  /** The first character has arrived. */
  start(): void {
    if (!this.#isWaiting) return;
    this.#isWaiting = false;
    this.#view?.setProps({ attributes: this.attributes() });
    this.options.onStart();
    if (this.#view !== null) this.tell(this.#view);
  }

  tell(view: EditorView): void {
    const { onFormat, parent, tools, writing } = this.options;
    onFormat({
      look: lookOf(view.state),
      tools: tools(),
      textSize: writing.frame.fontSize,
      marked: markedIn(view, parent),
    });
  }

  offers(tool: TextTool | null): boolean {
    return tool === null || this.options.tools().includes(tool);
  }

  /** By key. The look of a whole text can belong to more than the text. */
  look(view: EditorView, wanted: TextCommand): void {
    if (!this.options.onLook(wanted)) this.command(view, wanted);
  }

  /** A step of its own for undo. */
  command(view: EditorView, wanted: TextCommand): void {
    if (!this.offers(toolOf(wanted))) return;
    const { document, onChecked } = this.options;
    document.inputs.stopCapturing();
    const hasChanged = dispatched(view, commanded(view.state, wanted));
    document.inputs.stopCapturing();
    if (!hasChanged || wanted.type !== 'tick') return;
    onChecked(view.state.selection.$from.parent.attrs['checked'] === true);
  }

  attributes(): Record<string, string> {
    const { isInFlow, isOneLine, label, writing } = this.options;
    const overCanvas = this.#isWaiting ? 'writing-field waiting' : 'writing-field';
    return {
      class: isInFlow ? 'page-field' : overCanvas,
      role: 'textbox',
      'aria-multiline': String(!isOneLine),
      'aria-label': label,
      spellcheck: 'true',
      lang: writing.frame.language,
      ...(this.#isWaiting && { 'data-waiting': '' }),
    };
  }
}

/** Says whether there was something to do. */
export function dispatched(view: EditorView, transaction: Transaction | null): boolean {
  if (transaction !== null) view.dispatch(transaction);
  return transaction !== null;
}
