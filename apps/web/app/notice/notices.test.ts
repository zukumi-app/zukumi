import { beforeEach, expect, it, vi } from 'vitest';
import {
  changeNotice,
  dismissNotice,
  dismissNotices,
  dismissPassingNotices,
  dismissTopic,
  holdNotices,
  notices,
  resumeNotices,
  showNotice,
} from './notices';

const undo = { label: 'Undo', run: () => undefined };
const texts = () => notices.value.map(({ text }) => text);

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    dismissNotices();
    vi.useRealTimers();
  };
});

it('with a plain notice should remove it after six seconds', () => {
  showNotice({ text: 'Saved' });

  vi.advanceTimersByTime(6000);

  expect(texts()).toEqual([]);
});

it('with an action should leave ten seconds to use it', () => {
  showNotice({ text: 'Deleted', action: undo });

  vi.advanceTimersByTime(9999);

  expect(texts()).toEqual(['Deleted']);
});

it('with the pointer on a notice should keep all of them', () => {
  showNotice({ text: 'First' });
  showNotice({ text: 'Second' });

  holdNotices();
  vi.advanceTimersByTime(60_000);

  expect(texts()).toEqual(['First', 'Second']);
});

it('with the pointer gone again should remove them after the full time', () => {
  showNotice({ text: 'Saved' });
  holdNotices();
  vi.advanceTimersByTime(60_000);

  resumeNotices();
  vi.advanceTimersByTime(6000);

  expect(texts()).toEqual([]);
});

it('with a second notice should give each its own time', () => {
  showNotice({ text: 'First' });
  vi.advanceTimersByTime(5000);

  showNotice({ text: 'Second' });
  vi.advanceTimersByTime(1000);

  expect(texts()).toEqual(['Second']);
});

it('with a fourth notice should let the oldest go', () => {
  for (const text of ['One', 'Two', 'Three', 'Four']) showNotice({ text });

  expect(texts()).toEqual(['Two', 'Three', 'Four']);
});

it('with the same text again should show it once', () => {
  showNotice({ text: 'Nothing to undo.' });

  showNotice({ text: 'Nothing to undo.' });

  expect(texts()).toEqual(['Nothing to undo.']);
});

it('with a second offer to undo should withdraw the first, which would take back the wrong step', () => {
  showNotice({ text: '1 object deleted.', action: undo });

  showNotice({ text: '2 objects deleted.', action: undo });

  expect(texts()).toEqual(['2 objects deleted.']);
});

it('ZUS-07 AK3: with another offer to undo should keep the only way to bring a comment back', () => {
  showNotice({ text: 'Comment deleted.', stays: true, action: undo, about: 'comment' });

  showNotice({ text: '1 object deleted.', action: undo });

  expect(texts()).toEqual(['Comment deleted.', '1 object deleted.']);
});

it('ZUS-07 AK3: with a second comment deleted should offer to bring back each of them', () => {
  const first = { label: 'Undo', run: vi.fn<() => void>() };
  showNotice({ text: 'Comment deleted.', stays: true, action: first, about: 'first' });

  showNotice({ text: 'Comment deleted.', stays: true, action: undo, about: 'second' });

  expect(notices.value.map(({ action }) => action)).toEqual([first, undo]);
});

it('ZUS-07 AK3: with the same comment deleted again should offer to bring it back once', () => {
  showNotice({ text: 'Comment deleted.', stays: true, action: undo, about: 'comment' });

  showNotice({ text: 'Comment deleted.', stays: true, action: undo, about: 'comment' });

  expect(texts()).toEqual(['Comment deleted.']);
});

it('with one notice closed should keep the others', () => {
  showNotice({ text: 'First' });
  showNotice({ text: 'Second' });

  dismissNotice(notices.value[0]?.id ?? 0);

  expect(texts()).toEqual(['Second']);
});

it('BAR-06 AK3: with the passing ones dismissed should keep what nobody finds anywhere else', () => {
  showNotice({ text: 'Session ends', stays: true });
  showNotice({ text: 'Deleted', action: undo });
  showNotice({ text: 'Saved' });

  dismissPassingNotices();

  expect(texts()).toEqual(['Session ends']);
});

it('with the held notice closed should let the next one end by itself', () => {
  showNotice({ text: 'First' });
  holdNotices();
  dismissNotice(notices.value[0]?.id ?? 0);

  showNotice({ text: 'Second' });
  vi.advanceTimersByTime(6000);

  expect(texts()).toEqual([]);
});

it('ZUG-03 AK1: with a board closed should keep only what concerns the person', () => {
  showNotice({ text: 'Your session ends', stays: true, outlivesBoard: true });
  showNotice({ text: 'Comment deleted', stays: true, action: undo });

  dismissNotices();

  expect(texts()).toEqual(['Your session ends']);
  dismissNotice(notices.value[0]?.id ?? 0);
});

it('ZUS-07 AK3: with another address to copy by hand should show only the newer one', () => {
  showNotice({ text: 'Address of the first', stays: true, topic: 'address' });

  showNotice({ text: 'Address of the second', stays: true, topic: 'address' });

  expect(texts()).toEqual(['Address of the second']);
});

it('ZUG-03 AK1: with four that stay should show three, and the oldest again once there is room', () => {
  for (const text of ['One', 'Two', 'Three', 'Four']) showNotice({ text, stays: true });
  const atOnce = texts();

  dismissNotice(notices.value[2]?.id ?? 0);

  expect(atOnce).toEqual(['Two', 'Three', 'Four']);
  expect(texts()).toEqual(['One', 'Two', 'Three']);
});

it('ZUG-03 AK1: with a passing notice above three that stay should bring back the hidden one after it', () => {
  for (const text of ['One', 'Two', 'Three']) showNotice({ text, stays: true });
  showNotice({ text: 'Saved' });
  const meanwhile = texts();

  vi.advanceTimersByTime(6000);

  expect(meanwhile).toEqual(['Two', 'Three', 'Saved']);
  expect(texts()).toEqual(['One', 'Two', 'Three']);
});

it('ZUG-03 AK1: with the words changed should keep the notice in its place', () => {
  const id = showNotice({ text: 'Ends soon', stays: true });
  showNotice({ text: 'Saved' });

  changeNotice(id, 'Ends soon, notes stay hidden');

  expect(texts()).toEqual(['Ends soon, notes stay hidden', 'Saved']);
});

it('ZUG-03 AK1: with the words changed after closing should not come back', () => {
  const id = showNotice({ text: 'Ends soon', stays: true });
  dismissNotice(id);

  changeNotice(id, 'Ends soon, notes stay hidden');

  expect(texts()).toEqual([]);
});

it('ZUG-03 AK1: with a topic settled should take away only what is about it', () => {
  showNotice({ text: 'Your session ends', stays: true, topic: 'session' });
  showNotice({ text: 'Address', stays: true, topic: 'address' });

  dismissTopic('session');

  expect(texts()).toEqual(['Address']);
});

it('ZFL-15: with something the page cannot do without should stay, also below newer ones', () => {
  showNotice({ text: 'Missing', stays: true, action: { label: 'Retry', run: () => undefined } });
  for (const text of ['First', 'Second', 'Third']) showNotice({ text });

  expect(texts()).toEqual(['Missing', 'Second', 'Third']);
  vi.advanceTimersByTime(60_000);

  expect(texts()).toEqual(['Missing']);
});
