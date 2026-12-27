import { plainText, type RichText } from '@zukumi/model';

/**
 * What a person has typed on top of a saved text, `null` if nothing. If the saved text was changed in
 * other places as well, nothing can be told apart and everything counts.
 */
export function addedText(saved: RichText | undefined, typed: RichText): RichText | null {
  const before = saved === undefined ? '' : plainText(saved);
  const after = plainText(typed);
  const added = after.startsWith(before) ? after.slice(before.length) : after;
  const lines = added.trim().split('\n');
  if (lines.join('') === '') return null;
  return {
    type: 'doc',
    content: lines.map((text) =>
      text === ''
        ? { type: 'paragraph' }
        : { type: 'paragraph', content: [{ type: 'text', text }] },
    ),
  };
}
