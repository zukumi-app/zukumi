import {
  cellField,
  columnsOf,
  plainText,
  rowsOf,
  tableOf,
  type BoardObject,
  type Id,
} from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { boardObject, calm, withTexts } from '../board/test-support';
import { clipHtml, readClip } from '../clipboard/board-clip';
import { newId } from '../connection/test-support';
import {
  FakeElement,
  canvas,
  clipboard,
  perform,
  prepare,
  pasteText,
  ownBoard,
  otherBoard,
  bringPictures,
  pasteFiles,
  clipboardRefused,
  remove,
  app,
  page,
  objects,
  mayEdit,
  actions,
  selected,
  shown,
  now,
  preparePage,
  leavePage,
  open,
  select,
  note,
  performed,
  clipboardEvent,
  large,
  picture,
} from './test-support/actions-page';

beforeEach(preparePage);

afterEach(leavePage);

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

it('with something else selected before the clipboard has the objects should delete nothing', async () => {
  const written = Promise.withResolvers<undefined>();
  clipboard.write.mockReturnValue(written.promise);
  const [first, second] = [note(), note()];
  open([first, second], 1);
  actions.act('cut');

  select([second]);
  written.resolve(undefined);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect(remove).not.toHaveBeenCalled();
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
    ({ isHidden: now.isHidden, hidesNotes: now.hidesNotes } = state);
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

it('ZFL-16 AK2: with hundreds of objects pasted should check them aside and take the place at once', async () => {
  open([], 0);
  const copied = Array.from({ length: 400 }, (_, x) => note({ x }, 'Ladder'));
  bringPictures.mockResolvedValue([]);
  const clip = { board: otherBoard, objects: copied };

  const { event } = clipboardEvent('paste', canvas, { 'text/html': clipHtml(clip) });

  expect(event.defaultPrevented).toBe(true);
  expect(bringPictures).not.toHaveBeenCalled();
  await vi.waitFor(() => {
    expect(bringPictures).toHaveBeenCalledExactlyOnceWith(clip);
  });
});

it('with something large that only looks like objects should paste its text', async () => {
  open([], 0);
  const html = `<p data-zukumi-objects="broken">${'Ladder '.repeat(50_000)}</p>`;

  clipboardEvent('paste', canvas, { 'text/plain': 'Ladder', 'text/html': html });

  await vi.waitFor(() => {
    expect(pasteText).toHaveBeenCalledWith('Ladder', expect.anything());
  });
});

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

it('ZUS-05 AK4: with objects of another board pasted should count as on their way while their pictures are brought', async () => {
  open([], 0);
  const copied = note({}, 'Ladder');
  const brought = Promise.withResolvers<readonly BoardObject[]>();
  bringPictures.mockReturnValue(brought.promise);

  clipboardEvent('paste', canvas, {
    'text/html': clipHtml({ board: otherBoard, objects: [copied] }),
  });

  expect(prepare).toHaveBeenCalledOnce();
  expect(perform).not.toHaveBeenCalled();
  brought.resolve([copied]);
  await prepare.mock.calls[0]?.[0];
  expect(perform).toHaveBeenCalledOnce();
});

it('WRK-04 AK15: with objects of another board pasted during a round without names should name the round however late their pictures are there', async () => {
  now.unnamedBy = 'round';
  open([], 0);
  const copied = note({}, 'Ladder');
  const brought = Promise.withResolvers<readonly BoardObject[]>();
  bringPictures.mockReturnValue(brought.promise);
  clipboardEvent('paste', canvas, {
    'text/html': clipHtml({ board: otherBoard, objects: [copied] }),
  });

  now.unnamedBy = undefined;
  brought.resolve([copied]);
  await prepare.mock.calls[0]?.[0];

  expect(perform.mock.lastCall?.[3]).toBe('round');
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

it.each(['copy', 'cut'] as const)(
  'ZFL-16 AK4: should take only the chosen column of a table when the event is %s',
  (type) => {
    const table = boardObject('table', tableOf(1, 3, newId), { id: newId() });
    const [row] = rowsOf(table.props);
    const columns = columnsOf(table.props);
    const fields = columns.map(({ id }) => cellField(row?.id ?? '', id));
    const texts = Object.fromEntries(fields.map((field, at) => [field, `Text ${String(at + 1)}`]));
    open([withTexts(table, texts)]);
    shown.value = { ...calm, chosenLine: `columns/${columns[1]?.id ?? ''}` };

    const { parts } = clipboardEvent(type, canvas);

    expect(parts.get('text/plain')).toBe('Text 2');
    const html = decodeURIComponent(parts.get('text/html') ?? '');
    expect(html).toContain('Text 2');
    expect(html).not.toMatch(/Text [13]/);
    expect(readClip(parts.get('text/html') ?? '')?.objects).toHaveLength(1);
  },
);
