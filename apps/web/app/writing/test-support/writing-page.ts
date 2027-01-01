import type { EngineState } from '@zukumi/engine';
import type { BoardObject, Id } from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import { vi, type Mocked } from 'vitest';
import {
  computed,
  effectScope,
  nextTick,
  shallowRef,
  type EffectScope,
  type ShallowRef,
} from 'vue';
import { boardObject, FakeEngine, runIn } from '../../board/test-support';
import { newId } from '../../connection/test-support';
import type { CarriedField } from '../../first-sentence/carried';
import type { EarlyKeys } from '../../keyboard/early-keys';
import { FakeKey } from '../../keyboard/test-support/fake-key';
import type { AskAgain } from '../../loading/retry';
import type { BegunText } from '../begun-texts';
import type { StartedText, StartFieldOptions } from '../start-field';
import { useWriting } from '../use-writing';
import type { WrittenSession } from '../writing-contract';
import { WritingDesk, type WritingStart } from '../writing-desk';
import { templatesFrom } from '../../toolbar/templates';

/** What somebody has typed before the full field was there, `null` in the middle of a character. */
export const typed = shallowRef<StartedText | null>(null);

/** What a test can change about the page. */
interface Changing {
  /** What somebody has pressed between leaving that text and the full field. */
  pressed: KeyboardEvent[];
  /** Whether the first field still has the focus. */
  hasFocus: boolean;
  /** What a reload has left. */
  begun: readonly BegunText[];
  whenSafe: () => Promise<void>;
  isHidingNotes: boolean;
  /** The field somebody has come with from the overview. */
  carried: CarriedField | null;
  /** The object of the open field and whether someone writes in it. */
  opened: { object: Id | null; isWriting: boolean };
}

export const now: Changing = {
  pressed: [],
  hasFocus: true,
  begun: [],
  whenSafe: () => Promise.resolve(),
  isHidingNotes: false,
  carried: null,
  opened: { object: null, isWriting: false },
};

export const startOptions: StartFieldOptions[] = [];

export const closed = vi.fn<() => void>();

export const focused = vi.fn<() => void>();

const templates = templatesFrom(completePreferences().toolDefaults);

let scope: EffectScope;

export let engine: FakeEngine;

export let objects: Map<Id, BoardObject>;

export let session: { isUntouched: boolean };

export let engineState: ShallowRef<EngineState | null>;

export let mayEdit: ReturnType<typeof shallowRef<boolean>>;

export let continuesChosen: ReturnType<typeof shallowRef<boolean>>;

export let writing: ReturnType<typeof useWriting>;

export let note: BoardObject;

/** What the tool for notes creates: neither place nor author. */
export const look = { format: 'normal', scale: 1, color: 'straw' } as const;

export const begin = vi.fn<(start: WritingStart) => void>();

export const end = vi.fn();

export const resume = vi.fn<() => void>();

export const interrupt = vi.fn<() => void>();

export const adopt = vi.fn<(text: StartedText) => void>();

const askAgain = vi.fn<AskAgain>();

export const writeBegun = vi.fn<(texts: readonly BegunText[]) => void>();

export const keepText = vi.fn();

const startedText = (text: string): StartedText => ({
  ...{ text, anchor: text.length, head: text.length, held: [] },
});
const nothing = startedText('');

export const hello = startedText('Hello');

export const invited = vi.fn<() => void>();

/** Pressed while the board was loading. */
export let earlyKeys: Mocked<EarlyKeys>;

export const beginBeside = vi.fn<() => void>();

export const divertedFromEmpty = vi.fn<() => void>();

/** Somebody has pressed these keys while the board was loading. */
export function pressEarly(text: string): void {
  earlyKeys = { ...earlyKeys, text };
}

/** The desk itself has tests of its own. */
function replaceDesk(): void {
  const { prototype } = WritingDesk;
  vi.spyOn(prototype, 'begin').mockImplementation((start: WritingStart) => {
    now.opened = { object: start.object.id, isWriting: start.isWaiting !== true };
    begin(start);
  });
  vi.spyOn(prototype, 'end').mockImplementation(() => {
    now.opened = { object: null, isWriting: false };
    end();
  });
  vi.spyOn(prototype, 'adopt').mockImplementation(adopt);
  vi.spyOn(prototype, 'beginBeside').mockImplementation(beginBeside);
  vi.spyOn(prototype, 'resume').mockImplementation(resume);
  vi.spyOn(prototype, 'interrupt').mockImplementation(interrupt);
  vi.spyOn(prototype, 'boardChanged').mockImplementation(() => undefined);
  vi.spyOn(prototype, 'object', 'get').mockImplementation(() => now.opened.object);
  vi.spyOn(prototype, 'isWriting', 'get').mockImplementation(() => now.opened.isWriting);
}

function openWriting(): ReturnType<typeof useWriting> {
  return runIn(scope, () =>
    useWriting({
      parent: shallowRef(document.createElement('div')),
      begun: { read: () => now.begun, write: writeBegun },
      earlyKeys: {
        get text() {
          return earlyKeys.text;
        },
        replay: () => earlyKeys.replay(),
        clear: () => {
          earlyKeys.clear();
        },
        close: () => {
          earlyKeys.close();
        },
      },
      takeCarried: () => now.carried,
      engineState,
      mayEdit: computed(() => mayEdit.value === true),
      continuesChosen: computed(() => continuesChosen.value === true),
      templates: () => ({ ...templates, note: { kind: 'note', props: look } }),
      nameOf: () => 'Note',
      isFixed: ({ props }) => props.locked,
      staysEmpty: () => now.isHidingNotes,
      divertedFromEmpty,
      invited,
      interrupted: vi.fn<() => void>(),
      asked: vi.fn<() => void>(),
      checked: vi.fn<() => void>(),
      full: vi.fn<() => void>(),
      added: vi.fn<() => void>(),
      askAgain,
    }),
  );
}

export function prepareWriting(): void {
  vi.stubGlobal('KeyboardEvent', FakeKey);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('document', {
    ...{ activeElement: null, body: {}, querySelector: () => null },
    createElement: () => ({}),
  });
  now.opened = { object: null, isWriting: false };
  now.begun = [];
  now.whenSafe = () => Promise.resolve();
  earlyKeys = {
    text: '',
    replay: vi.fn<EarlyKeys['replay']>(() => Promise.resolve()),
    clear: vi.fn<EarlyKeys['clear']>(),
    close: vi.fn<EarlyKeys['close']>(),
  };
  typed.value = nothing;
  now.pressed = [];
  now.hasFocus = true;
  startOptions.length = 0;
  now.isHidingNotes = false;
  now.carried = null;
  replaceDesk();
  note = boardObject('note', {}, { id: newId() });
  objects = new Map([[note.id, note]]);
  session = { isUntouched: false };
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.freePlace.mockReturnValue({ x: 10, y: 20 });
  engineState = shallowRef<EngineState | null>(engine.state);
  mayEdit = shallowRef(true);
  continuesChosen = shallowRef(true);
  scope = effectScope();
  writing = openWriting();
}

export function endWriting(): void {
  scope.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
}

export function prepare(): Promise<void> {
  const view = {
    ids: () => objects.keys(),
    get: (id: Id) => objects.get(id),
    get size() {
      return objects.size;
    },
  };
  const unused = (): void => undefined;
  const board = {
    ...session,
    ...{ applyText: unused, forgetText: unused, markUnsent: unused, perform: unused },
    ...{ showPresence: unused, state: { keptTexts: [] } },
    ...{ undo: () => null, redo: () => null, textTools: vi.fn<WrittenSession['textTools']>() },
    view,
    keepText,
    whenSafe: () => now.whenSafe(),
  };
  return writing.prepare({ engine, session: board });
}

export async function choose(...selection: Id[]): Promise<void> {
  engineState.value = { ...engine.state, selection, selectedBy: 'pointer' };
  await nextTick();
}

const captionId = newId();

export const captionField = `caption/${captionId}`;

export const captionPlace = { [`captions/${captionId}`]: { at: 0.25, offset: 0 } };
