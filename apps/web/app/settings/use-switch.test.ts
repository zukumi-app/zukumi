import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { announce } from '../announce/announcer';
import { showNotice } from '../notice/notices';
import { useSwitch } from './use-switch';

const change = vi.fn<(patch: object) => Promise<void>>();
vi.mock(import('../announce/announcer'), () => ({ announce: vi.fn<(text: string) => void>() }));
vi.mock(import('../notice/notices'), () => ({ showNotice: vi.fn<typeof showNotice>() }));
vi.mock(import('../composables/usePreferences'), () => ({
  usePreferences: () => ({
    change,
    start: () => Promise.resolve(),
    suggest: () => Promise.resolve(),
  }),
}));
vi.mock(import('../composables/useText'), () => ({
  useText: () => (key: string) => key.replace('board.pointers.', ''),
}));
vi.mock(import('../composables/useProblemText'), () => ({
  useProblemText: () => (error: unknown) => (error instanceof Error ? error.message : ''),
}));

const saved = shallowRef(true);
// The stand-in for the texts gives the end of the key.
const said = { on: 'board.pointers.shown', off: 'board.pointers.hidden' } as const;
const open = (): ReturnType<typeof useSwitch> =>
  useSwitch({ isOn: () => saved.value, change: (showComments) => ({ showComments }), said });

beforeEach(() => {
  vi.clearAllMocks();
  saved.value = true;
  change.mockResolvedValue();
});

it.each([
  [true, 'hidden'],
  [false, 'shown'],
])(
  'PER-01 AK3: with a switch that is on: %s should save the opposite and say "%s"',
  (isOn, words) => {
    saved.value = isOn;

    open().toggle();

    expect(change).toHaveBeenCalledExactlyOnceWith({ showComments: !isOn });
    expect(announce).toHaveBeenCalledExactlyOnceWith(words);
  },
);

it('with a change that cannot be saved should say why', async () => {
  change.mockRejectedValue(new Error('offline'));

  open().toggle();

  await vi.waitFor(() => {
    expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'offline' });
  });
});
