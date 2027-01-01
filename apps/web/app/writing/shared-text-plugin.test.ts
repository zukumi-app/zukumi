import { emptyTextField, inkColors, type RichText, type TextField } from '@zukumi/model';
import { textUpdateFrom, yjsTextMerger } from '@zukumi/model/text';
import { Slice } from 'prosemirror-model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { beforeEach, expect, it, vi } from 'vitest';
import { contentOf, docFrom, editorMark, plainContent } from './editor-schema';
import { followShared, sharedTextPlugin } from './shared-text-plugin';
import { commanded, splitLine, switches, type TextCommand } from './text-commands';
import { WritingDocument } from './writing-document';

const empty = emptyTextField('00000000-0000-4000-8000-000000000001');

/** The state of an editor with the real plugin. Only the page around it is missing. */
class Writer {
  readonly document: WritingDocument;
  state: EditorState;
  /** Where the page shows the caret, if it knows more than the editor. */
  shownCaret: number | null = null;
  isFocused = true;
  readonly #update: (before: EditorState) => void;
  readonly destroy: () => void;

  constructor(field: TextField) {
    this.document = new WritingDocument(
      { object: 'note', field: 'text' },
      field,
      'phase',
      () => undefined,
    );
    const plugin = sharedTextPlugin(this.document.fragment);
    const doc = docFrom(this.document.content);
    this.state = EditorState.create({ doc, plugins: [plugin] });
    const stateNow = (): EditorState => this.state;
    const isFocused = (): boolean => this.isFocused;
    const view = {
      get hasFocus() {
        return isFocused();
      },
      shown: () => {
        const { shownCaret: caret } = this;
        return caret === null ? null : { anchor: caret, head: caret };
      },
      composing: false,
      get state() {
        return stateNow();
      },
      dispatch: (transaction: Transaction) => {
        this.dispatch(transaction);
      },
    };
    const { update, destroy } = followShared(this.document.fragment, view);
    this.#update = update;
    this.destroy = destroy;
    this.dispatch(this.state.tr.setSelection(TextSelection.atEnd(this.state.doc)));
  }

  get text(): string {
    return this.state.doc.textBetween(0, this.state.doc.content.size, '\n');
  }

  dispatch(transaction: Transaction): void {
    const before = this.state;
    this.state = before.apply(transaction);
    this.#update(before);
  }

  select(anchor: number, head = anchor): void {
    this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, anchor, head)));
  }

  type(text: string): void {
    this.dispatch(this.state.tr.insertText(text));
  }

  /** Does something to the marked text, or to what comes next. */
  run(...commands: TextCommand[]): void {
    for (const command of commands) {
      const transaction = commanded(this.state, command);
      if (transaction !== null) this.dispatch(transaction);
    }
  }

  get content(): RichText {
    return contentOf(this.state.doc);
  }

  paste(text: string): void {
    const { content } = docFrom(plainContent(text));
    this.dispatch(this.state.tr.replaceSelection(new Slice(content, 1, 1)));
  }
}

function merged(field: TextField, update: string): TextField {
  const text = yjsTextMerger.begin().open(field);
  const refusal = text.add(update);
  const result = text.finish();
  if (refusal !== null || !result.ok) throw new Error('The text was refused');
  return result.field;
}

/** Everyone receives everything there is, in the order the server has put it. */
function exchange(...writers: Writer[]): void {
  saved.push(...writers.flatMap(({ document }) => document.takeUpdate() ?? []));
  for (const { document } of writers) document.receive({ ...field, tail: [...saved] });
}

let field: TextField;
let saved: string[];
let mira: Writer;
let aylin: Writer;

beforeEach(() => {
  saved = [];
  const content = {
    type: 'doc' as const,
    content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Hallo' }] }],
  };
  field = merged(empty, textUpdateFrom(content, empty));
  mira = new Writer(field);
  aylin = new Writer(field);
});

it('OBJ-01 AK4: with two people typing at the same place should keep their words together', () => {
  mira.type(' von');
  aylin.type(' und');
  exchange(mira, aylin);
  mira.type(' Mira');
  aylin.type(' Aylin');
  exchange(mira, aylin);

  expect(['Hallo von Mira und Aylin', 'Hallo und Aylin von Mira']).toContain(mira.text);
  expect(aylin.text).toBe(mira.text);
});

it('OBJ-01 AK4: with a change of someone else should show it and leave the caret where it was', () => {
  mira.select(3);
  aylin.select(1);
  aylin.type('Oh, ');

  exchange(mira, aylin);

  expect(mira.text).toBe('Oh, Hallo');
  expect(mira.state.selection.head).toBe(7);
});

it('OBJ-01 AK4: with the caret moved a moment ago should trust the page, not the editor', () => {
  mira.shownCaret = 1;
  aylin.type('!');

  exchange(mira, aylin);

  expect(mira.text).toBe('Hallo!');
  expect(mira.state.selection.head).toBe(1);
});

it('with the focus elsewhere should trust the editor', () => {
  mira.isFocused = false;
  mira.shownCaret = 1;
  mira.select(4);
  aylin.type('!');

  exchange(mira, aylin);

  expect(mira.state.selection.head).toBe(4);
});

it('with several words selected should keep them selected around a change inside', () => {
  mira.select(2, 5);
  aylin.select(3);
  aylin.type('xx');

  exchange(mira, aylin);

  expect(mira.text).toBe('Haxxllo');
  expect([mira.state.selection.anchor, mira.state.selection.head]).toEqual([2, 7]);
});

it('OBJ-01 AK4: with several lines pasted and one split should show the same to both', () => {
  mira.paste('\none\n\ntwo');
  aylin.select(3);
  const { tr, selection } = aylin.state;
  aylin.dispatch(tr.split(selection.from));

  exchange(mira, aylin);

  expect(mira.text).toBe('Ha\nllo\none\n\ntwo');
  expect(aylin.text).toBe(mira.text);
  expect(contentOf(mira.state.doc)).toEqual(mira.document.content);
});

it('ZFL-13 AK2: with undo should put the caret where the text has changed', () => {
  mira.type(' von Mira');
  mira.select(1);

  mira.document.inputs.undo();

  expect(mira.text).toBe('Hallo');
  expect(mira.state.selection.head).toBe(6);
});

it('with only the caret moved should not send anything', () => {
  mira.select(2);

  expect(mira.document.takeUpdate()).toBeNull();
});

it('with the field closed should no longer follow the text', () => {
  const dispatch = vi.spyOn(mira, 'dispatch');
  mira.destroy();
  aylin.type('!');

  exchange(mira, aylin);

  expect(dispatch).not.toHaveBeenCalled();
});

it('OBJ-01 AK4: with characters deleted after others have written ahead should delete the own ones', () => {
  mira.type(' von Mira');
  mira.dispatch(mira.state.tr.delete(mira.state.selection.head - 1, mira.state.selection.head));
  aylin.select(1);
  aylin.type('Oh, ');
  exchange(mira, aylin);

  mira.dispatch(mira.state.tr.delete(mira.state.selection.head - 1, mira.state.selection.head));
  exchange(mira, aylin);

  expect(mira.text).toBe('Oh, Hallo von Mi');
  expect(aylin.text).toBe(mira.text);
});

it('OBJ-01 AK3: with overlapping links and colours of two people should show both to both', () => {
  mira.select(1, 4);
  mira.run({ type: 'link', href: 'https://example.org' });
  aylin.select(3, 6);
  aylin.run({ type: 'color', color: 'blue' });

  exchange(mira, aylin);

  const link = { type: 'link', attrs: { href: 'https://example.org' } };
  const color = { type: 'color', attrs: { color: 'blue' } };
  expect(mira.content.content[0]?.content).toEqual([
    { type: 'text', text: 'Ha', marks: [link] },
    { type: 'text', text: 'l', marks: [color, link] },
    { type: 'text', text: 'lo', marks: [color] },
  ]);
  expect(aylin.content).toEqual(mira.content);
});

it('OBJ-01 AK4: with a list made while someone else splits the line should keep every character', () => {
  mira.run({ type: 'list', list: 'bullet' });
  aylin.select(3);
  aylin.dispatch(splitLine(aylin.state));

  exchange(mira, aylin);

  expect(mira.text).toBe('Ha\nllo');
  expect(mira.content.content[0]?.attrs).toEqual({ list: 'bullet', level: 0 });
  expect(aylin.content).toEqual(mira.content);
});

it('OBJ-01 AK3: with text written beside bold text should only become bold if meant to', () => {
  mira.select(1, 6);
  mira.run({ type: 'bold' });
  mira.select(6);
  mira.dispatch(mira.state.tr.setStoredMarks([]));
  mira.type(' du');

  exchange(mira, aylin);

  expect(aylin.content.content[0]?.content).toEqual([
    { type: 'text', text: 'Hallo', marks: [{ type: 'bold' }] },
    { type: 'text', text: ' du' },
  ]);
});

it('OBJ-01 AK4: with a look chosen for the next character should keep it when others write', () => {
  mira.dispatch(mira.state.tr.setStoredMarks([editorMark({ type: 'bold' })]));
  aylin.select(1);
  aylin.type('Oh, ');

  exchange(mira, aylin);
  mira.type('!');

  expect(mira.content.content[0]?.content?.at(-1)).toEqual({
    type: 'text',
    text: '!',
    marks: [{ type: 'bold' }],
  });
});

it('ZFL-13 AK2: with undo should take back a look and a list, but nothing of others', () => {
  mira.run({ type: 'list', list: 'check' });
  mira.document.inputs.stopCapturing();
  mira.select(1, 6);
  mira.run({ type: 'bold' });
  aylin.type('!');
  exchange(mira, aylin);

  mira.document.inputs.undo();
  const withoutLook = mira.content;
  mira.document.inputs.undo();

  const words = [{ type: 'text', text: 'Hallo!' }];
  const attrs = { list: 'check', level: 0, checked: false };
  expect(withoutLook.content).toEqual([{ type: 'paragraph', attrs, content: words }]);
  expect(mira.content.content).toEqual([{ type: 'paragraph', content: words }]);
  expect(mira.document.content).toEqual(mira.content);
});

const lists = ['bullet', 'number', 'check'] as const;

/** Repeats the same sequence for the same start value. */
function choices(start: number): (count: number) => number {
  let value = start;
  return (count) => {
    value = (value * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((value / 2_147_483_648) * count);
  };
}

function act(writer: Writer, choose: (count: number) => number, letters: string): void {
  const { size } = writer.state.doc.content;
  const places = [choose(size), choose(size)].map(
    (at) => TextSelection.near(writer.state.doc.resolve(at)).head,
  );
  const [from = 1, to = from] = places.toSorted((a, b) => a - b);
  writer.select(from, choose(2) === 0 ? from : to);
  const actions = [
    () => {
      writer.type(letters[choose(letters.length)] ?? ' ');
    },
    () => {
      writer.dispatch(splitLine(writer.state));
    },
    () => {
      writer.dispatch(writer.state.tr.deleteSelection());
    },
    () => {
      writer.run({ type: switches[choose(4)] ?? 'bold' });
    },
    () => {
      writer.run({ type: 'color', color: [null, ...inkColors][choose(4)] ?? null });
    },
    () => {
      writer.run({ type: 'list', list: lists[choose(3)] ?? 'bullet' });
    },
    () => {
      writer.run({ type: (['indent', 'outdent', 'tick'] as const)[choose(3)] ?? 'tick' });
    },
    () => {
      writer.document.inputs.undo();
    },
  ];
  actions[choose(3) === 0 ? 0 : choose(actions.length)]?.();
}

it.each(Array.from({ length: 40 }, (_, index) => index + 1))(
  'OBJ-01 AK4: with two people writing, listing and marking at random should end equal, start %i',
  (start) => {
    const choose = choices(start * 7919);

    for (let step = 0; step < 60; step += 1) {
      act(mira, choose, 'abcd ');
      // Both can end equal and wrong, if the next change repairs what the last one has missed.
      expect(mira.document.content).toEqual(mira.content);
      if (choose(2) === 0) act(aylin, choose, 'KLMN ');
      expect(aylin.document.content).toEqual(aylin.content);
      if (choose(4) === 0) exchange(mira, aylin);
    }
    exchange(mira, aylin);

    expect(aylin.content).toEqual(mira.content);
    expect(mira.document.content).toEqual(mira.content);
    expect(aylin.document.content).toEqual(aylin.content);
    const update = saved.reduce((current, next) => merged(current, next), field);
    expect(update.content).toEqual(mira.content);
  },
);

it('OBJ-01 AK4: with someone writing right beside what is marked should leave that unmarked', () => {
  mira.select(2, 4);
  aylin.select(2);
  aylin.type('X');
  exchange(mira, aylin);
  aylin.select(5);
  aylin.type('Y');
  exchange(mira, aylin);

  const { from, to } = mira.state.selection;

  expect(mira.text).toBe('HXalYlo');
  expect(mira.state.doc.textBetween(from, to)).toBe('al');
});

it('OBJ-01 AK4: with a list ended while someone ticks it should begin the next one unticked for both', () => {
  mira.run({ type: 'list', list: 'check' });
  exchange(mira, aylin);
  mira.run({ type: 'list', list: 'check' });
  aylin.run({ type: 'tick' });
  exchange(mira, aylin);

  mira.run({ type: 'list', list: 'check' });
  exchange(mira, aylin);

  expect(mira.document.content).toEqual(mira.content);
  expect(aylin.content).toEqual(mira.content);
  expect(mira.content.content[0]?.attrs?.checked).toBe(false);
});

it('OBJ-01 AK4: with text replaced by a part of itself should keep the new one if someone deletes the old', () => {
  mira.paste('x\nc');
  exchange(mira, aylin);
  expect(mira.text).toBe('Hallox\nc');
  mira.select(6, 10);
  aylin.select(6, 7);
  aylin.dispatch(aylin.state.tr.deleteSelection());

  mira.paste('x');
  exchange(mira, aylin);

  expect(mira.text).toBe('Hallox');
  expect(aylin.text).toBe(mira.text);
});

it('ZFL-13 AK2: with undo among equal characters should put the caret where the change was', () => {
  mira.select(1);
  mira.type('H');

  mira.document.inputs.undo();
  mira.type('X');

  expect(mira.text).toBe('XHallo');
});

it.each([
  ['at once', false],
  ['one after the other', true],
])('ZFL-13 AK2: with a deletion of both taken back %s should lose nothing', (_, isKnown) => {
  for (const writer of [mira, aylin]) {
    writer.select(2, 5);
    writer.dispatch(writer.state.tr.deleteSelection());
  }
  exchange(mira, aylin);

  mira.document.inputs.undo();
  if (isKnown) exchange(mira, aylin);
  aylin.document.inputs.undo();
  exchange(mira, aylin);
  exchange(mira, aylin);

  // Nobody can tell what was restored from what was written anew, so it may stand there twice.
  expect(mira.text).toMatch(/^H(all)+o$/);
  expect(aylin.text).toBe(mira.text);
});

it('OBJ-01 AK4: with both writing the same where something was deleted should keep what both wrote', () => {
  mira.select(5, 6);
  mira.dispatch(mira.state.tr.deleteSelection());
  exchange(mira, aylin);
  aylin.select(5);

  mira.type('o');
  aylin.type('o');
  exchange(mira, aylin);
  exchange(mira, aylin);

  expect(mira.text).toBe('Halloo');
});

it('with a direction chosen by one and words written by another should show both to both', () => {
  mira.run({ type: 'direction', direction: 'rtl' });
  aylin.type(' مرحبا (14)');

  exchange(mira, aylin);

  const [line] = mira.content.content;
  expect(line).toEqual({
    type: 'paragraph',
    direction: 'rtl',
    content: [{ type: 'text', text: 'Hallo مرحبا (14)' }],
  });
  expect(aylin.content).toEqual(mira.content);

  aylin.run({ type: 'direction', direction: null });
  exchange(mira, aylin);

  expect(mira.content.content[0]?.direction).toBeUndefined();
});
