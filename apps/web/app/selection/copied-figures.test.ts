import { kinds, type BoardObject, type Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import {
  actions,
  app,
  bringPictures,
  canvas,
  clipboardEvent,
  leavePage,
  note,
  objects,
  open,
  otherBoard,
  ownBoard,
  perform,
  performed,
  preparePage,
  remove,
  selected,
} from './test-support/actions-page';
import { clipHtml } from '../clipboard/board-clip';

const mira = newId();
const loose = { object: null, anchor: null, x: 0, y: 0 };
const figure = (): BoardObject =>
  boardObject(
    'person_figure',
    { ...kinds.person_figure.defaults(), person: mira },
    { id: newId() },
  );

/** A note with a connector to a figure. */
function connected(): BoardObject[] {
  const [person, ladder] = [figure(), note()];
  const ends = { start: { ...loose, object: person.id }, end: { ...loose, object: ladder.id } };
  return [person, ladder, boardObject('connector', ends, { id: newId() })];
}

/** Whom the figures stand for that came last, and how many objects came along. */
async function created(times = 1): Promise<{ people: Id[]; count: number }> {
  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledTimes(times);
  });
  const creations = (perform.mock.lastCall?.[0] ?? []).filter((each) => each.op === 'create');
  const people = creations.flatMap((each) =>
    each.kind === 'person_figure' ? [each.props.person] : [],
  );
  return { people, count: creations.length };
}

const paste = (parts: ReadonlyMap<string, string>): void => {
  clipboardEvent('paste', canvas, Object.fromEntries(parts));
};

beforeEach(preparePage);

afterEach(leavePage);

it('WRK-09 AK2: with a figure duplicated should put another one of the same person there', async () => {
  open([figure()]);

  actions.act('duplicate');

  expect(await created()).toEqual({ people: [mira], count: 1 });
});

it('WRK-09 AK2: with a figure copied and pasted on the same board should put another one there', async () => {
  open([figure(), note()]);
  const { parts } = clipboardEvent('copy', canvas);

  paste(parts);

  expect(decodeURIComponent(parts.get('text/html') ?? '')).not.toContain(mira);
  expect(await created()).toEqual({ people: [mira], count: 2 });
});

it('WRK-09 AK2: with a figure cut should bring it back with every paste', async () => {
  open([figure()]);
  remove.mockImplementation(() => {
    for (const { id } of selected.value) objects.delete(id);
  });
  const { parts } = clipboardEvent('cut', canvas);

  paste(parts);
  const first = await created();
  paste(parts);

  expect([first.people, (await created(2)).people]).toEqual([[mira], [mira]]);
});

it('WRK-09 AK2: with a figure copied in another tab should find the person on the board', async () => {
  const known = figure();
  open([known]);
  const { parts } = clipboardEvent('copy', canvas);
  app.unmount();
  open([known], 0);

  paste(parts);

  expect(await created()).toEqual({ people: [mira], count: 1 });
});

it('WRK-09 AK2: with a figure and a note copied should connect their copies as well', async () => {
  open(connected(), 2);
  const { parts } = clipboardEvent('copy', canvas);

  paste(parts);

  expect(await created()).toEqual({ people: [mira], count: 3 });
  const made = performed().flatMap((each) => (each.op === 'create' ? each : []));
  const ids = made.flatMap(({ kind, object }) => (kind === 'connector' ? [] : object));
  const ends = made.flatMap(({ kind, props }) =>
    kind === 'connector' ? [props.start.object, props.end.object] : [],
  );
  expect(new Set(ends)).toEqual(new Set(ids));
});

it('WRK-09 AK2: with a figure and a note duplicated should connect their copies as well', async () => {
  open(connected(), 2);

  actions.act('duplicate');

  expect(await created()).toEqual({ people: [mira], count: 3 });
});

it('WRK-09 AK2: with a figure from another board should leave its connector as well', async () => {
  open([], 0);
  bringPictures.mockImplementation((clip) => Promise.resolve(clip.objects));
  const html = clipHtml({ board: otherBoard, objects: connected() });

  paste(new Map([['text/html', html]]));

  expect(await created()).toEqual({ people: [], count: 1 });
});

it('WRK-09 AK2: with a figure nobody knows any more should leave its connector as well', async () => {
  open([], 0);
  const html = clipHtml({ board: ownBoard, objects: connected() });

  paste(new Map([['text/html', html]]));

  expect(await created()).toEqual({ people: [], count: 1 });
});

it('WRK-09 AK2: with a figure from another board should only take what else is there', async () => {
  open([], 0);
  bringPictures.mockImplementation((clip) => Promise.resolve(clip.objects));
  const html = clipHtml({ board: otherBoard, objects: [figure(), note()] });

  paste(new Map([['text/html', html]]));

  expect(await created()).toEqual({ people: [], count: 1 });
});
