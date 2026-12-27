import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { announce } from '../announce/announcer';
import type { TextKey } from '../composables/useText';
import { showNotice } from '../notice/notices';
import { useSwitch } from './use-switch';

const change = vi.fn<(patch: object) => Promise<void>>();
vi.mock(import('../announce/announcer'), () => ({ announce: vi.fn() }) as never);
vi.mock(import('../notice/notices'), () => ({ showNotice: vi.fn() }) as never);
vi.mock(
  import('../composables/usePreferences'),
  () => ({ usePreferences: () => ({ change }) }) as never,
);
vi.mock(import('../composables/useText'), () => ({ useText: () => (key: string) => key }) as never);
vi.mock(
  import('../composables/useProblemText'),
  () => ({ useProblemText: () => (error: Error) => error.message }) as never,
);

const saved = shallowRef(true);
const said = { on: 'shown', off: 'hidden' } as unknown as { on: TextKey; off: TextKey };
const open = () =>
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
