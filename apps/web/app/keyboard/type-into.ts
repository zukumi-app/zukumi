/** Fields for plain text. The caret of some kinds of them is unknown, for example for addresses. */
type PlainField = HTMLInputElement | HTMLTextAreaElement;

/**
 * Writes where the caret is, as the browser does it for a key of the person. It ignores keys that
 * come from a script. A rich text takes what it is asked to write by itself.
 */
export function typeInto(target: Element | null, text: string): void {
  if (text === '' || target === null || !ask(target, 'insertText', text)) return;
  if (!isPlainField(target)) return;
  const { selectionStart, selectionEnd, value, maxLength } = target;
  const start = selectionStart ?? value.length;
  const end = selectionEnd ?? start;
  const room = maxLength === -1 ? text.length : maxLength - value.length + end - start;
  put(target, text.slice(0, Math.max(0, room)), [start, end]);
}

/** Takes back what is marked, or the character before the caret. */
export function eraseIn(target: Element): void {
  if (!ask(target, 'deleteContentBackward', null) || !isPlainField(target)) return;
  const { selectionStart, selectionEnd, value } = target;
  const end = selectionEnd ?? value.length;
  const start = selectionStart ?? end;
  const last = Array.from(value.slice(0, end)).at(-1) ?? '';
  put(target, '', [start === end ? end - last.length : start, end]);
}

/** Whether the target leaves it to the page. */
function ask(target: Element, inputType: string, data: string | null): boolean {
  const wanted = { inputType, data, bubbles: true, cancelable: true };
  return target.dispatchEvent(new InputEvent('beforeinput', wanted));
}

function isPlainField(target: Element): target is PlainField {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

function put(field: PlainField, text: string, [start, end]: readonly [number, number]): void {
  if (field.readOnly || field.disabled || (text === '' && start === end)) return;
  if (field.selectionStart === null) field.value = `${field.value.slice(0, start)}${text}`;
  else field.setRangeText(text, start, end, 'end');
  field.dispatchEvent(new InputEvent('input', { data: text, bubbles: true }));
}
