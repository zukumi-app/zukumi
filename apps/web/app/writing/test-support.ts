import type { WritingSession, TextFrame } from '@zukumi/engine';
import { emptyTextField, plainText, type BoardObject, type Id, type RichText } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { vi, type Mocked } from 'vitest';
import * as Y from 'yjs';
import { boardObject, FakeEngine } from '../board/test-support';
import type { BoardSession } from '../connection/board-session';
import { newId, noteProps, openTab, pass, TestServer } from '../connection/test-support';
import { isTextFixed } from '../selection/fixed';
import { typing } from './shared-text';
import type { TextField, TextFormat } from './text-field';
import { textTools } from './text-tools';
import type { FieldHost, OpenField } from './writing-contract';
import { WritingDesk, type WritingStart } from './writing-desk';

export const noText: RichText = { type: 'doc', content: [] };

/** New for every test. An import always shows the current one. */
export let server: TestServer;
export let session: BoardSession;
export let engine: FakeEngine;
export let desk: WritingDesk;
export let field: Parameters<OpenField>[0] & { isComposing: boolean; isOpen: boolean };

/** What a test can change about the world around the desk. */
export const surroundings = { measuredWidth: 100, isHidingNotes: false };

export const focused = vi.fn<() => void>();
export const placed = vi.fn<() => void>();
export const stepped = vi.fn<() => void>();
export const typedIn = vi.fn<() => void>();
export const inserted = vi.fn<() => void>();
export const written = vi.fn<() => void>();
export const begunWith = vi.fn<() => void>();
export const interrupted = vi.fn<() => void>();
export const changed = vi.fn<() => void>();
export const endWriting = vi.fn<() => void>();
export const startWriting = vi.fn<() => void>();
export const added = vi.fn<() => void>();
export const commanded = vi.fn<() => void>();
export const formatted = vi.fn<() => void>();
export const asked = vi.fn<() => void>();
export const checked = vi.fn<() => void>();
export const full = vi.fn<() => void>();

/** What the canvas tells the field, with some other values. */
export function frameOf(change: Partial<TextFrame> = {}): TextFrame {
  return {
    ...{ matrix: [1, 0, 0, 1, 0, 0], width: 100, height: 100, offsetTop: 0, measuredWidth: 100 },
    ...{
      isCode: false,
      fontSize: 20,
      lineHeight: 26,
      color: 'black',
      language: 'en',
      lines: [],
      overflows: false,
    },
    inks: {
      ...{ ink: 'black', brick: 'black', amber: 'black', green: 'black' },
      ...{ petrol: 'black', blue: 'black', violet: 'black', grey: 'black' },
    },
    ...change,
  };
}

function frameNow(): TextFrame {
  return frameOf({ measuredWidth: surroundings.measuredWidth });
}

function writingOnCanvas(): WritingSession {
  return {
    get frame() {
      return frameNow();
    },
    isPlaced: true,
    setContent: frameNow,
    onFrame: () => () => undefined,
    start: startWriting,
    end: endWriting,
  };
}

/** Stands in for the field of the page and records what the desk asks of it. */
const openField: OpenField = (options): TextField => {
  const opened = { ...options, isComposing: false, isOpen: true };
  field = opened;
  return {
    get isComposing() {
      return opened.isComposing;
    },
    focus: focused,
    place: placed,
    press: stepped,
    type: typedIn,
    beginWith: begunWith,
    refocus: vi.fn<() => void>(),
    write: written,
    insert: inserted,
    run: commanded,
    destroy: () => {
      opened.isOpen = false;
    },
  };
};

/** What the field tells about a bold text. */
export const format: TextFormat = {
  look: {
    switches: ['bold'],
    color: null,
    share: null,
    link: null,
    list: null,
    direction: null,
    asksForDirection: false,
  },
  tools: textTools,
  textSize: 20,
  marked: null,
};

/** Somewhere else on the page. */
export const hostOf = (
  more: Partial<Pick<FieldHost, 'next' | 'left'>> = {},
): Mocked<FieldHost> => ({
  openField: vi.fn(openField),
  next: vi.fn<() => void>(more.next),
  left: vi.fn<() => void>(more.left),
  linkAsked: vi.fn<(current: string | null) => void>(),
});

/** A desk on an empty board that is connected. Belongs before each test, returns how to clean up. */
export async function prepareDesk(): Promise<() => void> {
  vi.useFakeTimers();
  vi.clearAllMocks();
  surroundings.measuredWidth = 100;
  surroundings.isHidingNotes = false;
  server = new TestServer();
  const tab = await openTab(server);
  session = tab.session;
  await pass();
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.beginWriting.mockImplementation(writingOnCanvas);
  desk = new WritingDesk({
    engine,
    session,
    isFixed: (object) => isTextFixed(object, false),
    staysEmpty: () => surroundings.isHidingNotes,
    openField,
    labelFor: () => 'Note',
    changed,
    interrupted,
    formatted,
    asked,
    checked,
    full,
    added,
  });
  tab.events.changed.mockImplementation((ids) => {
    desk.boardChanged(ids);
  });
  return () => {
    vi.useRealTimers();
  };
}

function firstParagraph(): Y.XmlElement {
  const paragraph = field.document.fragment.get(0);
  if (!(paragraph instanceof Y.XmlElement)) throw new Error('The field has no paragraph');
  return paragraph;
}

export function type(text: string): void {
  field.document.fragment.doc?.transact(() => {
    const paragraph = firstParagraph();
    const node = paragraph.get(0);
    if (node instanceof Y.XmlText) node.insert(node.length, text);
    else paragraph.insert(0, [new Y.XmlText(text)]);
  }, typing);
}

export function removeLast(count: number): void {
  field.document.fragment.doc?.transact(() => {
    const node = firstParagraph().get(0);
    if (!(node instanceof Y.XmlText)) throw new Error('The paragraph has no text');
    node.delete(node.length - count, count);
  }, typing);
}

export function erase(): void {
  field.document.fragment.doc?.transact(() => {
    const paragraph = firstParagraph();
    paragraph.delete(0, paragraph.length);
  }, typing);
}

/** The object as the person sees it. */
export function onBoard(id: Id): BoardObject {
  const object = session.view.get(id);
  if (object === undefined) throw new Error(`Nothing on the board with the id ${id}`);
  return object;
}

export function createNote(): BoardObject {
  const object = newId();
  session.perform({ operations: [{ op: 'create', object, kind: 'note', props: noteProps() }] });
  return onBoard(object);
}

export function open(
  object: BoardObject,
  more: Partial<
    Pick<WritingStart, 'isDraft' | 'isInvitation' | 'isWaiting' | 'keepsFocus' | 'host'>
  > = {},
): void {
  desk.begin({ object, field: 'text', isDraft: false, caret: 'end', ...more });
}

export const savedText = (id: Id, name = 'text'): string => {
  const content = server.board.state.objects.get(id)?.texts[name]?.content;
  return content === undefined ? '' : plainText(content);
};
export const draftNote = (): BoardObject => boardObject('note', { author: null }, { id: newId() });

export const richText = (text: string): RichText => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
/** Without the letters that only fill a text up to its limit. */
export const endsOfKept = (): string[] =>
  session.state.keptTexts.map(({ content }) => plainText(content).replace(/^[xz]+/, ''));

export function replaceText(by: BoardSession, object: Id, text: string): void {
  const current = by.view.get(object)?.texts['text'] ?? emptyTextField(object);
  const { generation } = current;
  const content = richText(text);
  const update = textUpdateFrom(content, current);
  by.perform({
    operations: [{ op: 'text', object, field: 'text', generation, update }],
    texts: [{ object, field: 'text', content }],
  });
}
