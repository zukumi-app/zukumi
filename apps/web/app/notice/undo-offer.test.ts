import { beforeEach, expect, it, vi } from 'vitest';
import { dismissNotices, notices, showNotice } from './notices';
import { UndoOffer } from './undo-offer';

const texts = () => notices.value.map(({ text }) => text);

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    dismissNotices();
    vi.useRealTimers();
  };
});

it('ZFL-13: with an offer used should take back the step', () => {
  const undo = vi.fn<() => void>();
  new UndoOffer(() => 'Undo', undo).show('1 object deleted.');

  notices.value[0]?.action?.run();

  expect(undo).toHaveBeenCalledOnce();
});

it('ZFL-13: with another step done should withdraw the offer and keep all other notices', () => {
  const offer = new UndoOffer(() => 'Undo', vi.fn<() => void>());
  showNotice({ text: 'Saved' });
  offer.show('1 object deleted.');

  offer.withdraw();

  expect(texts()).toEqual(['Saved']);
});

it('with nothing offered should leave all notices', () => {
  showNotice({ text: 'Saved' });

  new UndoOffer(() => 'Undo', vi.fn<() => void>()).withdraw();

  expect(texts()).toEqual(['Saved']);
});
