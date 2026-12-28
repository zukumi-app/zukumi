import type { Comment, CommentBody, PersonRef, Thread } from '@zukumi/model/service';

export const mira: PersonRef = { id: 'mira', name: 'Mira Beispiel', color: 'berry', label: null };
export const jonas: PersonRef = { id: 'jonas', name: 'Jonas Muster', color: 'ocean', label: null };

export const words = (text: string): CommentBody => [{ type: 'text', text }];

/** The time of day on one and the same day. */
export const at = (time: string): string => `2026-12-23T${time}:00.000Z`;

export function comment(changes: Partial<Comment> = {}): Comment {
  return {
    id: 'comment',
    author: jonas.id,
    at: at('12:00'),
    isEdited: false,
    body: words('Is this still right?'),
    ...changes,
  };
}

export function thread(changes: Partial<Thread> = {}): Thread {
  return {
    id: 'thread',
    version: 1,
    anchor: { type: 'object', object: 'note' },
    isResolved: false,
    comments: [comment()],
    ...changes,
  };
}
