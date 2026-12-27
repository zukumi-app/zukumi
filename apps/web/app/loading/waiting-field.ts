import { nextTick } from 'vue';

const editable = 'input, textarea, [contenteditable="true"]';
const keys = new Map([
  ['\t', 'Tab'],
  ['\n', 'Enter'],
]);
const bubbling = { bubbles: true, cancelable: true };
const caretKeys = /^(Arrow|Home$|End$|Backspace$|Delete$)/u;
/** Long enough for a panel to put the focus into its field, too short to be noticed otherwise. */
const patienceMs = 1_000;

export interface WaitingField {
  /** The panel is there, or nobody wants it any more. */
  arrived: () => void;
}

/**
 * Takes the focus and everything a person types until the field for it has loaded, then hands it
 * over. An own field instead of listening to keys, because accents, input methods and the keyboard
 * of a tablet only work in one.
 */
export function waitForField(
  label: string,
  onEscape: 'forgets' | 'keeps' = 'forgets',
  /** Whether the field that has just opened is the one the person was typing for. */
  isMeant: () => boolean = () => true,
  typed = '',
): WaitingField {
  const before = document.activeElement;
  const field = document.createElement('textarea');
  const listening = new AbortController();
  /** Keys that move the caret, each after what has been typed before it. */
  const moves: { readonly text: string; readonly key: KeyboardEvent }[] = [];
  /** Where the text after the last of them begins. `null` until there is some. */
  let start: number | null = 0;
  /** What the panel has to hear once it is there. */
  let pressed: KeyboardEventInit | null = null;
  let hasArrived = false;
  let isGivingBack = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  field.className = 'sr-only';
  field.value = typed;
  field.setAttribute('aria-label', label);

  function sinceLastMove(): string {
    return start === null ? '' : field.value.slice(start, field.selectionStart);
  }

  function leave(): void {
    listening.abort();
    clearTimeout(timer);
    field.remove();
  }

  function handOver(target: Element): void {
    const { value } = field;
    const last = sinceLastMove();
    leave();
    const isPlain = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    // In a field for one line Enter does something, and what comes after it may belong elsewhere.
    const end = target instanceof HTMLInputElement ? value.indexOf('\n') : -1;
    const first = end === -1 ? value : value.slice(0, end);
    const rest = end === -1 ? '' : value.slice(end + 1);
    if (end !== -1) pressed ??= { ...bubbling, key: 'Enter' };
    // After the panel has selected or placed whatever it wants to in its field.
    queueMicrotask(() => {
      if (isMeant()) void (isPlain ? fill(target, first, rest) : write(last));
    });
  }

  async function fill(
    target: HTMLInputElement | HTMLTextAreaElement,
    first: string,
    rest: string,
  ): Promise<void> {
    const text = first.replaceAll('\t', '').replace(/\n+$/u, '');
    insert(text);
    if (moves.length > 0 && rest === '') placeCaret(target, text.length);
    // The panel only learns about the text with its next update.
    await nextTick();
    // In a field for one line these choose from a list.
    if (target instanceof HTMLInputElement) {
      for (const { key } of moves) if (/Up|Down/u.test(key.key)) press(target, key);
    }
    if (pressed !== null) press(target, pressed);
    if (rest !== '') waitForField(label, onEscape, isMeant, rest).arrived();
  }

  /** Scripts cannot move the caret with keys here, but the waiting field has already done it. */
  function placeCaret(target: HTMLInputElement | HTMLTextAreaElement, length: number): void {
    const before = (target.selectionStart ?? length) - length;
    const [from, to] = [field.selectionStart, field.selectionEnd].map(
      (end) => before + Math.min(length, field.value.slice(0, end).replaceAll('\t', '').length),
    );
    target.setSelectionRange(from ?? null, to ?? null, field.selectionDirection);
  }

  /** In a text on the board the keys may lead to another one, where the rest belongs. */
  async function write(last: string): Promise<void> {
    for (const { text, key: move } of [...moves, { text: last, key: pressed }]) {
      for (const step of text.split(/([\t\n])/u)) {
        const key = keys.get(step);
        if (key === undefined) insert(step);
        else press(document.activeElement, { ...bubbling, key });
        // The field reads what has been inserted before the next key.
        await nextTick();
      }
      if (move !== null) press(document.activeElement, move);
    }
  }

  /** Whatever opens now remembers where the focus was, to lead back there one day. */
  function giveFocusBack(): void {
    if (document.activeElement !== field || !(before instanceof HTMLElement)) return;
    isGivingBack = true;
    before.focus({ preventScroll: true });
    isGivingBack = false;
    queueMicrotask(() => {
      const isStillThere = field.isConnected && document.activeElement === before;
      if (isStillThere) field.focus({ preventScroll: true });
    });
  }

  field.addEventListener('keydown', (event) => {
    event.stopPropagation();
    // The input method needs the key itself, for example to close its suggestions.
    if (event.isComposing) return;
    const { key, ctrlKey, metaKey } = event;
    const text = sinceLastMove();
    const isMove = caretKeys.test(key) && (text === '' || !/^[BD]/u.test(key));
    if (isMove) moves.push({ text, key: event });
    start = isMove ? null : (start ?? field.selectionStart);
    if (key === 'Tab' || key === 'Escape') event.preventDefault();
    if (key === 'Tab') insert('\t');
    // Sends what has been typed, once there is somebody to do it.
    if (key === 'Enter' && (ctrlKey || metaKey)) {
      event.preventDefault();
      pressed = event;
    }
    if (key !== 'Escape') return;
    // The keys belong to the page again at once, and the field closes as soon as it is there.
    pressed = event;
    if (onEscape === 'forgets') {
      field.value = '';
      moves.length = 0;
    }
    field.remove();
    if (before instanceof HTMLElement) before.focus();
  });
  document.addEventListener(
    'focusin',
    ({ target }) => {
      if (target === field || isGivingBack || !(target instanceof Element)) return;
      if (pressed?.key === 'Escape' && !hasArrived) return;
      // A dialog may focus its close button before its field.
      if (hasArrived && !target.matches(editable) && target.closest('[role=dialog]') !== null)
        return;
      // Before that, the person has gone to another field on their own.
      if (hasArrived && target.matches(editable)) handOver(target);
      else leave();
    },
    { signal: listening.signal },
  );
  document.body.append(field);
  field.focus({ preventScroll: true });

  return {
    arrived: () => {
      hasArrived = true;
      giveFocusBack();
      timer = setTimeout(() => {
        const { value } = field;
        const hadFocus = document.activeElement === field;
        leave();
        if (!hadFocus || !(before instanceof HTMLElement)) return;
        before.focus();
        // Nothing else has opened, so it belongs where the person has been all the time.
        if (value !== '' && before.matches(editable)) {
          document.execCommand('insertText', false, value);
        }
      }, patienceMs);
    },
  };
}

function insert(text: string): void {
  if (text !== '') document.execCommand('insertText', false, text);
}

/** Reads the modifiers, too, when it gets the key that was pressed. */
function press(target: Element | null, key: KeyboardEventInit): void {
  target?.dispatchEvent(new KeyboardEvent('keydown', key));
}
