import type { EngineState } from '@zukumi/engine';
import { plainText, type BoardObject, type Id, type Operation } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computed, createRenderer, shallowRef, type App } from 'vue';
import type { Desk } from '../board/desk';
import { boardObject, FakeEngine } from '../board/test-support';
import { clipHtml, readClip } from '../clipboard/board-clip';
import { newId } from '../connection/test-support';
import type { HidingAction } from '../withheld/offered-hiding';
import { usePointerPlace } from './pointer-place';
import { useObjectActions, type ActionSurroundings } from './use-object-actions';

/** Stands in for what is clicked or focused. Only the canvas holds itself. */
class FakeElement {
  readonly #fits: readonly string[];
  constructor(...fits: string[]) {
    this.#fits = fits;
  }
  closest(selector: string): FakeElement | null {
    return this.#fits.some((name) => selector.includes(name)) ? this : null;
  }
  contains(other: unknown): boolean {
    return other === this;
  }
  getBoundingClientRect(): object {
    return { x: 0, y: 0, width: 800, height: 600 };
  }
}

const canvas = new FakeElement();
const clipboard = { read: vi.fn(), write: vi.fn() };
const perform = vi.fn<Desk['perform']>();
const showGrid = vi.fn();
const showMeasures = vi.fn();
const pasteText = vi.fn();
const [ownBoard, otherBoard] = [newId(), newId()];
const bringPictures = vi.fn<ActionSurroundings['bringPictures']>();
const pasteFiles = vi.fn<ActionSurroundings['pasteFiles']>();
const clipboardRefused = vi.fn();
const copyLink = vi.fn();
const report = vi.fn();
const remove = vi.fn();
const askToHide = vi.fn();
const askToClear = vi.fn();
const askWhoTakesCare = vi.fn();
const showInfo = vi.fn();

let app: App;
let page: EventTarget & { body: object; activeElement: object | null };
let objects: Map<Id, BoardObject>;
let engine: FakeEngine;
let mayEdit: { value: boolean };
let actions: ReturnType<typeof useObjectActions>;
const selected = shallowRef<BoardObject[]>([]);
const shown = shallowRef<EngineState | null>(null);
let isBoardThere = true;

let mayProtect = false;
let isHidden = false;
let hidesNotes = false;
let hiding: HidingAction | null = null;
let mayClear = true;
let own: Id | null = null;
let isAssigning = true;
let keepsInfo = false;

beforeEach(() => {
  mayProtect = false;
  isHidden = false;
  hidesNotes = false;
  hiding = null;
  mayClear = true;
  own = 'mira';
  isAssigning = true;
  keepsInfo = false;
  isBoardThere = true;
  vi.resetAllMocks();
  page = Object.assign(new EventTarget(), { body: {}, activeElement: null });
  vi.stubGlobal('document', page);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('Node', FakeElement);
  vi.stubGlobal('navigator', { clipboard });
  vi.stubGlobal(
    'ClipboardItem',
    class {
      readonly parts: object;
      constructor(parts: object) {
        this.parts = parts;
      }
    },
  );
});

afterEach(() => {
  app.unmount();
  vi.unstubAllGlobals();
});

/** Opens a board on which the first objects are selected. */
function open(all: BoardObject[], selectedCount = all.length): void {
  objects = new Map(all.map((object) => [object.id, object]));
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.bounds.mockImplementation((id) => {
    const { x, y } = objects.get(id)?.props ?? { x: 0, y: 0 };
    return { x, y, width: 200, height: 200 };
  });
  const view = {
    size: objects.size,
    get: (id: Id) => objects.get(id),
    ids: () => objects.keys(),
  };
  const desk = { engine, session: { view }, perform } as unknown as Desk;
  selected.value = all.slice(0, selectedCount);
  shown.value = engine.state;
  const canEdit = shallowRef(true);
  mayEdit = canEdit;
  const { createApp } = createRenderer({
    createComment: () => ({}),
    insert: () => undefined,
    remove: () => undefined,
    parentNode: () => null,
    nextSibling: () => null,
  } as never);
  app = createApp({
    setup() {
      const host = shallowRef(canvas as unknown as HTMLElement);
      actions = useObjectActions({
        desk: () => (isBoardThere ? desk : null),
        host,
        engineState: shown,
        placeToPaste: usePointerPlace(host, shown).current,
        selected: computed(() => selected.value),
        mayEdit: computed(() => canEdit.value),
        mayProtect: computed(() => mayProtect),
        showGrid,
        showMeasures,
        board: ownBoard,
        bringPictures,
        pasteText,
        pasteFiles,
        clipboardRefused,
        copyLink,
        isHidden: () => isHidden,
        hidesNotes: () => hidesNotes,
        report,
        hiding: computed(() => hiding),
        own: computed(() => own),
        isAssigning: computed(() => isAssigning),
        keepsInfo: computed(() => keepsInfo),
        showInfo,
        askWhoTakesCare,
        askToHide,
        mayClear: computed(() => mayClear),
        askToClear,
        remove,
      });
      return () => null;
    },
  });
  app.mount({} as never);
}

function select(objects: BoardObject[]): void {
  selected.value = objects;
}

const note = (props: object = {}, text = '') => boardObject('note', props, { id: newId(), text });
const performed = (): readonly Operation[] => perform.mock.calls.flatMap(([all]) => all);

/** The target of these events says where text was selected last, only the focus counts. */
function clipboardEvent(
  type: 'copy' | 'cut' | 'paste',
  focused: object,
  data = {},
  files: readonly Blob[] = [],
) {
  const parts = new Map<string, string>(Object.entries(data));
  const event = Object.assign(new Event(type, { cancelable: true }), {
    clipboardData: {
      files,
      getData: (name: string) => parts.get(name) ?? '',
      setData: (name: string, value: string) => parts.set(name, value),
    },
  });
  page.activeElement = focused;
  page.dispatchEvent(event);
  return { event, parts };
}

it('with nothing selected should offer only to paste', () => {
  open([note()], 0);

  expect([...actions.offered.value]).toEqual(['paste']);
});

it('ZUG-10: with the right to view should offer to copy but nothing that changes the board', () => {
  open([note()]);

  mayEdit.value = false;

  expect([...actions.offered.value].toSorted()).toEqual([
    'copy',
    'copy_link',
    'report',
    'select_similar',
  ]);
});

it('with only locked objects should offer to unlock them and not to cut them', () => {
  open([note({ locked: true })]);

  expect(actions.offered.value.has('unlock')).toBe(true);
  expect(actions.offered.value.has('cut')).toBe(false);
});

it('with the key for locking used on a locked object should unlock it', () => {
  const locked = note({ locked: true });
  open([locked]);

  actions.act('lock');

  expect(engine.run).toHaveBeenCalledExactlyOnceWith({ type: 'unlock' });
});

it.each(['to_top', 'to_bottom'] as const)(
  'ZFL-08 AK6: with "%s" chosen for an object should run this command',
  (action) => {
    open([note()]);

    actions.act(action);

    expect(engine.run).toHaveBeenCalledExactlyOnceWith({ type: action });
  },
);

it('with an action that is not offered should do nothing', () => {
  open([note({ locked: true })]);

  actions.act('cut');

  expect(clipboard.write).not.toHaveBeenCalled();
});

it('ZFL-16 AK1: with a duplicate should lie beside the original and be selected', async () => {
  open([note({ x: 100, y: 50 }, 'Ladder')]);

  actions.act('duplicate');

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const [copy] = performed();
  expect(copy).toMatchObject({ op: 'create', props: { x: 120, y: 70 } });
  expect(perform.mock.calls[0]?.[1]).toEqual([copy?.object]);
});

it('ZFL-08 AK4: with a copied look should give it to the objects that are not locked', () => {
  const [mint, free, locked] = [
    note({ color: 'mint' }),
    note({ color: 'sky' }),
    note({ color: 'sky', locked: true }),
  ];
  open([mint, free, locked]);
  actions.act('copy_style');

  actions.act('paste_style');

  const changed = performed().map(({ object }) => object);
  expect(changed).toContain(free.id);
  expect(changed).not.toContain(locked.id);
});

it('ZFL-08 AK4: with a copied look pasted should write colour, border and font, never the text', () => {
  const look = {
    fill: 'mint',
    stroke: 'brick',
    strokeWidth: 4,
    fontSize: 30,
    textColor: 'blue',
  } as const;
  const from = boardObject('shape', { ...look, width: 500 }, { id: newId(), text: 'Mine' });
  const to = boardObject('shape', { width: 100 }, { id: newId(), text: 'Yours' });
  open([from, to]);
  actions.act('copy_style');

  actions.act('paste_style');

  const operations = performed().filter(({ object }) => object === to.id);
  const [operation, ...others] = operations;
  expect(others).toEqual([]);
  expect(operation).toMatchObject({ op: 'set', object: to.id, props: look });
  expect(operation).not.toHaveProperty(['props', 'width']);
});

it('with cut should delete only after the clipboard has the objects', async () => {
  const written = Promise.withResolvers<undefined>();
  clipboard.write.mockReturnValue(written.promise);
  open([note()]);

  actions.act('cut');

  expect(remove).not.toHaveBeenCalled();
  written.resolve(undefined);
  await vi.waitFor(() => {
    expect(remove).toHaveBeenCalledOnce();
  });
});

it('ZFL-16 AK2: with the key to cut should hand the objects to the clipboard and delete them', () => {
  open([note({}, 'Ladder')]);

  const { event, parts } = clipboardEvent('cut', canvas);

  expect(event.defaultPrevented).toBe(true);
  expect(parts.get('text/plain')).toBe('Ladder');
  expect(parts.get('text/html')).toContain('Ladder');
  expect(remove).toHaveBeenCalledOnce();
});

it('ZFL-16 AK2: with a locked object should cut nothing with the key either', () => {
  open([note({ locked: true }, 'Ladder')]);

  const { parts } = clipboardEvent('cut', canvas);

  expect(parts.size).toBe(0);
  expect(remove).not.toHaveBeenCalled();
});

it('ZFL-16 AK2: with something cut on one board should put it on another with its text', async () => {
  const ladder = note({ x: 1000, y: 1000 }, 'Ladder');
  open([ladder]);
  const { parts } = clipboardEvent('cut', canvas);
  app.unmount();
  open([], 0);

  clipboardEvent('paste', canvas, Object.fromEntries(parts));

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const [created] = performed();
  expect(created).toMatchObject({ op: 'create', kind: 'note' });
  expect(created?.object).not.toBe(ladder.id);
  const [, , texts = []] = perform.mock.lastCall ?? [];
  expect(texts.map(({ content }) => plainText(content))).toEqual(['Ladder']);
});

it('with a clipboard that refuses should say so and keep what was to be cut', async () => {
  clipboard.write.mockRejectedValue(new Error('denied'));
  open([note()]);

  actions.act('cut');

  await vi.waitFor(() => {
    expect(clipboardRefused).toHaveBeenCalledOnce();
  });
  expect(remove).not.toHaveBeenCalled();
});

it('ZFL-16 AK4: with the copy key should hand over the text in reading order', () => {
  open([note({ x: 300 }, 'Second'), note({ x: 0 }, 'First')]);

  const { parts, event } = clipboardEvent('copy', canvas);

  expect(parts.get('text/plain')).toBe('First\nSecond');
  expect(event.defaultPrevented).toBe(true);
});

it('with the copy key in a text field should leave the clipboard to the browser', () => {
  open([note({}, 'Ladder')]);

  const { event } = clipboardEvent('copy', new FakeElement('input'));

  expect(event.defaultPrevented).toBe(false);
});

it('ZFL-16 AK2: with objects pasted should bring their middle to the middle of the view', async () => {
  open([], 0);
  const copied = note({ x: 1000, y: 1000 }, 'Ladder');

  clipboardEvent('paste', canvas, {
    'text/html': clipHtml({ board: ownBoard, objects: [copied] }),
  });

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  expect(performed()[0]).toMatchObject({ op: 'create', props: { x: -100, y: -100 } });
});

const large = { width: 200, height: 200 };
it.each([
  ['a shape on an own hidden note', { isHidden: true, hidesNotes: true }, ['shape'], -100],
  [
    'a shape and a note on an own hidden note',
    { isHidden: true, hidesNotes: true },
    ['note', 'shape'],
    -100,
  ],
  ['a note on an own hidden note', { isHidden: true, hidesNotes: true }, ['note'], -80],
  ['a shape on an open object', { isHidden: false, hidesNotes: true }, ['shape'], -80],
  [
    'a note on an own late note after the round',
    { isHidden: true, hidesNotes: false },
    ['note'],
    -100,
  ],
] as const)(
  'WRK-05 AK3: with %s pasted should move aside only for what others may know of',
  async (_case, state, copiedKinds, x) => {
    open([note({ x: -100, y: -100 })], 0);
    ({ isHidden, hidesNotes } = state);
    const copied = copiedKinds.map((kind) =>
      boardObject(kind, kind === 'shape' ? large : {}, { id: newId() }),
    );

    clipboardEvent('paste', canvas, {
      'text/html': clipHtml({ board: ownBoard, objects: copied }),
    });

    await vi.waitFor(() => {
      expect(perform).toHaveBeenCalledOnce();
    });
    expect(performed()).toMatchObject(copied.map(() => ({ op: 'create', props: { x, y: x } })));
  },
);

it('ZFL-16 AK2: with text of another program pasted should place it where the pointer is', () => {
  open([], 0);
  const move = Object.assign(new Event('pointermove'), { clientX: 500, clientY: 350 });
  Object.defineProperty(move, 'target', { value: canvas });
  page.dispatchEvent(move);

  clipboardEvent('paste', canvas, { 'text/plain': 'Bring a ladder' });

  expect(pasteText).toHaveBeenCalledWith('Bring a ladder', { x: 100, y: 50 });
});

it('ZFL-16 AK2: with objects of another board pasted should use what is brought along', async () => {
  open([], 0);
  const clip = { board: otherBoard, objects: [note({}, 'Ladder'), note({}, 'Garden')] };
  bringPictures.mockResolvedValue(clip.objects.slice(0, 1));

  clipboardEvent('paste', canvas, { 'text/html': clipHtml(clip) });

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  expect(bringPictures).toHaveBeenCalledExactlyOnceWith(clip);
  expect(performed().filter(({ op }) => op === 'create')).toHaveLength(1);
});

const picture = new Blob(['x'], { type: 'image/png' });

it('OBJ-07 AK1: with a picture pasted should add it, also while a note waits for text', () => {
  pasteFiles.mockReturnValue(true);
  open([], 0);

  const { event } = clipboardEvent('paste', new FakeElement('data-waiting'), {}, [picture]);

  expect(pasteFiles).toHaveBeenCalledExactlyOnceWith([picture], { x: 0, y: 0 });
  expect(event.defaultPrevented).toBe(true);
});

it('OBJ-07 AK1: with a file that brings its name along should add the file', () => {
  pasteFiles.mockReturnValue(true);
  open([], 0);

  clipboardEvent('paste', canvas, { 'text/plain': 'ladder.png' }, [picture]);

  expect(pasteFiles).toHaveBeenCalledOnce();
  expect(pasteText).not.toHaveBeenCalled();
});

it('OBJ-07 AK1: with the picture an office program adds to its text should take the text', () => {
  open([], 0);

  clipboardEvent('paste', canvas, { 'text/plain': 'Ladder', 'text/html': '<b>Ladder</b>' }, [
    picture,
  ]);

  expect(pasteFiles).not.toHaveBeenCalled();
  expect(pasteText).toHaveBeenCalledOnce();
});

it('with text pasted into a note that waits for it should leave it to the note', () => {
  open([], 0);

  const { event } = clipboardEvent('paste', new FakeElement('data-waiting'), {
    'text/plain': 'Bring a ladder',
  });

  expect(event.defaultPrevented).toBe(false);
  expect(pasteText).not.toHaveBeenCalled();
});

it('ZUG-10: with the right to view should not paste', () => {
  open([], 0);
  mayEdit.value = false;

  clipboardEvent('paste', canvas, { 'text/plain': 'Bring a ladder' });

  expect(pasteText).not.toHaveBeenCalled();
});

it('with the board closed should no longer react to the clipboard', () => {
  open([note({}, 'Ladder')]);
  app.unmount();

  const { event } = clipboardEvent('copy', canvas);

  expect(event.defaultPrevented).toBe(false);
});

it('ZFL-02 AK5: with exactly one object should copy the link to it', () => {
  const only = note();
  open([only]);

  actions.act('copy_link');

  expect(copyLink).toHaveBeenCalledExactlyOnceWith(only.id);
});

it('ZUS-11 AK1: with exactly one object should report it, also without the right to edit', () => {
  const only = note();
  open([only]);
  mayEdit.value = false;

  actions.act('report');

  expect(report).toHaveBeenCalledExactlyOnceWith(only.id);
});

it('ZUS-11 AK1: with several objects should not offer to report them', () => {
  open([note(), note()]);

  expect(actions.offered.value.has('report')).toBe(false);
});

it('ZFL-02 AK5: with several objects should not offer a link', () => {
  open([note(), note()]);

  expect(actions.offered.value.has('copy_link')).toBe(false);
});

it('OBJ-09 AK1: with a note and a locked note should turn only the free one into a shape', () => {
  const free = note();
  open([free, note({ locked: true })]);

  actions.act('convert_shape');

  expect(performed()).toEqual([{ op: 'convert', object: free.id, kind: 'shape' }]);
});

it('OBJ-04: with a connector should offer its bend in place of size and position', () => {
  open([boardObject('connector', { route: 'curved' })]);

  expect(actions.offered.value.has('bend')).toBe(true);
  expect(actions.offered.value.has('measures')).toBe(false);

  actions.act('bend');

  expect(showMeasures).toHaveBeenCalledOnce();
});

it.each([
  ['a free', {}, true],
  ['a locked', { locked: true }, false],
  ['a protected', { protected: true }, false],
])(
  'OBJ-04 AK16: with %s connector should offer to insert a step: %s',
  (_case, props, isOffered) => {
    const end = { object: null, anchor: null, x: 0, y: 0 };
    open([boardObject('connector', { start: end, end, ...props })]);

    expect(actions.offered.value.has('insert_step')).toBe(isOffered);
  },
);

it.each([
  ['add_caption', false],
  ['choose_caption', true],
] as const)(
  'OBJ-04 AK18, AK20: with the action %s should leave it to the canvas',
  (action, goesBack) => {
    open([boardObject('connector', {}, { text: 'Yes' })]);

    actions.act(action);

    expect(engine.run).toHaveBeenCalledExactlyOnceWith({ type: action });
    // The arrow keys belong to the board, the characters to the new text.
    expect(engine.focus).toHaveBeenCalledTimes(goesBack ? 1 : 0);
  },
);

it('ZFL-09 AK2: with full access should offer to protect, and to remove the protection', () => {
  mayProtect = true;
  open([note()]);
  expect(actions.offered.value.has('protect')).toBe(true);
  expect(actions.offered.value.has('unprotect')).toBe(false);

  const guarded = note({ protected: true });
  open([guarded]);
  actions.act('protect');

  expect(performed()).toEqual([{ op: 'set', object: guarded.id, props: { protected: false } }]);
});

it.each(['hide_from_others', 'show_to_others'] as const)(
  'WRK-13 AK1: with "%s" possible should ask first, by the same command',
  (action) => {
    hiding = action;
    const only = note();
    open([only]);

    actions.act('hide_from_others');

    expect(askToHide).toHaveBeenCalledWith(only.id);
    expect(performed()).toEqual([]);
  },
);

it('OBJ-09 AK3: with a note among the selected objects should ask who shall take care of it', () => {
  open([note(), boardObject('text')]);

  actions.act('assign');

  expect(askWhoTakesCare).toHaveBeenCalledOnce();
  expect(performed()).toEqual([]);
});

it.each([
  ['nobody to be named', () => [note()], { own: null }],
  ['only a text', () => [boardObject('text')], {}],
  ['a locked note', () => [note({ locked: true })], {}],
  ['a note only this person sees', () => [note()], { isHidden: true }],
])('WRK-04 AK13, OBJ-09 AK3: with %s should not offer to assign it', (_, objectsOf, state) => {
  if ('own' in state) own = state.own;
  if ('isHidden' in state) isHidden = state.isHidden;

  open(objectsOf());

  expect(['assign', 'assign_me'].some((each) => actions.offered.value.has(each as never))).toBe(
    false,
  );
});

it('OBJ-09 AK7: with assigning turned off should offer nothing of it, not even by key', () => {
  isAssigning = false;
  open([note()]);

  actions.act('assign');
  actions.act('assign_me');

  const offered = ['assign', 'assign_me', 'release_me', 'unassign'] as const;
  expect(offered.filter((each) => actions.offered.value.has(each))).toEqual([]);
  expect(askWhoTakesCare).not.toHaveBeenCalled();
  expect(performed()).toEqual([]);
});

it('OBJ-09 AK7: with assigning turned off should only offer to take off who is in charge already', () => {
  isAssigning = false;
  const [free, taken] = [note(), note({ assignee: 'tom' })];
  open([free, taken]);
  const offered = ['assign', 'assign_me', 'release_me', 'unassign'] as const;
  const before = offered.filter((each) => actions.offered.value.has(each));

  actions.act('unassign');

  expect(before).toEqual(['unassign']);
  expect(performed()).toEqual([{ op: 'set', object: taken.id, props: { assignee: null } }]);
});

it('OBJ-09 AK4: with the key for assigning used should take all notes that others have or nobody', () => {
  const [free, taken, mine] = [note(), note({ assignee: 'tom' }), note({ assignee: 'mira' })];
  open([free, taken, mine]);

  actions.act('assign_me');

  expect(performed()).toEqual([
    { op: 'set', object: free.id, props: { assignee: 'mira' } },
    { op: 'set', object: taken.id, props: { assignee: 'mira' } },
  ]);
});

it('OBJ-09 AK3, AK4: with 30 objects of all kinds selected should take those that can have a person, in one step', () => {
  const kinds = ['note', 'card', 'shape', 'connector', 'frame', 'text'] as const;
  const all = Array.from({ length: 5 }, () => kinds.map((kind) => boardObject(kind))).flat();
  open(all);

  actions.act('assign_me');

  expect(perform).toHaveBeenCalledOnce();
  const assignable = all.filter(({ kind }) => ['note', 'card', 'shape'].includes(kind));
  expect(performed()).toEqual(
    assignable.map(({ id }) => ({ op: 'set', object: id, props: { assignee: 'mira' } })),
  );
});

it('OBJ-09 AK4: with the key used again on own notes should give them back', () => {
  const mine = note({ assignee: 'mira' });
  open([mine]);

  actions.act('assign_me');

  expect(performed()).toEqual([{ op: 'set', object: mine.id, props: { assignee: null } }]);
});

it('OBJ-15 AK1: with a board that keeps it should show who has created and changed the one selected object', () => {
  keepsInfo = true;
  const only = note();
  open([only]);

  actions.act('info');

  expect(showInfo).toHaveBeenCalledExactlyOnceWith(only.id);
});

it.each([
  ['a board that keeps nothing', () => [note()], {}],
  ['several objects', () => [note(), note()], { keeps: true }],
  ['a note only this person sees', () => [note()], { keeps: true, hidden: true }],
])(
  'OBJ-15 AK1, WRK-04 AK2: with %s should not offer it',
  (_, objectsOf, { keeps = false, hidden = false }: { keeps?: boolean; hidden?: boolean }) => {
    keepsInfo = keeps;
    isHidden = hidden;

    open(objectsOf());

    expect(actions.offered.value.has('info')).toBe(false);
  },
);

it('WRK-14 AK2: with the contents to be cleared should ask first', () => {
  const [one, other] = [note({}, 'Bread'), note()];
  open([one, other]);

  actions.act('clear_contents');

  expect(askToClear).toHaveBeenCalledWith([one.id, other.id]);
  expect(performed()).toEqual([]);
});

it('WRK-14 AK2: with a round running should not offer to clear contents', () => {
  mayClear = false;
  open([note({}, 'Bread')]);

  expect(actions.offered.value.has('clear_contents')).toBe(false);
});

it('WRK-13 AK4: with hidden contents should offer neither to protect nor to move', () => {
  mayProtect = true;
  open([boardObject('frame', { isVeiled: true }, { id: newId() })]);

  for (const action of ['protect', 'unprotect', 'lock', 'unlock', 'cut'] as const) {
    expect(actions.offered.value.has(action)).toBe(false);
  }
});

it('ZFL-09 AK2: with a protected note and no full access should only offer what changes nothing', () => {
  open([note({ protected: true })]);

  expect([...actions.offered.value].toSorted()).toEqual([
    'copy',
    'copy_link',
    'copy_style',
    'duplicate',
    'paste',
    'report',
    'select_similar',
  ]);
});

/** What the clipboard of the browser hands out for the menu. */
function clipboardItem(parts: Record<string, string>): object {
  return {
    types: Object.keys(parts),
    getType: (type: string) => Promise.resolve(new Blob([parts[type] ?? ''], { type })),
  };
}

it('ZFL-16 AK2: with objects pasted from the menu should put them on the board', async () => {
  open([], 0);
  const copied = note({ x: 1000, y: 1000 }, 'Ladder');
  clipboard.read.mockResolvedValue([
    clipboardItem({ 'text/html': clipHtml({ board: ownBoard, objects: [copied] }) }),
  ]);

  actions.act('paste');

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  expect(performed()[0]).toMatchObject({ op: 'create', props: { x: -100, y: -100 } });
});

it('ZFL-16 AK2: with text of another program pasted from the menu should pass it on', async () => {
  open([], 0);
  clipboard.read.mockResolvedValue([clipboardItem({ 'text/plain': 'Bring a ladder' })]);

  actions.act('paste');

  await vi.waitFor(() => {
    expect(pasteText).toHaveBeenCalledExactlyOnceWith('Bring a ladder', { x: 0, y: 0 });
  });
});

it('OBJ-07: with a picture pasted from the menu should take it as a file', async () => {
  open([], 0);
  clipboard.read.mockResolvedValue([clipboardItem({ 'image/png': 'x' })]);

  actions.act('paste');

  await vi.waitFor(() => {
    expect(pasteFiles).toHaveBeenCalledOnce();
  });
  expect(pasteFiles.mock.calls[0]?.[0][0]).toMatchObject({ type: 'image/png' });
});

it('with a clipboard that may not be read should say so', async () => {
  open([], 0);
  clipboard.read.mockRejectedValue(new Error('denied'));

  actions.act('paste');

  await vi.waitFor(() => {
    expect(clipboardRefused).toHaveBeenCalledOnce();
  });
});

it('ZFL-16 AK4: with copy chosen in the menu should fill the clipboard and keep the objects', async () => {
  open([note({}, 'Ladder')]);

  actions.act('copy');

  await vi.waitFor(() => {
    expect(clipboard.write).toHaveBeenCalledOnce();
  });
  expect(engine.run).not.toHaveBeenCalled();
});

it('ZFL-04 AK5: with "select similar" should find the notes of the same colour', () => {
  const [mint, alike, sky] = [
    note({ color: 'mint' }),
    note({ color: 'mint' }),
    note({ color: 'sky' }),
  ];
  open([mint, alike, sky], 1);

  actions.act('select_similar');

  const [ids] = engine.select.mock.calls[0] ?? [];
  expect([...(ids ?? [])].toSorted()).toEqual([mint.id, alike.id].toSorted());
});

it('ZFL-06 AK3: with "size and position" chosen should ask for the numbers', () => {
  open([note()]);

  actions.act('measures');

  expect(showMeasures).toHaveBeenCalledTimes(1);
});

it('ZFL-08 AK5: with "arrange as a grid" chosen should show it before anything changes', () => {
  open([note(), note({ x: 300 }), note({ x: 600 })]);

  actions.act('grid');

  expect(showGrid).toHaveBeenCalledTimes(1);
  expect(perform).not.toHaveBeenCalled();
});

it('WRK-05 AK3: with own hidden notes selected should offer nothing others would hear of', () => {
  isHidden = true;
  open([boardObject('note', {}, { id: 'one' }), boardObject('note', {}, { id: 'two' })]);
  const several = actions.offered.value;
  open([boardObject('note', {}, { id: 'one' })]);
  const single = actions.offered.value;

  expect(several.has('stack')).toBe(false);
  expect([single.has('copy_link'), single.has('report'), single.has('convert_shape')]).toEqual([
    false,
    false,
    false,
  ]);
  expect(single.has('cut')).toBe(true);
});

it('ZFL-16 AK1: with a copy moved and copied again should repeat the distance', async () => {
  const original = note({ x: 100, y: 50 }, 'Ladder');
  open([original]);
  actions.act('duplicate');
  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const copy = note({ x: 400, y: 50 }, 'Ladder');
  const moved = { ...copy, id: performed()[0]?.object ?? copy.id };
  objects.set(moved.id, moved);
  select([moved]);

  actions.act('duplicate');

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledTimes(2);
  });
  const [again] = perform.mock.lastCall?.[0] ?? [];
  expect(again).toMatchObject({ op: 'create', props: { x: 700, y: 50 } });
});

it('ZUG-10: with the right to edit taken away before the copy is made should change nothing', async () => {
  open([note()]);

  const copying = actions.duplicate(selected.value, { x: 20, y: 20 });
  mayEdit.value = false;
  await copying;

  expect(perform).not.toHaveBeenCalled();
});

it('ZFL-16 AK2: with only a frame copied should bring along what it holds', () => {
  const frame = boardObject('frame', { width: 800, height: 600 }, { id: newId() });
  const inside = note({ x: 20, y: 20, parent: frame.id }, 'Ladder');
  open([frame, inside], 1);

  const { parts } = clipboardEvent('copy', canvas);

  expect(parts.get('text/plain')).toContain('Ladder');
});

it('ZFL-16 AK2: with a connector and its ends pasted should connect the copies', async () => {
  open([], 0);
  const [from, to] = [note({ x: 0 }, 'From'), note({ x: 400 }, 'To')];
  const end = (object: Id) => ({ object, anchor: null, x: 0, y: 0 });
  const line = boardObject('connector', { start: end(from.id), end: end(to.id) }, { id: newId() });

  clipboardEvent('paste', canvas, {
    'text/html': clipHtml({ board: ownBoard, objects: [line, from, to] }),
  });

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const created = performed().flatMap((each) => (each.op === 'create' ? [each] : []));
  const notes = created.filter(({ kind }) => kind === 'note').map(({ object }) => object);
  const connector = created.find(({ kind }) => kind === 'connector');
  expect(notes).toHaveLength(2);
  expect(notes).not.toContain(from.id);
  expect(connector?.props).toMatchObject({
    start: { object: notes[0] },
    end: { object: notes[1] },
  });
});

it('ZFL-16 AK2: with the same objects pasted again should not lie exactly over the first', async () => {
  const there = note({ x: -100, y: -100 }, 'Ladder');
  open([there], 0);

  clipboardEvent('paste', canvas, {
    'text/html': clipHtml({ board: ownBoard, objects: [there] }),
  });

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  expect(performed()[0]).toMatchObject({ op: 'create', props: { x: -80, y: -80 } });
});

it('with nothing but spaces pasted should add nothing', () => {
  open([], 0);

  clipboardEvent('paste', canvas, { 'text/plain': ' \n ' });

  expect(pasteText).not.toHaveBeenCalled();
});

it('with no place on the board yet should paste neither text nor objects', async () => {
  open([], 0);
  shown.value = null;
  const clip = { board: ownBoard, objects: [note({}, 'Ladder')] };

  clipboardEvent('paste', canvas, { 'text/plain': 'Ladder' });
  clipboardEvent('paste', canvas, { 'text/html': clipHtml(clip) });
  await vi.dynamicImportSettled();

  expect(pasteText).not.toHaveBeenCalled();
  expect(perform).not.toHaveBeenCalled();
});

it('NOT-10 AK1: with notes stacked should put them into a new stack and select it', () => {
  const notes = [note({ x: 0 }), note({ x: 300 })];
  open(notes);

  actions.act('stack');

  const [created, ...moved] = performed();
  expect(created).toMatchObject({ op: 'create', kind: 'stack' });
  expect(moved).toHaveLength(2);
  expect(moved.every((each) => each.op === 'set' && each.props.parent === created?.object)).toBe(
    true,
  );
  expect(perform.mock.calls[0]?.[1]).toEqual([created?.object]);
});

it('NOT-04 AK5: with several notes agreed on one size should be able to give that up again', () => {
  const [limited, free] = [note({ fontSizeLimit: 24 }), note()];
  open([limited, free]);

  actions.act('even_sizes');
  actions.act('free_sizes');

  expect(engine.run).toHaveBeenCalledExactlyOnceWith({ type: 'even_font_sizes' });
  expect(performed()).toEqual([{ op: 'set', object: limited.id, props: { fontSizeLimit: null } }]);
});

it.each(['convert_shape', 'convert_note'] as const)(
  'OBJ-09 AK1: with "%s" chosen should change the kind and keep the text',
  (action) => {
    const from = action === 'convert_shape' ? 'note' : 'shape';
    open([boardObject(from, {}, { id: newId(), text: 'Ladder' })]);

    actions.act(action);

    const wanted = action === 'convert_shape' ? 'shape' : 'note';
    expect(JSON.stringify(performed())).toContain(`"${wanted}"`);
    expect(engine.run).not.toHaveBeenCalled();
  },
);

it('OBJ-04: with equal ends should show that turning the connector round changes nothing', () => {
  const connector = (props: object) => boardObject('connector', props, { id: newId() });
  open([connector({ startTip: 'none', endTip: 'arrow' })]);
  const different = [...actions.idle.value];
  open([connector({ startTip: 'arrow', endTip: 'arrow' })]);

  const equal = [...actions.idle.value];

  expect([different, equal]).toEqual([[], ['reverse']]);
});

it('with the board closed meanwhile should do nothing', async () => {
  open([note(), note({ x: 300 })]);
  isBoardThere = false;

  for (const action of ['select_similar', 'duplicate', 'stack', 'free_sizes', 'to_top'] as const) {
    actions.act(action);
  }
  await vi.dynamicImportSettled();

  expect(perform).not.toHaveBeenCalled();
  expect(engine.run).not.toHaveBeenCalled();
  expect(engine.select).not.toHaveBeenCalled();
});

it('ZFL-16 AK2: with a connector copied without what it connects should end at the same places', () => {
  const [from, to] = [note({ x: 0 }), note({ x: 600 })];
  const end = (object: Id) => ({ object, anchor: null, x: 0, y: 0 });
  const line = boardObject('connector', { start: end(from.id), end: end(to.id) }, { id: newId() });
  open([line, from, to], 1);

  const { parts } = clipboardEvent('copy', canvas);

  const [copy] = readClip(parts.get('text/html') ?? '')?.objects ?? [];
  const ends = copy?.kind === 'connector' ? [copy.props.start, copy.props.end] : [];
  expect(ends.map(({ object }) => object)).toEqual([null, null]);
  expect(Number(ends[1]?.x) - Number(ends[0]?.x)).toBeGreaterThan(300);
});
