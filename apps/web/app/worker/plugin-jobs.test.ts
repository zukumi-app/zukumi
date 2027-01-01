import { expect, it, vi } from 'vitest';
import { pluginHandlers } from './plugin-jobs';

it('with several texts should say how far it has come before each of them', () => {
  const report = vi.fn<(share: number) => void>();
  const text = { readAs: 'markdown', language: 'auto', text: '# Party' } as const;

  void pluginHandlers.read({ content: [text, text], items: [] }, report);

  expect(report.mock.calls).toEqual([[0], [0.5]]);
});
