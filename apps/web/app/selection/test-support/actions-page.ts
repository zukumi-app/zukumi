import type { EngineState } from '@zukumi/engine';
import type { BoardObject, Id, Operation, ObjectOf, PropsByKind } from '@zukumi/model';
import { vi } from 'vitest';
import { computed, createRenderer, shallowRef, type App } from 'vue';
import type { Desk } from '../../board/desk';
import { boardObject, FakeEngine, emptyPage } from '../../board/test-support';
import { newId } from '../../connection/test-support';
import type { HidingAction } from '../../withheld/offered-hiding';
import { usePointerPlace } from '../pointer-place';
import type { ActionSurroundings } from '../action-surroundings';
import { useObjectActions } from '../use-object-actions';
import { surroundingsOf } from '../test-support';
import { FakeElement } from './fake-element';

export { FakeElement };

export const canvas = new FakeElement();

export const clipboard = { read: vi.fn(), write: vi.fn() };

export const perform = vi.fn<Desk['perform']>();

export const prepare = vi.fn<Desk['prepare']>();

export const showGrid = vi.fn<() => void>();

export const showMeasures = vi.fn<() => void>();

export const pasteText = vi.fn<() => void>();

export const [ownBoard, otherBoard] = [newId(), newId()];

export const bringPictures = vi.fn<ActionSurroundings['bringPictures']>();

export const pasteFiles = vi.fn<ActionSurroundings['pasteFiles']>();

export const clipboardRefused = vi.fn<() => void>();

export const copyLink = vi.fn<() => void>();

export const report = vi.fn<() => void>();

export const remove = vi.fn<() => void>();

export const askToHide = vi.fn<() => void>();

export const askToClear = vi.fn<() => void>();

export const askWhoTakesCare = vi.fn<() => void>();

export const showInfo = vi.fn<() => void>();

/** What the person has asked the page for. */
const asked = {
  ...{ showGrid, showMeasures, bringPictures, pasteText, pasteFiles, clipboardRefused },
  ...{ copyLink, report, showInfo, askWhoTakesCare, askToHide, askToClear, remove },
};

export let app: App;

export let page: EventTarget & { body: object; activeElement: object | null };

export let objects: Map<Id, BoardObject>;

export let engine: FakeEngine;

export let mayEdit: { value: boolean };

export let actions: ReturnType<typeof useObjectActions>;

export const selected = shallowRef<BoardObject[]>([]);

export const shown = shallowRef<EngineState | null>(null);

/** What a test can change about the page. */
interface Changing {
  isBoardThere: boolean;
  mayProtect: boolean;
  isHidden: boolean;
  hidesNotes: boolean;
  hiding: HidingAction | null;
  mayClear: boolean;
  own: Id | null;
  isAssigning: boolean;
  keepsInfo: boolean;
  /** The round that keeps the name from what is made now. */
  unnamedBy: Id | undefined;
}

export const now: Changing = {
  isBoardThere: true,
  mayProtect: false,
  isHidden: false,
  hidesNotes: false,
  hiding: null,
  mayClear: true,
  own: null,
  isAssigning: true,
  keepsInfo: false,
  unnamedBy: undefined,
};

export function preparePage(): void {
  now.mayProtect = false;
  now.isHidden = false;
  now.hidesNotes = false;
  now.hiding = null;
  now.mayClear = true;
  now.own = 'mira';
  now.isAssigning = true;
  now.keepsInfo = false;
  now.unnamedBy = undefined;
  now.isBoardThere = true;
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
}

export function leavePage(): void {
  app.unmount();
  vi.unstubAllGlobals();
}

/** Read anew for each board, as nothing here tells of a change. */
const allowed = (): Partial<ActionSurroundings> => ({
  mayProtect: computed(() => now.mayProtect),
  isHidden: () => now.isHidden,
  hidesNotes: () => now.hidesNotes,
  hiding: computed(() => now.hiding),
  own: computed(() => now.own),
  isAssigning: computed(() => now.isAssigning),
  keepsInfo: computed(() => now.keepsInfo),
  mayClear: computed(() => now.mayClear),
});

/** Opens a board on which the first objects are selected. */
export function open(all: BoardObject[], selectedCount = all.length): void {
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
  prepare.mockImplementation((work) => work);
  const desk = {
    ...{ engine, session: { view }, perform, prepare },
    get unnamedBy(): Id | undefined {
      return now.unnamedBy;
    },
  };
  selected.value = all.slice(0, selectedCount);
  shown.value = engine.state;
  const canEdit = shallowRef(true);
  mayEdit = canEdit;
  const { createApp } = createRenderer(emptyPage);
  app = createApp({
    setup() {
      const host = shallowRef(canvas);
      const placeToPaste = usePointerPlace(host, shown).current;
      actions = useObjectActions(
        surroundingsOf({
          ...{
            desk: () => (now.isBoardThere ? desk : null),
            host,
            engineState: shown,
            placeToPaste,
          },
          ...{ selected: computed(() => selected.value), board: ownBoard },
          mayEdit: computed(() => canEdit.value),
          ...asked,
          ...allowed(),
        }),
      );
      return () => null;
    },
  });
  app.mount({});
}

export function select(wanted: BoardObject[]): void {
  selected.value = wanted;
}

export const note = (props: Partial<PropsByKind['note']> = {}, text = ''): ObjectOf<'note'> =>
  boardObject('note', props, { id: newId(), text });

export const performed = (): readonly Operation[] => perform.mock.calls.flatMap(([all]) => all);

/** The target of these events says where text was selected last, only the focus counts. */
export function clipboardEvent(
  type: 'copy' | 'cut' | 'paste',
  focused: object,
  data = {},
  files: readonly Blob[] = [],
): { readonly event: Event; readonly parts: Map<string, string> } {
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

export const large = { width: 200, height: 200 };

export const picture = new Blob(['x'], { type: 'image/png' });

/** What the clipboard of the browser hands out for the menu. */
export function clipboardItem(parts: Record<string, string>): object {
  return {
    types: Object.keys(parts),
    getType: (type: string) => Promise.resolve(new Blob([parts[type] ?? ''], { type })),
  };
}
