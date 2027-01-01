import { columnsOf, tableOf, type BoardObject, type ConnectorEnd, type Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readClip } from '../clipboard/board-clip';
import { boardObject, calm } from '../board/test-support';
import { newId } from '../connection/test-support';
import {
  actions,
  app,
  canvas,
  clipboardEvent,
  leavePage,
  note,
  open,
  perform,
  performed,
  preparePage,
  remove,
  shown,
} from './test-support/actions-page';

beforeEach(preparePage);

afterEach(leavePage);

const at = (object: Id | null): ConnectorEnd => ({ object, anchor: null, x: 0, y: 0 });
const line = (start: Id | null, end: Id | null): BoardObject =>
  boardObject('connector', { start: at(start), end: at(end) }, { id: newId() });

const [first, second, other] = [note({}, 'First'), note({ x: 300 }, 'Second'), note({ x: 600 })];
const between = line(first.id, second.id);
const all = [first, second, other, between, line(second.id, other.id), line(first.id, null)];

const clipped = (type: 'copy' | 'cut'): Id[] | undefined =>
  readClip(clipboardEvent(type, canvas).parts.get('text/html') ?? '')?.objects.map(({ id }) => id);

/** Where the only connector that was created begins and ends, and which notes were created. */
function created(): { ends: unknown[]; notes: Id[] } {
  const made = performed().flatMap((each) => (each.op === 'create' ? each : []));
  const ends = made.flatMap(({ props }) =>
    'start' in props && 'end' in props ? [props.start, props.end] : [],
  );
  return {
    ends: ends.map((end) => end.object),
    notes: made.flatMap(({ kind, object }) => (kind === 'note' ? object : [])),
  };
}

it.each(['copy', 'cut'] as const)(
  'ZFL-16 AK2: with %s for two connected notes should take only the connector between them along',
  (type) => {
    open(all, 2);

    expect(clipped(type)).toEqual([first.id, second.id, between.id]);
    expect(remove).toHaveBeenCalledTimes(type === 'cut' ? 1 : 0);
  },
);

it('ZFL-16 AK2: with the connector selected as well should take it only once', () => {
  open([first, second, between]);

  expect(clipped('copy')?.toSorted()).toEqual([first.id, second.id, between.id].toSorted());
});

it('ZFL-16 AK2: with connected notes pasted on another board should connect the copies', async () => {
  open(all, 2);
  const { parts } = clipboardEvent('cut', canvas);
  app.unmount();
  open([], 0);

  clipboardEvent('paste', canvas, Object.fromEntries(parts));

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const { ends, notes } = created();
  expect(notes).toHaveLength(2);
  expect(ends).toEqual(notes);
});

it('ZFL-16 AK1: with connected notes duplicated should connect the copies', async () => {
  open(all, 2);

  actions.act('duplicate');

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const { ends, notes } = created();
  expect(notes).toHaveLength(2);
  expect(ends).toEqual(notes);
});

it('OBJ-13: with only a column of a table copied should leave a connector of the table', () => {
  const table = boardObject('table', tableOf(1, 3, newId), { id: newId() });
  open([table, line(table.id, table.id)], 1);
  const [column] = columnsOf(table.props);
  shown.value = { ...calm, chosenLine: `columns/${column?.id ?? ''}` };

  expect(clipped('copy')).toEqual([table.id]);
});
