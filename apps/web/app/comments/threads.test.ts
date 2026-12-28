import { describe, expect, it } from 'vitest';
import { at, comment, jonas, mira, thread } from './test-support';
import { writtenIn } from './threads';
import { bodyText, filterThreads, isUnread, withChosen } from './thread-list';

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

describe('what the person has just chosen', () => {
  const nothing = { isResolved: () => undefined, isRemoved: () => false };
  const known = new Map(threads.map((each) => [each.id, each]));

  it('with nothing chosen should keep every thread as it is', () => {
    const shown = withChosen(known, nothing);

    expect([...shown.values()].every((each) => known.get(each.id) === each)).toBe(true);
  });

  it('ZUS-07 AK3: with a thread resolved should show only that one as resolved', () => {
    const isResolved = (id: string) => (id === 'open' ? true : undefined);

    const shown = withChosen(known, { ...nothing, isResolved });

    expect([...shown.values()].map((each) => each.isResolved)).toEqual([true, false, true]);
  });

  it('ZUS-07 AK3: with one of two comments deleted should leave the other, and without any no thread', () => {
    const two = thread({ id: 'two', comments: [comment(), comment({ id: 'answer' })] });
    const one = thread({ id: 'one', comments: [comment({ id: 'only' })] });
    const isRemoved = (id: string) => id === 'answer' || id === 'only';

    const shown = withChosen(new Map([two, one].map((each) => [each.id, each])), {
      ...nothing,
      isRemoved,
    });

    expect([...shown.keys()]).toEqual(['two']);
    expect(shown.get('two')?.comments.map(({ body }) => body === null)).toEqual([false, true]);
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
