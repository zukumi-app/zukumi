import type { Id } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { pass } from '../connection/test-support';
import {
  createNote,
  desk,
  onBoard,
  open,
  prepareDesk,
  savedText,
  session,
  type,
} from './test-support';

beforeEach(prepareDesk);

function stateOf(id: Id): string {
  const { kind, props } = onBoard(id);
  return `${savedText(id)}/${kind === 'note' ? props.color : ''}`;
}

/** What the note is like after the latest step has been taken back or repeated. */
async function revert(id: Id, direction: 'undo' | 'redo'): Promise<string> {
  const action = session[direction]();
  if (action?.type === 'text') desk.revertPhase(action.phase, direction);
  await pass();
  return stateOf(id);
}

it('ZFL-13 AK1: with something else changed while writing should go back and forth in the same order', async () => {
  const { id } = createNote();
  open(onBoard(id));
  type('A');
  desk.beginStep();
  session.perform({ operations: [{ op: 'set', object: id, props: { color: 'mint' } }] });
  type('B');
  desk.end();
  await pass();
  expect(stateOf(id)).toBe('AB/mint');

  expect(await revert(id, 'undo')).toBe('A/mint');
  expect(await revert(id, 'undo')).toBe('A/straw');
  expect(await revert(id, 'undo')).toBe('/straw');
  expect(await revert(id, 'redo')).toBe('A/straw');
  expect(await revert(id, 'redo')).toBe('A/mint');
  expect(await revert(id, 'redo')).toBe('AB/mint');
});

it('ZFL-13 AK1: with the text opened again after such a change should still take back every part', async () => {
  const { id } = createNote();
  open(onBoard(id));
  type('A');
  desk.beginStep();
  session.perform({ operations: [{ op: 'set', object: id, props: { color: 'mint' } }] });
  type('B');
  desk.end();
  open(onBoard(id));
  type('C');
  desk.end();
  await pass();

  expect(await revert(id, 'undo')).toBe('AB/mint');
  expect(await revert(id, 'undo')).toBe('A/mint');
  expect(await revert(id, 'undo')).toBe('A/straw');
  expect(await revert(id, 'undo')).toBe('/straw');
});
