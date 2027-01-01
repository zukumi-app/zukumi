import { beforeEach, expect, it, vi } from 'vitest';
import type { FoundAction, KeySituation } from '~/keyboard/shortcuts';
import { FakeKey } from '~/keyboard/test-support/fake-key';
import { showNotice } from '~/notice/notices';
import { meOf, preferencesOf, signedIn } from '~/session/test-support';
import { useBoardKeyActions, useBoardKeyPresses, useBoardKeys, useBoardSituation } from './keys';

type Presses = Parameters<typeof useBoardKeyPresses>[0];
type Situation = Parameters<typeof useBoardSituation>[0];

vi.mock('~/notice/notices');
vi.mock(import('~/keyboard/platform'), () => ({ isMac: false }));
vi.mock(import('~/session/session'), async () => {
  const { computed } = await import('vue');
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe, ownKeys: computed(() => ({})) };
});

/** What has the focus, inside of whatever fits these selectors. */
class FakeElement {
  readonly #within: readonly string[];

  constructor(...within: string[]) {
    this.#within = within;
  }

  closest(selector: string): FakeElement | null {
    return this.#within.some((part) => selector.includes(part)) ? this : null;
  }
}

const page = { body: new FakeElement(), querySelector: vi.fn<() => object | null>() };

beforeEach(() => {
  page.querySelector.mockReturnValue(null);
  signedIn.value = meOf();
  vi.stubGlobal('document', page);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('KeyboardEvent', FakeKey);
  return () => {
    signedIn.value = null;
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  };
});

const key = (name: string, init: KeyboardEventInit = {}): KeyboardEvent =>
  new KeyboardEvent('keydown', { key: name, ...init });

const run = vi.fn<() => boolean>();
const insert = vi.fn<(text: string) => void>();

function holding(): ReturnType<typeof useBoardKeys> {
  return useBoardKeys({
    desk: { engine: { run } },
    writing: { writing: { insert } },
    hasDraggedWithSpace: true,
  });
}

it('with the space bar held and tapped should lend the hand and then select', () => {
  const { space } = holding();

  space.press(0, false);
  space.release(100, false, false);

  expect(run.mock.calls).toEqual([
    [{ type: 'hold_hand', on: true }],
    [{ type: 'hold_hand', on: false }],
    [{ type: 'toggle_focused' }],
  ]);
});

it('with the space bar tapped where a field is ready should write a space', () => {
  const { space } = holding();

  space.press(0, true);
  space.release(100, false, false);

  expect(insert).toHaveBeenCalledExactlyOnceWith(' ');
});

it('with the key for room held should make room until it is let go', () => {
  const { roomKey } = holding();

  roomKey.press('KeyR');
  roomKey.release('KeyR');

  expect(run.mock.calls).toEqual([
    [{ type: 'hold_room', on: true }],
    [{ type: 'hold_room', on: false }],
  ]);
});

const onBoard: KeySituation = {
  ...{ isMac: false, focus: 'canvas', canFollowFromField: false, typesIntoSelection: false },
  ...{ singleKeys: true, ownKeys: {} },
};

function pressing(changes: Partial<Presses> = {}) {
  const heard = {
    yieldTo: vi.fn<Presses['keys']['space']['yieldTo']>(),
    pressSpace: vi.fn<Presses['keys']['space']['press']>(),
    cancel: vi.fn<Presses['keys']['releaseKey']['cancel']>(),
    pressRoom: vi.fn<Presses['keys']['roomKey']['press']>(),
    actOnKey: vi.fn<Presses['keyActions']['actOnKey']>(),
    regainFocus: vi.fn<Presses['writing']['writing']['regainFocus']>(() => false),
    closeOffers: vi.fn<Presses['offers']['closeOffers']>(() => false),
  };
  const core: Presses = {
    hasDraggedWithSpace: false,
    click: { pressed: { value: null } },
    keys: {
      space: { press: heard.pressSpace, yieldTo: heard.yieldTo },
      releaseKey: { cancel: heard.cancel },
      roomKey: { press: heard.pressRoom },
    },
    elements: { host: { value: { contains: () => true } } },
    phase: { ended: { value: null } },
    situation: { keySituation: (_event, focus) => ({ ...onBoard, focus }) },
    keyActions: { actOnKey: heard.actOnKey },
    tellers: { text: (name) => name },
    wishes: { mute: { swallows: () => false } },
    writing: { writing: { isReady: () => true, regainFocus: heard.regainFocus } },
    connecting: { ballot: { press: () => false } },
    offers: { closeOffers: heard.closeOffers },
    ...changes,
  };
  return { ...heard, core, ...useBoardKeyPresses(core) };
}

it('with a shortcut on the board should carry it out', () => {
  const { onKeydown, actOnKey } = pressing();
  const event = key('n');

  onKeydown(event);

  expect(actOnKey).toHaveBeenCalledExactlyOnceWith(
    event,
    expect.objectContaining({ action: { type: 'tool', tool: 'note' } }),
  );
});

it.each<[string, Partial<Presses>]>([
  ['the message about the end', { phase: { ended: { value: 'closed' } } }],
  ['no canvas yet', { elements: { host: { value: null } } }],
])('with %s should leave every shortcut alone', (_case, changes) => {
  const { onKeydown, actOnKey } = pressing(changes);

  onKeydown(key('n'));

  expect(actOnKey).not.toHaveBeenCalled();
});

it('with a key somebody else has taken should do nothing more', () => {
  const { onKeydown, actOnKey } = pressing();
  const event = key('n');
  event.preventDefault();

  onKeydown(event);

  expect(actOnKey).not.toHaveBeenCalled();
});

it('with another key chosen for saving a file should say that the board saves itself', () => {
  const event = key('s', { ctrlKey: true });
  const ownKeys = { export: { key: 'j', mod: true, shift: false, alt: false } };
  const situation = { keySituation: (): KeySituation => ({ ...onBoard, ownKeys }) };

  pressing({ situation }).onKeydown(event);

  expect(event.defaultPrevented).toBe(true);
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'board.savesItself' });
});

it('with the key for saving in a dialog should only keep it from the browser', () => {
  page.querySelector.mockReturnValue({});
  const event = key('s', { ctrlKey: true });

  pressing().onKeydown(event);

  expect(event.defaultPrevented).toBe(true);
  expect(showNotice).not.toHaveBeenCalled();
});

it('with somebody still typing after the end of a text should swallow the key', () => {
  const { onKeydown, actOnKey } = pressing({ wishes: { mute: { swallows: () => true } } });
  const event = key('n');

  onKeydown(event);

  expect(event.defaultPrevented).toBe(true);
  expect(actOnKey).not.toHaveBeenCalled();
});

it('with the space bar on the board should hold it and keep the page from scrolling', () => {
  const { onKeydown, pressSpace } = pressing();
  const event = key(' ');

  onKeydown(event);

  expect(event.defaultPrevented).toBe(true);
  expect(pressSpace).toHaveBeenCalledExactlyOnceWith(event.timeStamp, true);
});

it('with a key for a vote should not use it for anything else', () => {
  const { onKeydown, actOnKey } = pressing({ connecting: { ballot: { press: () => true } } });
  const event = key('n');

  onKeydown(event);

  expect(event.defaultPrevented).toBe(true);
  expect(actOnKey).not.toHaveBeenCalled();
});

it.each([
  [true, 0],
  [false, 1],
])(
  'with Escape and something open at the toolbar: %s should carry out the command %i times',
  (isOpen, times) => {
    const { onKeydown, actOnKey, closeOffers } = pressing();
    closeOffers.mockReturnValue(isOpen);
    const event = key('Escape');

    onKeydown(event);

    expect(event.defaultPrevented).toBe(isOpen);
    expect(actOnKey).toHaveBeenCalledTimes(times);
  },
);

it('with the key for room should hold it as well', () => {
  const { onKeydown, pressRoom } = pressing();

  onKeydown(key('r', { code: 'KeyR' }));

  expect(pressRoom).toHaveBeenCalledExactlyOnceWith('KeyR');
});

it.each([
  ['another key', false, 1],
  ['a key that repeats', true, 0],
])('with %s should take back what waits for a key let go', (_case, repeat, times) => {
  const { onKeydown, cancel } = pressing();

  onKeydown(key('n', { repeat }));

  expect(cancel).toHaveBeenCalledTimes(times);
});

it('with a key between two clicks should end the double click and let the space go first', () => {
  const { core, onNextKey, yieldTo } = pressing();
  core.click.pressed.value = { clientX: 0, clientY: 0, timeStamp: 0 };
  const event = key('a');

  onNextKey(event);

  expect(core.click.pressed.value).toBeNull();
  expect(yieldTo).toHaveBeenCalledExactlyOnceWith('a', event.timeStamp, false);
});

it.each(['n', ' ', 'Dead', 'Process'])(
  'BRD-03 AK1: with "%s" pressed and the focus back in the open text should keep it from the board',
  (name) => {
    const { onNextKey, regainFocus } = pressing();
    regainFocus.mockReturnValue(true);
    const event = key(name);
    const stop = vi.spyOn(event, 'stopImmediatePropagation');

    onNextKey(event);

    expect(stop).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
  },
);

it('ZFL-12 AK1: with no text to go on with should leave the key to the board', () => {
  const { onNextKey } = pressing();
  const event = key('n');
  const stop = vi.spyOn(event, 'stopImmediatePropagation');

  onNextKey(event);

  expect(stop).not.toHaveBeenCalled();
});

it.each<[string, string, KeyboardEventInit]>([
  ['Tab', 'Tab', {}],
  ['a shortcut', 'z', { ctrlKey: true }],
])('with %s pressed should not take the focus into a text', (_case, name, init) => {
  const { onNextKey, regainFocus } = pressing();

  onNextKey(key(name, init));

  expect(regainFocus).not.toHaveBeenCalled();
});

function situationWith(changes: Partial<Situation> = {}): KeySituation {
  const core: Situation = {
    props: { voting: { isOpen: { value: false } } },
    elements: { page: { value: null } },
    connecting: { connecting: { canFollow: { value: true } } },
    objects: { selected: { value: [{ kind: 'note' }] } },
    movable: { movable: { value: ['note'] } },
    state: { engineState: { value: { selection: ['note'], selectedBy: 'pointer' } } },
    phase: { mayEdit: { value: true } },
    ...changes,
  };
  return useBoardSituation(core).keySituation(key('a'), 'canvas');
}

it('with one object clicked should go on writing in it', () => {
  expect(situationWith().typesIntoSelection).toBe(true);
});

it.each<[string, Partial<Situation>]>([
  ['an open vote', { props: { voting: { isOpen: { value: true } } } }],
  ['no right to edit', { phase: { mayEdit: { value: false } } }],
  ['a locked object', { movable: { movable: { value: [] } } }],
  [
    'an object chosen with the keyboard',
    { state: { engineState: { value: { selection: ['note'], selectedBy: 'keyboard' } } } },
  ],
])('with %s should not write in the selected object', (_case, changes) => {
  expect(situationWith(changes).typesIntoSelection).toBe(false);
});

it.each([true, false])('with single keys set to %s should follow the person', (chosen) => {
  signedIn.value = meOf({ preferences: { ...preferencesOf(), singleKeyShortcuts: chosen } });

  expect(situationWith().singleKeys).toBe(chosen);
});

function acting({ leaves = true }: { leaves?: boolean } = {}) {
  const act = vi.fn<(action: FoundAction['action']) => void>();
  const press = vi.fn<(code: string, now: number, act: () => void) => void>();
  const openExport = vi.fn<(purpose: string, choice: unknown) => void>();
  const { actOnKey } = useBoardKeyActions({
    desk: { engine: { run } },
    keys: { releaseKey: { press } },
    act: { act },
    areas: { leaveForNextArea: () => leaves },
    exports: { openExport },
  });
  return { act, press, openExport, actOnKey };
}

const at = (action: FoundAction['action'], actsOnRelease = false): FoundAction => ({
  action,
  actsOnRelease,
});

it('with a key that acts when it is let go should wait for that', () => {
  const { actOnKey, act, press } = acting();
  const action = { type: 'tool', tool: 'room' } as const;

  actOnKey(key('r'), at(action, true));

  expect(act).not.toHaveBeenCalled();
  press.mock.lastCall?.[2]();
  expect(act).toHaveBeenCalledExactlyOnceWith(action);
});

it.each([
  [false, 1],
  [true, 0],
])('with a key for the next object that repeats: %s should add %i', (repeat, times) => {
  const { actOnKey, act } = acting();

  actOnKey(key('Enter', { repeat }), at({ type: 'follow', side: 'right' }));

  expect(act).toHaveBeenCalledTimes(times);
});

it.each([
  [false, 1],
  [true, 0],
])('with the key to delete that repeats: %s should delete %i times', (repeat, times) => {
  const { actOnKey, act } = acting();
  const event = key('Delete', { repeat });

  actOnKey(event, at({ type: 'delete' }));

  expect(act).toHaveBeenCalledTimes(times);
  expect(event.defaultPrevented).toBe(true);
});

it.each([
  ['export', 'save'],
  ['print', 'print'],
] as const)('with the key for %s should open the same choice as last time', (type, purpose) => {
  const { actOnKey, openExport } = acting();

  actOnKey(key('p'), at({ type }));

  expect(openExport).toHaveBeenCalledExactlyOnceWith(purpose, 'last');
});

it.each([true, false])('with a further area: %s should keep the key only then', (leaves) => {
  const event = key('F6');

  acting({ leaves }).actOnKey(event, at({ type: 'next_area' }));

  expect(event.defaultPrevented).toBe(leaves);
});

it.each([true, false])('with a further object: %s should keep Tab only then', (goesOn) => {
  run.mockReturnValue(goesOn);
  const event = key('Tab');

  acting().actOnKey(event, at({ type: 'focus_next' }));

  expect(event.defaultPrevented).toBe(goesOn);
});

it('with nothing in focus should leave Tab to the browser', () => {
  const event = key('Tab');
  vi.spyOn(event, 'target', 'get').mockReturnValue(document.body);

  acting().actOnKey(event, at({ type: 'focus_next' }));

  expect(run).not.toHaveBeenCalled();
});
