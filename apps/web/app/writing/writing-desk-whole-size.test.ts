import { emptyTextField, kinds, textOf, type BoardObject, type RichText } from '@zukumi/model';
import { textUpdateFrom, withLook } from '@zukumi/model/text';
import { beforeEach, expect, it } from 'vitest';
import { newId, noteProps, pass } from '../connection/test-support';
import { commanded, desk, field, onBoard, prepareDesk, session, type } from './test-support';

const row = '00000000-0000-4000-8000-0000000000a1';
const column = '00000000-0000-4000-8000-0000000000a2';
const place = { x: 0, y: 0, order: 'V00000' };
const grid = {
  [`rows/${row}`]: { rank: 'V00000', height: 44 },
  [`columns/${column}`]: { rank: 'V00000', width: 160 },
};

const partlyLarge: RichText = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'one ' },
        { type: 'text', text: 'two', marks: [{ type: 'size', attrs: { share: 2 } }] },
      ],
    },
  ],
};
const plain = [{ type: 'text', text: 'one two' }];

beforeEach(async () => {
  const cleanUp = await prepareDesk();
  // The field takes the sizes away as the real one does.
  commanded.mockImplementation(() => {
    const { object, field: name } = field.document.place;
    const text = textOf(onBoard(object), name);
    if (text !== undefined) field.document.change(withLook(text, { size: null }).update);
  });
  return cleanUp;
});

const contentIn = (id: string, name: string): unknown =>
  textOf(onBoard(id), name)?.content.content[0]?.content;

async function writeIn(object: BoardObject, name: string): Promise<void> {
  const text = textOf(object, name) ?? emptyTextField(object.id);
  const update = textUpdateFrom(partlyLarge, text);
  const { generation } = text;
  session.perform({
    operations: [{ op: 'text', object: object.id, field: name, generation, update }],
  });
  await pass();
  desk.begin({ object: onBoard(object.id), field: name, isDraft: false, caret: 'end' });
}

const cases = [
  ['text', 'text', { ...kinds.text.defaults(), fontSize: 26 }, { fontSize: 40 }],
  ['shape', 'text', { ...kinds.shape.defaults(), fontSize: 26 }, { fontSize: 40 }],
  ['note', 'text', { ...noteProps(), fontSizeLimit: null }, { fontSizeLimit: 40 }],
  [
    'table',
    `cell/${row}/${column}`,
    { ...kinds.table.defaults(), ...grid, [`looks/${row}`]: {} },
    { [`looks/${row}`]: { [column]: { fontSize: 40 } } },
  ],
] as const;

for (const [kind, name, before, after] of cases) {
  async function create(): Promise<BoardObject> {
    const object = newId();
    const props = { ...before, ...place };
    session.perform({ operations: [{ op: 'create', object, kind, props }] });
    await writeIn(onBoard(object), name);
    return onBoard(object);
  }

  it(`OBJ-01 AK3: with a size for a whole ${kind} should change larger characters, too, in one step`, async () => {
    const { id } = await create();

    desk.run({ type: 'size', fontSize: 40 });
    await pass();

    expect(onBoard(id).props).toMatchObject(after);
    expect(contentIn(id, name)).toEqual(plain);
    expect(field.onRevert('undo')).toBe(true);
    await pass();
    expect(onBoard(id).props).toMatchObject(before);
    expect(contentIn(id, name)).toEqual(partlyLarge.content[0]?.content);
    expect(field.onRevert('redo')).toBe(true);
    await pass();
    expect(onBoard(id).props).toMatchObject(after);
    expect(contentIn(id, name)).toEqual(plain);
  });
}

it('with a colour for a whole shape should change words of another colour, too, in one step', async () => {
  const object = newId();
  const props = { ...kinds.shape.defaults(), ...place };
  session.perform({ operations: [{ op: 'create', object, kind: 'shape', props }] });
  await writeIn(onBoard(object), 'text');

  desk.run({ type: 'ink', color: 'blue' });
  await pass();

  expect(onBoard(object).props).toMatchObject({ textColor: 'blue' });
  expect(commanded).toHaveBeenCalledWith({ type: 'color', color: null });
  expect(field.onRevert('undo')).toBe(true);
  await pass();
  expect(onBoard(object).props).toMatchObject({ textColor: props.textColor });
});

it('ZFL-13 AK1: with words written after a size should leave undo to them first', async () => {
  const object = newId();
  const props = { ...kinds.text.defaults(), ...place };
  session.perform({ operations: [{ op: 'create', object, kind: 'text', props }] });
  await writeIn(onBoard(object), 'text');
  expect(field.onRevert('undo')).toBe(false);
  desk.run({ type: 'size', fontSize: 40 });
  type('!');
  await pass(400);

  expect(field.onRevert('undo')).toBe(false);
  field.document.inputs.undo();
  expect(field.onRevert('undo')).toBe(true);
  await pass();

  expect(onBoard(object).props).toMatchObject({ fontSize: props.fontSize });
  expect(contentIn(object, 'text')).toEqual(partlyLarge.content[0]?.content);
});
