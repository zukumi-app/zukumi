/** Something that has moved the caret, with what has been typed before it. */
export interface CaretMove {
  readonly text: string;
  readonly key: KeyboardEvent;
}

/** Everything somebody has typed for a field that is not there yet. */
export interface TypedAhead {
  readonly field: HTMLTextAreaElement;
  readonly moves: CaretMove[];
  /** Where the text after the last move begins. `null` until there is some. */
  start: number | null;
  /** What the panel has to hear once it is there. */
  pressed: KeyboardEventInit | null;
}

const caretKeys = /^(Arrow|Home$|End$|Backspace$|Delete$)/u;

export function sinceLastMove({ field, start }: TypedAhead): string {
  return start === null ? '' : field.value.slice(start, field.selectionStart);
}

/** Has to hear every key before it does something, because only then the text before it is known. */
export function noteMove(typed: TypedAhead, event: KeyboardEvent): void {
  const text = sinceLastMove(typed);
  // What takes back a character just typed is no move, the text already is without it.
  const isMove = caretKeys.test(event.key) && (text === '' || !/^[BD]/u.test(event.key));
  if (isMove) typed.moves.push({ text, key: event });
  typed.start = isMove ? null : (typed.start ?? typed.field.selectionStart);
}
