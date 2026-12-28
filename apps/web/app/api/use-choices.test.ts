import { expect, it, vi } from 'vitest';
import { useChoices } from './use-choices';

/** Requests that the test answers itself, in the order they were sent. */
function heldBack() {
  const sent: { what: string; answer: PromiseWithResolvers<undefined> }[] = [];
  const save = vi.fn((key: string, value: string): Promise<void> => {
    const answer = Promise.withResolvers<undefined>();
    sent.push({ what: `${key} ${value}`, answer });
    return answer.promise;
  });
  return { sent, save };
}

it('with two choices in a row should show both at once and send them one by one', async () => {
  const { sent, save } = heldBack();
  const { waiting, choose } = useChoices(save, vi.fn<() => void>());

  const first = choose('mira', 'edit');
  const second = choose('jonas', 'view');

  expect([waiting('mira'), waiting('jonas')]).toEqual(['edit', 'view']);
  await vi.waitFor(() => {
    expect(sent.map(({ what }) => what)).toEqual(['mira edit']);
  });
  sent[0]?.answer.resolve(undefined);
  expect(await first).toBe(true);
  expect(sent.map(({ what }) => what)).toEqual(['mira edit', 'jonas view']);
  sent[1]?.answer.resolve(undefined);
  expect(await second).toBe(true);
  expect([waiting('mira'), waiting('jonas')]).toEqual([undefined, undefined]);
});

it('with one of two choices refused should take back only that one', async () => {
  const { sent, save } = heldBack();
  const failed = vi.fn<() => void>();
  const { waiting, choose } = useChoices(save, failed);
  const first = choose('mira', 'edit');
  void choose('jonas', 'view');
  await vi.waitFor(() => {
    expect(sent).toHaveLength(1);
  });

  sent[0]?.answer.reject(new Error('refused'));

  expect(await first).toBe(false);
  expect(failed).toHaveBeenCalledExactlyOnceWith(new Error('refused'));
  expect([waiting('mira'), waiting('jonas')]).toEqual([undefined, 'view']);
});

it('with two choices waiting should count as settled only once both are answered', async () => {
  const { sent, save } = heldBack();
  const { isWaiting, settled, choose } = useChoices(save, vi.fn<() => void>());
  const first = choose('mira', 'edit');
  const second = choose('jonas', 'view');
  const isSettled = vi.fn();
  const settling = settled().then(isSettled);
  await vi.waitFor(() => {
    expect(sent).toHaveLength(1);
  });

  sent[0]?.answer.reject(new Error('refused'));
  await first;
  const between = [isWaiting(), isSettled.mock.calls.length];
  sent[1]?.answer.resolve(undefined);
  await Promise.all([second, settling]);

  expect(between).toEqual([true, 0]);
  expect(isWaiting()).toBe(false);
});

it('with another choice for the same person should keep showing the later one', async () => {
  const { sent, save } = heldBack();
  const { waiting, choose } = useChoices(save, vi.fn<() => void>());
  const first = choose('mira', 'edit');
  void choose('mira', 'view');
  await vi.waitFor(() => {
    expect(sent).toHaveLength(1);
  });

  sent[0]?.answer.resolve(undefined);
  await first;

  expect(waiting('mira')).toBe('view');
});
