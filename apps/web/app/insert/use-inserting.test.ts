import type { BoardObject, Id } from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { loadEngineParts } from '../board/engine-parts';
import { boardObject } from '../board/test-support';
import { roomForBar } from '../selection/bar-place';
import { templatesFrom } from '../toolbar/templates';
import type { InsertingBoard } from './adder';
import { useInserting } from './use-inserting';

vi.mock(import('../board/engine-parts'));

const templates = templatesFrom(completePreferences().toolDefaults);
const chooseTool = vi.fn<() => void>();
const choosePictures = vi.fn<() => void>();
const chooseTemplate = vi.fn<() => void>();
const write = vi.fn<(object: BoardObject) => void>();
const arrived = vi.fn<() => void>();
const keepTyped = vi.fn<Parameters<typeof useInserting>[0]['keepTyped']>();
const measureRoom = vi.fn<() => void>();
const explainPad = vi.fn<() => void>();
const freePlace = vi.fn<InsertingBoard['engine']['freePlace']>();
const focus = vi.fn<() => void>();
const include = vi.fn<() => void>();
const perform = vi.fn<InsertingBoard['perform']>();
const preview = vi.fn<InsertingBoard['preview']>();
const prepare = vi.fn<InsertingBoard['prepare']>();
const askAgain = vi.fn<Parameters<typeof useInserting>[0]['askAgain']>();

let objects: Map<Id, BoardObject>;

beforeEach(() => {
  vi.resetAllMocks();
  objects = new Map();
  keepTyped.mockReturnValue({ arrived });
  freePlace.mockReturnValue({ x: 1000, y: 0 });
  prepare.mockImplementation((work) => work);
  askAgain.mockResolvedValue();
  perform.mockImplementation((operations) => {
    for (const operation of operations) {
      if (operation.op !== 'create') continue;
      const { kind, props, object: id } = operation;
      objects.set(id, boardObject(kind, props, { id }));
    }
  });
});

function open() {
  const board: InsertingBoard = {
    engine: {
      freePlace,
      sizeOf: () => ({ width: 240, height: 110 }),
      focus,
      camera: { view: { center: { x: 0, y: 0 }, zoom: 1 }, include, jumpTo: vi.fn<() => void>() },
    },
    session: {
      view: {
        get size() {
          return objects.size;
        },
        get: (id: Id) => objects.get(id),
        ids: () => objects.keys(),
      },
    },
    preview,
    perform,
    prepare,
  };
  return useInserting({
    board: () => board,
    templates: () => templates,
    columnTitles: () => ['To do', 'Done'],
    chooseTool,
    choosePictures,
    chooseTemplate,
    write,
    keepTyped,
    measureRoom,
    explainPad,
    askAgain,
  });
}

it('BRD-06 AK2: with "template" chosen should offer the templates', () => {
  open().insert('template');

  expect(chooseTemplate).toHaveBeenCalledOnce();
});

it('NOT-06 AK1: with "list" chosen should open the panel and close the menu', () => {
  const { insert, menu, list } = open();
  menu.value = 'blocks';

  insert('list');

  expect(list.value).toBe('');
  expect(menu.value).toBeNull();
});

it.each(['connector', 'frame', 'laser', 'room'] as const)(
  'with "%s" chosen should let the person go on on the canvas',
  (block) => {
    open().insert(block);

    expect(chooseTool).toHaveBeenCalledExactlyOnceWith(block);
    expect(perform).not.toHaveBeenCalled();
  },
);

it('with "image" chosen should ask for files', () => {
  open().insert('image');

  expect(choosePictures).toHaveBeenCalledOnce();
});

it.each(['card', 'kanban', 'lanes', 'mindmap_node', 'pad', 'table'] as const)(
  'Q-08: with "%s" inserted before the engine can show it should put it there afterwards',
  async (block) => {
    const parts = Promise.withResolvers<undefined>();
    vi.mocked(loadEngineParts).mockReturnValue(parts.promise);
    open().insert(block);
    await vi.dynamicImportSettled();
    const wasThereBefore = perform.mock.calls.length > 0;

    parts.resolve(undefined);

    await vi.waitFor(() => {
      expect(perform).toHaveBeenCalledOnce();
    });
    expect(wasThereBefore).toBe(false);
  },
);

it('ZUS-05 AK4: with text pasted before everything for it is there should count as on its way from the start', async () => {
  const parts = Promise.withResolvers<undefined>();
  vi.mocked(loadEngineParts).mockReturnValue(parts.promise);
  const isThere = vi.fn();

  open().paste('Bring a ladder', { x: 500, y: 300 });

  expect(prepare).toHaveBeenCalledOnce();
  void prepare.mock.calls[0]?.[0].then(isThere);
  await vi.dynamicImportSettled();
  expect(isThere).not.toHaveBeenCalled();
  parts.resolve(undefined);
  await vi.waitFor(() => {
    expect(isThere).toHaveBeenCalledOnce();
  });
  expect(perform).toHaveBeenCalledOnce();
});

it('ZUS-05 AK4: with a part missing at first should ask and insert the object afterwards', async () => {
  vi.mocked(loadEngineParts).mockRejectedValueOnce(new Error('missing'));

  open().insert('card');

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  expect(askAgain).toHaveBeenCalledExactlyOnceWith(false);
});

it('with an object that needs no more choice should put it on free space and in view', async () => {
  open().insert('card');

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const [operations, select] = perform.mock.lastCall ?? [];
  expect(operations?.[0]).toMatchObject({ op: 'create', kind: 'card', props: { x: 1000, y: 0 } });
  expect(include).toHaveBeenCalledWith(select, roomForBar);
});

it('ZFL-16 AK2: with one line pasted should write one note around the pointer', async () => {
  open().paste('Bring a ladder', { x: 500, y: 300 });

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  expect(perform.mock.lastCall?.[0][0]).toMatchObject({
    op: 'create',
    kind: 'note',
    props: { x: 400, y: 200 },
  });
});

it('NOT-06 AK1: with several lines pasted should first ask what to make of them', async () => {
  const { paste, list } = open();

  paste('Bread\nMilk', { x: 0, y: 0 });
  await vi.dynamicImportSettled();

  expect(list.value).toBe('Bread\nMilk');
  expect(perform).not.toHaveBeenCalled();
});

it('with nothing but spaces pasted should do nothing', () => {
  const { paste, list } = open();

  paste('  \n ', { x: 0, y: 0 });

  expect(list.value).toBeNull();
  expect(perform).not.toHaveBeenCalled();
});

it('BAR-04 AK3: with the panel closed should return the focus to the board', () => {
  const { insert, closeList, list } = open();
  insert('list');

  closeList();

  expect(list.value).toBeNull();
  expect(focus).toHaveBeenCalledOnce();
});

it('NOT-06 AK2: with the list confirmed should create the notes and close the panel', async () => {
  const { insert, previewList, confirmList, list } = open();
  insert('list');
  previewList([['Bread', 'Milk']], 'notes');

  await confirmList();

  expect([...objects.values()].map(({ kind }) => kind)).toEqual(['note', 'note']);
  expect(list.value).toBeNull();
});

it('ZFL-11 AK3: with the menu just closed should measure the room before looking for a place', async () => {
  const { insert, menu } = open();
  menu.value = 'blocks';

  insert('table');
  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalled();
  });

  const [measured = Infinity] = measureRoom.mock.invocationCallOrder;
  expect(measured).toBeLessThan(freePlace.mock.invocationCallOrder[0] ?? 0);
});

it('OBJ-12 AK2: with a link card chosen should ask for the address and return to the board', async () => {
  const { insert, insertLink, menu } = open();

  insert('link_card');
  expect(menu.value).toBe('link');
  insertLink('https://example.com');
  await vi.waitFor(() => {
    expect(focus).toHaveBeenCalled();
  });

  expect(menu.value).toBeNull();
  expect(perform).toHaveBeenCalledOnce();
});

it('OBJ-10 AK1: with a kanban board inserted should keep what is typed until its title is open', async () => {
  open().insert('kanban');
  expect(keepTyped).toHaveBeenCalledOnce();
  expect(arrived).not.toHaveBeenCalled();

  await vi.waitFor(() => {
    expect(write).toHaveBeenCalledOnce();
  });

  expect(arrived).toHaveBeenCalledOnce();
  expect(keepTyped).toHaveBeenCalledWith(write.mock.lastCall?.[0].id);
});

it('OBJ-11, ZFL-11 AK3: with a mind map inserted should leave room for the topics to come', async () => {
  open().insert('mindmap_node');
  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalled();
  });

  const [room] = freePlace.mock.lastCall ?? [];
  expect(room?.width).toBeGreaterThan(240);
  // In the middle of the room, which is larger than the first topic.
  expect(perform.mock.lastCall?.[0][0]).toMatchObject({ props: { x: 1060, y: 5 } });
});

it('ZFL-11 AK3: with a card inserted should look for a place of its real height', async () => {
  const { insert } = open();

  insert('card');
  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalled();
  });

  expect(freePlace).toHaveBeenCalledWith({ width: 240, height: 110 }, 'card');
});

it.each([
  ['pad', 1],
  ['kanban', 0],
] as const)(
  'NOT-09: with a %s inserted should say %i times what a pad is for',
  async (block, times) => {
    open().insert(block);
    await vi.dynamicImportSettled();
    await vi.waitUntil(() => perform.mock.calls.length > 0);
    await vi.dynamicImportSettled();

    expect(explainPad).toHaveBeenCalledTimes(times);
  },
);

it('NOT-09 AK1: with a pad inserted should leave the keys to the board, because nobody writes in it', async () => {
  open().insert('pad');
  await vi.dynamicImportSettled();
  await vi.waitUntil(() => perform.mock.calls.length > 0);
  await vi.dynamicImportSettled();

  expect(keepTyped).not.toHaveBeenCalled();
  expect(focus).toHaveBeenCalledOnce();
});
