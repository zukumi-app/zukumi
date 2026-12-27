import { describe, expect, it } from 'vitest';
import { at, comment, jonas, mira, thread } from './test-support';
import { bodyText, filterThreads, isUnread, writtenIn } from './threads';

const mentioning = [{ type: 'mention', person: mira.id } as const];
const threads = [
  thread({ id: 'open', comments: [comment({ at: at('09:00') })] }),
  thread({ id: 'mine', comments: [comment({ at: at('10:00'), body: mentioning })] }),
  thread({ id: 'resolved', isResolved: true, comments: [comment({ at: at('11:00') })] }),
];
const readUntil = { open: at('09:00'), mine: at('10:00') };

const idsFor = (filter: Parameters<typeof filterThreads>[1]) =>
  filterThreads(threads, filter, mira.id, readUntil).map(({ id }) => id);

describe('the list', () => {
  it('ZUS-07 AK4: with "open" should leave out what is resolved, the latest first', () => {
    expect(idsFor('open')).toEqual(['mine', 'open']);
  });

  it('ZUS-07 AK4: with "resolved" should show only that', () => {
    expect(idsFor('resolved')).toEqual(['resolved']);
  });

  it('ZUS-07 AK4: with "mine" should show where the person is mentioned', () => {
    expect(idsFor('mine')).toEqual(['mine']);
  });

  it('ZUS-07 AK6: with "unread" should show what the person has not read', () => {
    expect(idsFor('unread')).toEqual(['resolved']);
  });

  it('with a deleted comment that mentioned the person should not count it', () => {
    const deleted = thread({ comments: [comment(), comment({ id: 'gone', body: null })] });

    expect(filterThreads([deleted], 'mine', mira.id, {})).toEqual([]);
  });
});

describe('unread', () => {
  it('ZUS-07 AK6: with only own comments should be read', () => {
    expect(isUnread(thread(), jonas.id, {})).toBe(false);
  });

  it('ZUS-07 AK6: with an answer after the last visit should be unread', () => {
    const answered = thread({ comments: [comment(), comment({ id: 'answer', at: at('13:00') })] });

    expect(isUnread(answered, mira.id, { thread: at('12:00') })).toBe(true);
  });

  it('with the only new comment deleted should be read', () => {
    const deleted = thread({
      comments: [comment(), comment({ id: 'gone', at: at('13:00'), body: null })],
    });

    expect(isUnread(deleted, mira.id, { thread: at('12:00') })).toBe(false);
  });
});

it('with a deleted comment should leave it out', () => {
  const comments = [comment({ id: 'gone', body: null }), comment({ id: 'left' })];

  expect(writtenIn(thread({ comments })).map(({ id }) => id)).toEqual(['left']);
});

it('with a mention should show the name of today', () => {
  const body = [{ type: 'text', text: 'Ask ' } as const, ...mentioning];

  expect(bodyText(body, () => 'Mira')).toBe('Ask @Mira');
});
