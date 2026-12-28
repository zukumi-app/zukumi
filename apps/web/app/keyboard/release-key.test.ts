import { expect, it, vi } from 'vitest';
import { ReleaseKey } from './release-key';

it('ZFL-12: with a short press should act once the key is let go', () => {
  const act = vi.fn<() => void>();
  const key = new ReleaseKey();

  key.press('KeyR', 0, act);
  expect(act).not.toHaveBeenCalled();
  key.release('KeyR', 100);

  expect(act).toHaveBeenCalledTimes(1);
});

it('ZFL-12: with the key held and repeating should not act', () => {
  const act = vi.fn<() => void>();
  const key = new ReleaseKey();

  key.press('KeyR', 0, act);
  key.press('KeyR', 400, act);
  key.release('KeyR', 450);

  expect(act).not.toHaveBeenCalled();
});

it('ZFL-12: with another key in between should not act', () => {
  const act = vi.fn<() => void>();
  const key = new ReleaseKey();

  key.press('KeyR', 0, act);
  key.cancel();
  key.release('KeyR', 100);

  expect(act).not.toHaveBeenCalled();
});
