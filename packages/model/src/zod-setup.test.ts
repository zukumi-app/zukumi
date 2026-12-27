import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('with a strict content security policy should never try to evaluate code', async () => {
  const evaluate = vi.fn();
  vi.stubGlobal('Function', evaluate);
  const { clientMessageSchema } = await import('./index.ts');

  const message = clientMessageSchema.safeParse({ type: 'transactions', transactions: [] });

  expect(message.success).toBe(true);
  expect(evaluate).not.toHaveBeenCalled();
});
