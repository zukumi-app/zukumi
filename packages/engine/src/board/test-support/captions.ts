import {
  captionField,
  emptyTextField,
  type BoardObject,
  type CaptionPlace,
  type ConnectorEnd,
  type ConnectorProps,
  type Operation,
  type Rect,
} from '@zukumi/model';
import type { Command, Intent } from '../../contract.ts';
import { centerOf } from '../../geometry.ts';
import { looseObject, richText, testMeasure, testObject } from '../../test-support.ts';
import { type TestSetUp, connectorLook, setUp } from '../test-support.ts';

export const idOf = (number: number): string =>
  `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

export const [first, second] = [idOf(1), idOf(2)];

export type Texts = Readonly<Record<string, readonly [text: string, place: Partial<CaptionPlace>]>>;

/** From 0 to 400 on the board on the level of 100. That is from 500 to 900 at 400 on the screen. */
export function line(texts: Texts = {}, props: Partial<ConnectorProps> = {}): BoardObject {
  const onLine = (x: number) => ({ object: null, anchor: null, x, y: 100 });
  const entries = Object.entries(texts).map(
    ([id, [, place]]) => [`captions/${id}`, { at: 0.5, offset: 0, ...place }] as const,
  );
  const look = { ...connectorLook, route: 'straight', start: onLine(0), end: onLine(400) } as const;
  const object = looseObject('c', 'connector', {
    ...look,
    order: 'b00000',
    ...Object.fromEntries(entries),
    ...props,
  });
  const fields: BoardObject['texts'] = Object.fromEntries(
    Object.entries(texts).map(([id, [text]]) => [
      captionField(id),
      { ...emptyTextField('c'), content: richText(text) },
    ]),
  );
  return { ...object, texts: { ...object.texts, ...fields } };
}

export function setUpLine(object = line(), isSelected = true): TestSetUp {
  // The usual note would lie on the line.
  const board = setUp(testObject('a', 'note', { x: -400, y: -250 }), object);
  board.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  for (const entry of board.scene.layers) board.scene.layOut(entry);
  if (isSelected) board.selection.set(['c'], 'pointer');
  return board;
}

export type Board = ReturnType<typeof setUpLine>;

export function click({ send }: Board, x: number, y: number, times = 1): void {
  for (let press = 0; press < times; press += 1) {
    send('pointerdown', x, y);
    send('pointerup', x, y);
  }
}

export function drag(
  { send }: Board,
  from: number,
  [x, y]: readonly [number, number],
  keys = {},
): void {
  send('pointerdown', from, 400, keys);
  send('pointermove', from + 10, 400, keys);
  send('pointermove', x, y, keys);
  send('pointerup', x, y, keys);
}

export const written = ({ intents }: Board): Extract<Intent, { type: 'write' }>[] =>
  intents.filter((intent) => intent.type === 'write');

export const saved = ({ intents }: Board): Operation[] =>
  intents.flatMap((intent) => (intent.type === 'commit' ? intent.operations : []));

/** Where the only change has put a text. */
export const placeAfter = (board: Board, id = first): unknown => {
  const [change, ...others] = saved(board);
  if (change?.op !== 'set' || others.length > 0) throw new Error('There is not exactly one change');
  return change.props[`captions/${id}`];
};

export const run = ({ interaction }: Board, ...commands: Command[]): void => {
  for (const command of commands) interaction.run(command);
};

export const nudge = (dx: number, dy: number): Command => ({ type: 'nudge', dx, dy });

export const yes: Texts = { [first]: ['Yes', { at: 0.25 }] };

export const free = (x: number, y: number): ConnectorEnd => ({ object: null, anchor: null, x, y });

/** Its middle and two of its sides. */
export function edgesOf(box: Rect): Record<string, number> {
  const { x, y } = centerOf(box);
  const edges = { x, y, top: box.y, right: box.x + box.width };
  return Object.fromEntries(Object.entries(edges).map(([name, at]) => [name, Math.round(at)]));
}

export const both: Texts = { [first]: ['Yes', { at: 0.75 }], [second]: ['No', { at: 0.25 }] };

export function nudged(place: Partial<CaptionPlace>, command: Command, props = {}): unknown {
  const board = setUpLine(line({ [first]: ['Yes', place] }, props));
  run(board, { type: 'choose_caption' }, command);
  return placeAfter(board);
}

/** "c" lies below "d", and is selected. */
export function covered(lower: Texts, upper: Texts): Board {
  const top = line(upper, { order: 'c00000' });
  const board = setUp(line(lower), { ...top, id: 'd' });
  board.scene.setTextTools({ measure: testMeasure, splitWord: () => [] });
  for (const entry of board.scene.layers) board.scene.layOut(entry);
  board.selection.set(['c'], 'pointer');
  return board;
}
