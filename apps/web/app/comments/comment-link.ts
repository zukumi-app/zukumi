import type { Id } from '@zukumi/model';

export const mark = '#comment=';

/** What an address leads to. */
export function linkedComment(hash: string): Id | null {
  return hash.startsWith(mark) ? hash.slice(mark.length) : null;
}
