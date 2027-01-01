import {
  type Id,
  columnsOf,
  emptyTextField,
  rowsOf,
  type BoardObject,
  type TableColumn,
  type TableProps,
  type TableRow,
} from '@zukumi/model';
import type { CellLook } from '@zukumi/model/tables';
import { richText, testMeasure, testObject } from '../../test-support.ts';
import { setUp, type TestSetUp } from '../test-support.ts';

/** As the server gives them. Others do not count as entries. */
export const ids = {
  r1: '00000000-0000-4000-8000-000000000001',
  r2: '00000000-0000-4000-8000-000000000002',
  r3: '00000000-0000-4000-8000-000000000003',
  c1: '00000000-0000-4000-8000-000000000004',
  c2: '00000000-0000-4000-8000-000000000005',
  c3: '00000000-0000-4000-8000-000000000006',
};

export const rank = (at: number): string => `V0000${String(at)}`;
export const row = (at: number, height = 60): TableRow => ({ rank: rank(at), height });
export const column = (at: number, width = 100): TableColumn => ({ rank: rank(at), width });

/** Of the cells of a row, by column. */
export const looks = (
  of: Id,
  cells: Readonly<Record<Id, CellLook>>,
): Record<`looks/${string}`, Readonly<Record<Id, CellLook>>> => ({ [`looks/${of}`]: cells });

const written = (text: string) => ({ ...emptyTextField('t'), content: richText(text) });

/** From 0, 100 to 300, 280 on the screen. */
export function table(
  props: Partial<TableProps> = {},
  texts: Record<string, string> = {},
): BoardObject {
  const object = testObject('t', 'table', {
    ...{ x: -500, y: -200, fontSize: 16, verticalAlign: 'top' },
    ...{ [`rows/${ids.r1}`]: row(1), [`rows/${ids.r2}`]: row(2), [`rows/${ids.r3}`]: row(3) },
    ...{
      [`columns/${ids.c1}`]: column(1),
      [`columns/${ids.c2}`]: column(2),
      [`columns/${ids.c3}`]: column(3),
    },
    ...props,
  });
  const fields: BoardObject['texts'] = Object.fromEntries(
    Object.entries(texts).map(([field, text]) => [field, written(text)]),
  );
  return { ...object, texts: fields };
}

type Place = readonly [x: number, y: number];

export interface TableSetUp extends TestSetUp {
  readonly drag: (from: Place, to: Place) => void;
  readonly doubleClick: (x: number, y: number) => void;
}

/** A board with this object selected. */
export function board(object: BoardObject, ...others: BoardObject[]): TableSetUp {
  const tools = setUp(object, ...others);
  tools.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  tools.selection.set([object.id], 'pointer');
  const drag = (from: Place, to: Place): void => {
    tools.send('pointerdown', ...from);
    tools.send('pointermove', ...to);
    tools.send('pointerup', ...to);
  };
  const click = (x: number, y: number): void => {
    tools.send('pointerdown', x, y);
    tools.send('pointerup', x, y);
  };
  const doubleClick = (x: number, y: number): void => {
    click(x, y);
    click(x, y);
  };
  return { ...tools, drag, doubleClick };
}

export function orderOf(
  object: BoardObject | undefined,
): Record<'rows' | 'columns', Id[] | undefined> {
  if (object?.kind !== 'table') throw new Error('This is a table');
  const { props } = object;
  const [rows, columns] = [rowsOf(props), columnsOf(props)].map((all) => all.map(({ id }) => id));
  return { rows, columns };
}

/** What saves these properties in one step. */
export const saved = (props: object): object[] => [
  { type: 'commit', operations: [{ op: 'set', props }] },
];
