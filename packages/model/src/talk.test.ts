import { expect, it } from 'vitest';
import { limits } from './limits.ts';
import { notificationKinds } from './notification-kinds.ts';
import { completePreferences } from './preferences.ts';
import { commentBodySchema, commentLength, type CommentBody } from './talk.ts';
import {
  mentionedIn,
  notificationPageSchema,
  notificationsReadSchema,
  threadCreateSchema,
} from './comment-writing.ts';
import { alice, bob } from './test-support/factories.ts';

const text = (content: string) => ({ type: 'text', text: content }) as const;
const mention = (person: string) => ({ type: 'mention', person }) as const;

it.each<[string, CommentBody]>([
  ['several lines', [text('First\nSecond')]],
  ['only a mention', [mention(alice)]],
  ['the longest text', [text('x'.repeat(limits.commentCharacters))]],
])('ZUS-07 AK3: with %s should accept the comment', (_case, body) => {
  expect(commentBodySchema.safeParse(body).success).toBe(true);
});

it.each([
  ['nothing', []],
  ['only spaces and empty lines', [text(' \n ')]],
  ['one character too many', [text('x'.repeat(limits.commentCharacters)), mention(alice)]],
  ['control characters', [text('a\u0000b')]],
  ['half a surrogate pair', [text('a\ud800')]],
  ['a name in a mention', [{ ...mention(alice), name: 'Mira' }]],
  ['a mention of nobody', [mention('mira')]],
  ['too many parts', Array.from({ length: limits.commentParts + 1 }, () => text('x'))],
])('ZUS-07 AK3: with %s should refuse the comment', (_case, body) => {
  expect(commentBodySchema.safeParse(body).success).toBe(false);
});

it('ZUS-08 AK1: with somebody mentioned twice should name the person once', () => {
  expect(mentionedIn([mention(alice), text(' and '), mention(bob), mention(alice)])).toEqual([
    alice,
    bob,
  ]);
});

it('ZUS-08 AK1: with a mention should count it like one character', () => {
  expect(commentLength([mention(alice), text(' yes')])).toBe(5);
});

it('ZUS-07 AK1: with neither an object nor a place should refuse the thread', () => {
  const thread = { id: alice, comment: bob, body: [text('Here')], anchor: { type: 'point' } };

  expect(threadCreateSchema.safeParse(thread).success).toBe(false);
});

it.each([{}, { ids: [] }, { ids: [alice], until: '2026-12-23T12:00:00Z' }])(
  'ZUS-08 AK2: with %j should refuse to mark notifications as read',
  (which) => {
    expect(notificationsReadSchema.safeParse(which).success).toBe(false);
  },
);

it('ZUS-08 AK3: with nothing chosen should switch every kind on', () => {
  const { notifications } = completePreferences();

  expect(notifications).toEqual(Object.fromEntries(notificationKinds.map((kind) => [kind, true])));
});

it('ZUS-08 AK3: with one kind switched off should keep the others on', () => {
  const { notifications } = completePreferences({ notifications: { reply: false } });

  expect(notifications).toMatchObject({ reply: false, mention: true });
});

const entry = {
  id: alice,
  kind: 'reply',
  at: '2026-12-24T03:00:00.000Z',
  isRead: false,
  board: { id: bob, name: 'Tool wall' },
  target: {},
  by: null,
};

it('ZUS-06 AK1: with a notification of a kind from a newer version should leave out only this one', () => {
  const page = { unread: 2, items: [{ ...entry, kind: 'later_kind' }, entry], next: null };

  expect(notificationPageSchema.parse(page).items).toEqual([entry]);
});

it('with a known notification that is broken should still refuse the answer', () => {
  const page = { unread: 1, items: [{ ...entry, at: 'yesterday' }], next: null };

  expect(notificationPageSchema.safeParse(page).success).toBe(false);
});
