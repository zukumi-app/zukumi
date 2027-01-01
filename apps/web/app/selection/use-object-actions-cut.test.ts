import {
  assigneesOf,
  createdObject,
  withSentProps,
  type BoardObject,
  type Id,
  type ObjectOf,
} from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { boardObject } from '../board/test-support';
import { clipHtml, readClip } from '../clipboard/board-clip';
import { newId } from '../connection/test-support';
import {
  actions,
  app,
  bringPictures,
  canvas,
  clipboard,
  clipboardEvent,
  leavePage,
  note,
  now,
  objects,
  open,
  otherBoard,
  perform,
  preparePage,
  remove,
  selected,
} from './test-support/actions-page';

const [mira, jonas] = [newId(), newId()];

/** Somebody alone still stands in the former property. */
function assigned(props = {}): ObjectOf<'note'> {
  return withSentProps(note({ assignee: mira }, 'Ladder'), {
    [`assignees/${jonas}`]: { rank: 'V00001' },
    ...props,
  });
}

/** What is selected leaves the board. */
function removing(): void {
  remove.mockImplementation(() => {
    for (const { id } of selected.value) objects.delete(id);
  });
}

/** Who takes care of each object that the last paste has created. */
async function pasted(parts: ReadonlyMap<string, string>): Promise<(readonly Id[])[]> {
  const before = perform.mock.calls.length;
  clipboardEvent('paste', canvas, Object.fromEntries(parts));
  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledTimes(before + 1);
  });
  const [operations = []] = perform.mock.lastCall ?? [];
  return operations.flatMap((each) =>
    each.op === 'create' ? [assigneesOf(createdObject(each))] : [],
  );
}

beforeEach(() => {
  preparePage();
  removing();
});

afterEach(leavePage);

it('ZFL-16 AK2: with something cut and pasted on the same board should keep who takes care of it', async () => {
  open([assigned()]);
  const { parts } = clipboardEvent('cut', canvas);

  expect(await pasted(parts)).toEqual([[mira, jonas]]);
});

it('ZFL-16 AK2: with something cut from the menu should keep who takes care of it as well', async () => {
  clipboard.write.mockResolvedValue(undefined);
  open([assigned()]);
  const { parts } = clipboardEvent('copy', canvas);
  actions.act('cut');
  await vi.waitFor(() => {
    expect(remove).toHaveBeenCalledOnce();
  });

  expect(await pasted(parts)).toEqual([[mira, jonas]]);
});

it('with something cut and pasted should name them in the creation, so that nobody is told again', async () => {
  open([assigned()]);
  const { parts } = clipboardEvent('cut', canvas);
  await pasted(parts);

  const [operations = []] = perform.mock.lastCall ?? [];
  expect(operations.map(({ op }) => op)).not.toContain('set');
});

it('WRK-05: with a round that hides notes begun while the copy is made should name nobody', async () => {
  open([assigned()]);
  const { parts } = clipboardEvent('cut', canvas);
  const pasting = pasted(parts);
  now.hidesNotes = true;

  expect(await pasting).toEqual([[]]);
});

it('with the deletion taken back while the copy is made should name nobody on the copy', async () => {
  const ladder = assigned();
  open([ladder]);
  const { parts } = clipboardEvent('cut', canvas);
  const pasting = pasted(parts);
  objects.set(ladder.id, ladder);

  expect(await pasting).toEqual([[]]);
});

it('with something else copied after the cut should no longer know who took care of it', async () => {
  const [ladder, other] = [assigned(), note({}, 'Garden')];
  open([ladder, other], 1);
  const { parts } = clipboardEvent('cut', canvas);
  selected.value = [other];
  clipboardEvent('copy', canvas);

  expect(await pasted(parts)).toEqual([[]]);
});

it('with something cut should name nobody in the clipboard', () => {
  open([assigned()]);

  const { parts } = clipboardEvent('cut', canvas);

  const html = decodeURIComponent(parts.get('text/html') ?? '');
  expect(readClip(parts.get('text/html') ?? '')?.objects).toHaveLength(1);
  expect(html).not.toContain(mira);
  expect(html).not.toContain(jonas);
});

it('with the same cut objects pasted twice should name nobody on the second copy', async () => {
  open([assigned()]);
  const { parts } = clipboardEvent('cut', canvas);
  await pasted(parts);

  expect(await pasted(parts)).toEqual([[]]);
});

it('with something copied and pasted should name nobody', async () => {
  open([assigned()]);
  const { parts } = clipboardEvent('copy', canvas);

  expect(await pasted(parts)).toEqual([[]]);
});

it('with something cut that is still there should name nobody on its copy', async () => {
  remove.mockReset();
  open([assigned()]);
  const { parts } = clipboardEvent('cut', canvas);

  expect(await pasted(parts)).toEqual([[]]);
});

it('with something from another board pasted should name nobody, even with the same ids', async () => {
  const ladder = assigned();
  open([ladder]);
  clipboardEvent('cut', canvas);
  const objectsThere = [note({}, 'Ladder')].map((each) => ({ ...each, id: ladder.id }));
  bringPictures.mockResolvedValue(objectsThere);
  const html = clipHtml({ board: otherBoard, objects: objectsThere });

  expect(await pasted(new Map([['text/html', html]]))).toEqual([[]]);
});

it('with something cut in one tab and pasted in another should name nobody', async () => {
  open([assigned()]);
  const { parts } = clipboardEvent('cut', canvas);
  app.unmount();
  open([], 0);

  expect(await pasted(parts)).toEqual([[]]);
});

it('WRK-05: with something pasted while notes are hidden should name nobody', async () => {
  open([assigned()]);
  const { parts } = clipboardEvent('cut', canvas);
  now.hidesNotes = true;

  expect(await pasted(parts)).toEqual([[]]);
});

it('ZFL-16 AK2: with a frame cut should keep who takes care of what it holds', async () => {
  const frame: BoardObject = boardObject('frame', { width: 800, height: 600 }, { id: newId() });
  const inside = assigned({ x: 20, y: 20, parent: frame.id });
  open([frame, inside], 1);
  remove.mockImplementation(() => {
    objects.clear();
  });
  const { parts } = clipboardEvent('cut', canvas);

  expect(await pasted(parts)).toEqual([[], [mira, jonas]]);
});
