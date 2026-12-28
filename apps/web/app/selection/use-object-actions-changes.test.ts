import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { boardObject } from '../board/test-support';
import { clipHtml } from '../clipboard/board-clip';
import { newId } from '../connection/test-support';
import {
  clipboard,
  perform,
  prepare,
  showGrid,
  showMeasures,
  pasteText,
  ownBoard,
  pasteFiles,
  clipboardRefused,
  engine,
  actions,
  now,
  preparePage,
  leavePage,
  open,
  note,
  performed,
  clipboardItem,
} from './test-support/actions-page';

beforeEach(preparePage);

afterEach(leavePage);

it('WRK-14 AK2: with a round running should not offer to clear contents', () => {
  now.mayClear = false;
  open([note({}, 'Bread')]);

  expect(actions.offered.value.has('clear_contents')).toBe(false);
});

it('WRK-13 AK4: with hidden contents should offer neither to protect nor to move', () => {
  now.mayProtect = true;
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
  now.isHidden = true;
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

it('ZUS-05 AK4: with a duplicate still being made should count as on its way from the start', async () => {
  open([note()]);

  actions.act('duplicate');

  expect(perform).not.toHaveBeenCalled();
  expect(prepare).toHaveBeenCalledOnce();
  await prepare.mock.calls[0]?.[0];
  expect(perform).toHaveBeenCalledOnce();
});

it('NOT-10 AK1: with notes stacked should put them into a new stack and select it', () => {
  const notes = [note({ x: 0 }), note({ x: 300 })];
  open(notes);

  actions.act('stack');

  const [created, ...moved] = performed();
  expect(created).toMatchObject({ op: 'create', kind: 'stack' });
  expect(moved).toHaveLength(2);
  expect(moved.every((each) => each.op === 'set' && each.props['parent'] === created?.object)).toBe(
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
  now.isBoardThere = false;

  for (const action of ['select_similar', 'duplicate', 'stack', 'free_sizes', 'to_top'] as const) {
    actions.act(action);
  }
  await vi.dynamicImportSettled();

  expect(perform).not.toHaveBeenCalled();
  expect(engine.run).not.toHaveBeenCalled();
  expect(engine.select).not.toHaveBeenCalled();
});
