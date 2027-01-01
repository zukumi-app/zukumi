import { limits } from '@zukumi/model';

/**
 * Keeps out of a plain field what has no room there. The browser would cut it off without a word.
 * Returns whether nothing of it arrives.
 */
export function refusesPaste(
  field: HTMLTextAreaElement,
  event: ClipboardEvent,
  full: () => void,
): boolean {
  // A field that goes along to the board is listened to from both pages for a moment.
  if (event.defaultPrevented) return true;
  const { value, selectionStart, selectionEnd } = field;
  const pasted = (event.clipboardData?.getData('text/plain') ?? '').replaceAll('\r\n', '\n');
  const length = value.length - (selectionEnd - selectionStart) + pasted.length;
  if (length <= limits.textCharactersWhileWriting) return false;
  event.preventDefault();
  full();
  return true;
}
