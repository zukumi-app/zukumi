import type { EngineState } from '@zukumi/engine';
import type { BoardObject } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computed, effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { loadEngineParts } from '../board/engine-parts';
import { boardObject } from '../board/test-support';
import { useLaterActions } from './later-actions';
import type { ObjectAction } from './object-action';
import { useObjectActions, type ActionSurroundings } from './use-object-actions';

vi.mock(import('../board/engine-parts'));
vi.mock(import('./use-object-actions'), () => ({ useObjectActions: vi.fn() }));
vi.mock(
  import('../keyboard/areas'),
  () => ({ takesClipboard: () => focused === 'canvas' }) as never,
);
vi.mock(import('../loading/use-ask-again'), () => ({ useAskAgain: () => () => Promise.resolve() }));

class FakeTransfer {
  readonly parts = new Map<string, string>();
  readonly files: Blob[] = [];
  readonly items = { add: (each: Blob) => this.files.push(each) };
  get types(): string[] {
    return [...this.parts.keys(), ...(this.files.length > 0 ? ['Files'] : [])];
  }
  getData(type: string): string {
    return this.parts.get(type) ?? '';
  }
  setData(type: string, value: string): void {
    this.parts.set(type, value);
  }
}
/** Like Firefox, which leaves out data that is given to the constructor. */
class FakeClipboardEvent extends Event {
  readonly clipboardData: FakeTransfer | null = null;
}

const act = vi.fn();
const duplicate = vi.fn();
let focused: string;
let page: EventTarget & { activeElement: EventTarget };
let scope: EffectScope;
let engineState: ReturnType<typeof shallowRef<EngineState | null>>;
let selected: BoardObject[];
let later: ReturnType<typeof useLaterActions>;

beforeEach(() => {
  focused = 'canvas';
  selected = [boardObject('note')];
  page = Object.assign(new EventTarget(), { activeElement: new EventTarget() });
  vi.stubGlobal('document', page);
  vi.stubGlobal('DataTransfer', FakeTransfer);
  vi.stubGlobal('ClipboardEvent', FakeClipboardEvent);
  vi.stubGlobal('useNuxtApp', () => ({
    runWithContext: (run: () => void) => {
      run();
    },
  }));
  vi.mocked(useObjectActions).mockReturnValue({
    offered: computed(() => new Set<ObjectAction>(['copy'])),
    idle: computed(() => new Set<ObjectAction>(['reverse'])),
    act,
    duplicate,
  });
  engineState = shallowRef<EngineState | null>(null);
  scope = effectScope();
  later = scope.run(() =>
    useLaterActions({
      host: shallowRef({}),
      engineState,
      selected: computed(() => selected),
    } as unknown as ActionSurroundings),
  ) as typeof later;
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function openBoard(): Promise<void> {
  engineState.value = {} as EngineState;
  await nextTick();
  await vi.dynamicImportSettled();
  await later.there;
}

function press(type: 'copy' | 'cut' | 'paste', data = {}, files: Blob[] = []): Event {
  const clipboardData = new FakeTransfer();
  for (const [name, value] of Object.entries<string>(data)) clipboardData.setData(name, value);
  clipboardData.files.push(...files);
  const event = new FakeClipboardEvent(type, { cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  page.dispatchEvent(event);
  clipboardData.parts.clear();
  return event;
}

it('Q-08: with the board still opening should offer nothing, and everything once the code is there', async () => {
  expect([later.offered.value.size, later.idle.value.size]).toEqual([0, 0]);

  await openBoard();

  expect([...later.offered.value]).toEqual(['copy']);
  expect([...later.idle.value]).toEqual(['reverse']);
});

it('Q-08: with something done before the code is there should do it afterwards', async () => {
  later.act('lock');
  later.duplicate(selected, { x: 1, y: 2 });
  press('cut');

  await openBoard();

  expect(act.mock.calls).toEqual([['lock'], ['cut']]);
  expect(duplicate).toHaveBeenCalledExactlyOnceWith(selected, { x: 1, y: 2 });
});

it('Q-08: with something pasted before the code is there should paste it afterwards, with its files', async () => {
  const picture = new Blob(['x']);
  const pasted = vi.fn<(event: FakeClipboardEvent) => void>();
  page.activeElement.addEventListener('paste', pasted as never);

  const event = press('paste', { 'text/plain': 'Glue' }, [picture]);
  await openBoard();

  expect(event.defaultPrevented).toBe(true);
  const { clipboardData } = pasted.mock.calls[0]?.[0] ?? {};
  expect(clipboardData?.getData('text/plain')).toBe('Glue');
  expect(clipboardData?.files).toEqual([picture]);
});

it('Q-08: with a paste before the engine can show every object should wait for that as well', async () => {
  const parts = Promise.withResolvers<undefined>();
  vi.mocked(loadEngineParts).mockReturnValueOnce(parts.promise);
  const pasted = vi.fn();
  page.activeElement.addEventListener('paste', pasted);
  press('paste', { 'text/plain': 'Glue' });

  engineState.value = {} as EngineState;
  await nextTick();
  await vi.dynamicImportSettled();
  const wasPastedBefore = pasted.mock.calls.length > 0;
  parts.resolve(undefined);
  await later.there;

  expect(wasPastedBefore).toBe(false);
  expect(pasted).toHaveBeenCalledOnce();
});

it('Q-08: with the focus in a field or nothing selected should leave the keys to the browser', () => {
  selected = [];
  expect(press('copy').defaultPrevented).toBe(false);

  focused = 'field';
  expect(press('paste').defaultPrevented).toBe(false);
});

it('Q-08: with the code there should leave the clipboard to it', async () => {
  await openBoard();

  expect(press('paste').defaultPrevented).toBe(false);
});
