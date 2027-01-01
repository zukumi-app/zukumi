import { limits, readBoardFile, type BoardObject } from '@zukumi/model';
import { describe, expect, it, vi } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { areaOf, arrangementOf, offsetTo, openBoardFile, withStoredPictures } from './bring-in';
import { boardFileBlob, fileName, withoutLost } from './take-out';

const board = { name: 'Tool wall', language: 'en' } as const;
const media = '00000000-0000-4000-8000-000000000001';
const newMedia = '00000000-0000-4000-8000-000000000002';
const bytes = new Uint8Array([0, 200, 255]);
const picture = () => new Blob([bytes], { type: 'image/png' });

const photo = () => ({ ...boardObject('image', { media }), texts: {} });

async function written(objects = [photo()]): Promise<Blob> {
  const blob = await boardFileBlob(board, objects, async () => Promise.resolve(picture()));
  if (typeof blob === 'string') throw new Error(`The file was refused: ${blob}`);
  return blob;
}

describe('taking a board out', () => {
  it('SVE-07 AK2: with the same picture twice should fetch and keep it once', async () => {
    const load = vi.fn(async () => Promise.resolve(picture()));

    const blob = await boardFileBlob(board, [photo(), photo()], load);

    expect(load).toHaveBeenCalledExactlyOnceWith(media);
    const file = typeof blob === 'string' ? null : readBoardFile(JSON.parse(await blob.text()));
    expect(file).toMatchObject({ ok: true, name: 'Tool wall', damaged: [] });
  });

  it('with more than a file may hold should say so instead of writing it', async () => {
    const large = new Blob([new Uint8Array(limits.boardFileBytes)], { type: 'image/png' });

    expect(await boardFileBlob(board, [photo()], async () => Promise.resolve(large))).toBe(
      'too_large',
    );
  });

  it('SVE-07 AK2: with more objects than a file may hold should say so before it loads a picture', async () => {
    const load = vi.fn(async () => Promise.resolve(picture()));
    const objects = Array.from({ length: limits.objectsPerBoard + 1 }, photo);

    expect(await boardFileBlob(board, objects, load)).toBe('too_many_objects');
    expect(load).not.toHaveBeenCalled();
  });

  it.each([
    ['Tool wall', 'Tool wall.zukumi.json'],
    ['../Q3: plan?', 'Q3 plan.zukumi.json'],
    ['???', 'board.zukumi.json'],
  ])('with a board called "%s" should name the file "%s"', (name, expected) => {
    expect(fileName(name)).toBe(expected);
  });
});

describe('taking a board out that changes meanwhile', () => {
  it.each([
    ['nothing gone meanwhile', [2, 2], 2],
    ['something new meanwhile', [1, 2], 1],
    ['something gone meanwhile', [2, 1], 1],
  ])(
    'WRK-13 AK2: with %s should hand over what is still there of it',
    async (_case, there, left) => {
      const all = [boardObject('note', {}), boardObject('note', {})];
      let isMade = false;
      const objects = () => all.slice(0, there[isMade ? 1 : 0]);
      const make = async (taken: readonly BoardObject[]): Promise<number> => {
        isMade = true;
        return Promise.resolve(taken.length);
      };

      expect(await withoutLost(objects, make)).toBe(left);
    },
  );

  it('WRK-13 AK2: with something gone each time should hand over nothing', async () => {
    const all = Array.from({ length: 3 }, () => boardObject('note', {}));
    const make = vi.fn(async () => Promise.resolve(all.pop()));

    await expect(withoutLost(() => [...all], make)).rejects.toThrow('changed once more');
    expect(make).toHaveBeenCalledTimes(2);
  });
});

describe('bringing a board in', () => {
  it('SVE-07 AK3: with a file should show what is in it', async () => {
    const read = await openBoardFile(await written());

    expect(read).toMatchObject({ ok: true, objects: [{ kind: 'image' }], damaged: [] });
  });

  it('with a file that is too large should not even read it', async () => {
    const file = new Blob([new Uint8Array(limits.boardFileBytes + 1)]);
    const text = vi.spyOn(file, 'text');

    expect(await openBoardFile(file)).toEqual({
      ok: false,
      reason: 'too_large',
    });
    expect(text).not.toHaveBeenCalled();
  });

  it('with something else than a board should say so', async () => {
    expect(await openBoardFile(new Blob(['not json']))).toEqual({ ok: false, reason: 'no_board' });
  });

  it('SVE-07 AK3: with a picture should store it under a new id and use this one', async () => {
    const read = await openBoardFile(await written());
    if (!read.ok) throw new Error(read.reason);
    const store = vi.fn<(id: string, blob: Blob) => Promise<void>>(async () => Promise.resolve());

    const [object] = await withStoredPictures(read, { store, newId: () => newMedia });

    expect(object?.props).toMatchObject({ media: newMedia });
    const [id, blob] = store.mock.calls[0] ?? [];
    expect(id).toBe(newMedia);
    expect(new Uint8Array((await blob?.arrayBuffer()) ?? [])).toEqual(bytes);
  });
});

describe('bringing a board in', () => {
  it('SVE-07 AK3: with objects ready should put new ones on free space above everything else', () => {
    const original = boardObject('note', { x: 5_000, y: 800 }, { text: 'Tool wall' });
    const view = viewOf(boardObject('note', { order: 'V00007' }));
    const freePlace = vi.fn(() => ({ x: 100, y: 200 }));

    const { operations, texts, created } = arrangementOf([original])({ view, freePlace });

    const [creation, writing] = operations;
    expect(creation).toMatchObject({
      ...{ op: 'create', kind: 'note', origin: 'import', object: created[0] },
      props: { x: 100, y: 200 },
    });
    const order = creation?.op === 'create' ? creation.props.order : '';
    expect(order > 'V00007').toBe(true);
    expect(writing).toMatchObject({ op: 'text', object: created[0] });
    expect(texts).toHaveLength(1);
    expect(created).not.toContain(original.id);
  });

  it('SVE-07 AK3: with objects from anywhere should only tell how much room they need', () => {
    const note = boardObject('note', { x: 5_000, y: 800 });
    const freePlace = vi.fn(() => ({ x: 100, y: 200 }));

    arrangementOf([note])({ view: viewOf(), freePlace });

    // Their old place would be taken for the one to look at.
    expect(freePlace).toHaveBeenCalledExactlyOnceWith({ width: 200, height: 200 });
  });

  it('with objects far away should bring their corner to the free place', () => {
    const area = areaOf([
      boardObject('note', { x: 5_000, y: 800 }),
      boardObject('note', { x: 6_000, y: 700 }),
    ]);

    expect(area).toMatchObject({ x: 5_000, y: 700, width: 1_200 });
    expect(offsetTo(area ?? { x: 0, y: 0, width: 0, height: 0 }, { x: 100, y: 100 })).toEqual({
      x: -4_900,
      y: -600,
    });
  });
});
