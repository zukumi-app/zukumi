import { expect, it } from 'vitest';
import { pausesMs } from './mail-queue.ts';
import { longestSendMs } from './smtp-client.ts';

it('with the longest possible attempt should not let another instance begin meanwhile', () => {
  expect(pausesMs[0]).toBeGreaterThan(longestSendMs);
});
