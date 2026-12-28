import { vi } from 'vitest';

export const started = vi.fn<(at: number) => void>();

export class FakeNode {
  readonly gain = {
    setValueAtTime: (): void => undefined,
    linearRampToValueAtTime: (): void => undefined,
    exponentialRampToValueAtTime: (): void => undefined,
  };
  readonly start = started;
  readonly stop = (): void => undefined;
  connect<T>(target: T): T {
    return target;
  }
}
