import { expect, it, vi } from 'vitest';
import { offlineText } from './offline-text';

it('ZUS-04 AK1: with nothing waiting should only say that the connection is gone', () => {
  const text = vi.fn(() => 'Offline');

  expect(offlineText(text, 0)).toBe('Offline');
  expect(text).toHaveBeenCalledExactlyOnceWith('saving.disconnected');
});

it('ZUS-04 AK1: with objects waiting should count them', () => {
  const text = vi.fn(() => 'Offline, 2 objects not saved yet');

  offlineText(text, 2);

  expect(text).toHaveBeenCalledExactlyOnceWith('saving.offline', { count: 2 });
});
